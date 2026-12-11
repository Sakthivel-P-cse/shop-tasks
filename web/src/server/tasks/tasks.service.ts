import { normalizePhone, addDays, istDate, istDateTime, type Step, type TaskCreate } from "@shop/shared";
import type { Prisma, Task } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { isOnLeave } from "@/server/leave/service";
import { notifySupervisors } from "@/server/notify/service";
import { isOwnedFileKey } from "@/server/storage/storage";
import { occursOn } from "./schedule";
import { lockAssignee } from "./repo";

const taskTypeSteps = { taskType: { select: { steps: true } } } satisfies Prisma.TaskInclude;

function eligibleTasks(date: string): Prisma.TaskWhereInput {
  return {
    active: true,
    startDate: { lte: date },
    OR: [
      { repeat: "DAILY", runs: { none: { date } } },
      { repeat: "ONCE", runs: { none: {} } },
      // Weekly and monthly are narrowed by date in code, see occursOn.
      { repeat: { in: ["WEEKLY", "MONTHLY"] }, runs: { none: { date } } },
    ],
  };
}

async function materializeTask(
  tx: Prisma.TransactionClient,
  task: Task,
  steps: Prisma.JsonValue,
  date: string,
  assignee: Awaited<ReturnType<typeof lockAssignee>>,
): Promise<void> {
  const available = assignee?.active && assignee.siteId === task.siteId && !(await isOnLeave(assignee.id, date, tx));
  const run = await tx.taskRun.create({
    data: {
      taskId: task.id,
      date,
      siteId: task.siteId,
      assigneeId: available ? assignee.id : null,
      steps: steps as Prisma.InputJsonArray,
      dueAt: istDateTime(date, task.deadlineTime),
    },
  });

  if (task.assigneeId && !available) {
    await notifySupervisors({ siteId: task.siteId, personRole: assignee?.role ?? "STAFF", date }, {
      kind: "RUN_UNASSIGNED",
      title: "Task needs reassignment",
      body: `The assigned person is unavailable for “${task.title}”.`,
      runId: run.id,
      dedupeKey: `run-unassigned:${run.id}`,
    }, tx);
  }
}

/** `dueBy` ("HH:mm") limits the work to tasks whose deadline is no later than that. */
export async function materializeRuns(date: string, dueBy?: string): Promise<number> {
  const eligible: Prisma.TaskWhereInput = { ...eligibleTasks(date), ...(dueBy && { deadlineTime: { lte: dueBy } }) };
  const tasks = await db.task.findMany({ where: eligible, select: { id: true, repeat: true, startDate: true } });
  let created = 0;
  for (const { id, repeat, startDate } of tasks) {
    if (!occursOn({ repeat, startDate }, date)) continue;
    created += await db.$transaction(async (tx) => {
      // A unique date alone cannot stop two schedulers from creating a one-off on different dates.
      await tx.$queryRaw`SELECT id FROM "Task" WHERE id = ${id} FOR UPDATE`;
      const task = await tx.task.findFirst({ where: { id, ...eligible }, include: taskTypeSteps });
      if (!task || !occursOn(task, date)) return 0;
      const assignee = task.assigneeId ? await lockAssignee(tx, task.assigneeId) : null;
      await materializeTask(tx, task, task.taskType.steps, date, assignee);
      return 1;
    });
  }
  return created;
}

export async function createTask(
  actor: AuthUser,
  input: TaskCreate,
  now: Date,
  tx?: Prisma.TransactionClient,
): Promise<Task> {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "You are not allowed to assign tasks");
  if (actor.role === "MANAGER" && input.siteId !== actor.siteId) throw new AppError("NOT_FOUND", "Site not found");
  const { startToday, customerPhone, ...rest } = input;
  const data = { ...rest, customerPhone: customerPhone ? normalizePhone(customerPhone) : null };
  const today = istDate(now);
  if (startToday && istDateTime(today, data.deadlineTime) < now) {
    throw new AppError("VALIDATION", "Today's deadline has already passed");
  }
  if (data.assignMode === "AUTO" && data.assigneeId) {
    throw new AppError("VALIDATION", "An automatic task is not given to one person in advance");
  }
  if (data.referencePhotoKey && !isOwnedFileKey(data.referencePhotoKey, "reference", actor.id)) {
    throw new AppError("VALIDATION", "Choose a reference photo you uploaded");
  }
  if (data.voiceNoteKey && !isOwnedFileKey(data.voiceNoteKey, "voice", actor.id)) {
    throw new AppError("VALIDATION", "Choose a voice note you uploaded");
  }

  const write = async (client: Prisma.TransactionClient) => {
    if (!(await client.site.findFirst({ where: { id: data.siteId, active: true }, select: { id: true } }))) {
      throw new AppError("NOT_FOUND", "Site not found");
    }
    const type = await client.taskType.findFirst({ where: { id: data.taskTypeId, active: true }, select: { steps: true } });
    if (!type) throw new AppError("NOT_FOUND", "Task type not found");
    if ((type.steps as Step[]).some((s) => s.proofs.includes("OTP")) && !data.customerPhone) {
      throw new AppError("VALIDATION", "A delivery needs the customer's phone number");
    }

    let assignee = null;
    if (data.assigneeId) {
      assignee = startToday ? await lockAssignee(client, data.assigneeId) : await client.user.findUnique({
        where: { id: data.assigneeId },
        select: { id: true, name: true, role: true, siteId: true, active: true },
      });
      if (!assignee?.active || assignee.siteId !== data.siteId || (actor.role === "MANAGER" && assignee.role !== "STAFF")) {
        throw new AppError("NOT_FOUND", "Assignee not found");
      }
    }

    const task = await client.task.create({
      data: { ...data, createdById: actor.id, startDate: startToday ? today : addDays(today, 1) },
    });
    if (startToday) await materializeTask(client, task, type.steps, today, assignee);
    await audit({ actorId: actor.id, action: "TASK_CREATED", target: task.id }, client);
    return task;
  };

  return tx ? write(tx) : db.$transaction(write);
}

export function listTasks(actor: AuthUser): Promise<Task[]> {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "You are not allowed to see tasks");
  return db.task.findMany({
    where: { siteId: actor.role === "ADMIN" ? undefined : (actor.siteId ?? "none") },
    orderBy: [{ active: "desc" }, { title: "asc" }],
  });
}

/** Stops a task from making new runs (or starts it again). Runs already made are left alone. */
export async function setTaskActive(actor: AuthUser, id: string, active: boolean): Promise<Task> {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "You are not allowed to change tasks");
  const task = await db.task.findFirst({
    where: { id, siteId: actor.role === "ADMIN" ? undefined : (actor.siteId ?? "none") },
  });
  if (!task) throw new AppError("NOT_FOUND", "Task not found");
  const updated = await db.task.update({ where: { id }, data: { active } });
  await audit({ actorId: actor.id, action: active ? "TASK_RESUMED" : "TASK_STOPPED", target: id });
  return updated;
}
