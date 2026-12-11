import { dateSchema, type PublicLeave } from "@shop/shared";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { notifySupervisors } from "@/server/notify/service";
import { lockAssignee, OPEN_RUN_STATUSES, publicRunSelect, toPublicRun } from "@/server/tasks/repo";

const publicLeave = { include: { user: { select: { id: true, name: true } } } } as const;
const clearReview = { reason: null, submittedAt: null, reviewedById: null, reviewedAt: null, escalatedAt: null };

export function listLeaves(actor: AuthUser): Promise<PublicLeave[]> {
  const own = { userId: actor.id };
  const where: Prisma.LeaveWhereInput = actor.role === "ADMIN"
    ? { user: { role: "MANAGER" } }
    : actor.role === "MANAGER" && actor.siteId
      ? { OR: [own, { user: { role: "STAFF", siteId: actor.siteId } }] }
      : own;
  return db.leave.findMany({ where, ...publicLeave, orderBy: [{ fromDate: "desc" }, { id: "desc" }] });
}

export async function requestLeave(actor: AuthUser, from: string, to: string): Promise<PublicLeave> {
  if (actor.role === "ADMIN") throw new AppError("FORBIDDEN", "Only staff and managers can request leave");
  if (!dateSchema.safeParse(from).success || !dateSchema.safeParse(to).success) {
    throw new AppError("VALIDATION", "Enter valid start and end dates");
  }
  if (to < from) throw new AppError("VALIDATION", "The end date must be on or after the start date");

  return db.$transaction(async (tx) => {
    const leave = await tx.leave.create({ data: { userId: actor.id, fromDate: from, toDate: to }, ...publicLeave });
    await audit({ actorId: actor.id, action: "LEAVE_REQUESTED", target: leave.id }, tx);
    return leave;
  });
}

export async function isOnLeave(userId: string, date: string, tx: Prisma.TransactionClient = db): Promise<boolean> {
  return Boolean(await tx.leave.findFirst({
    where: { userId, status: "APPROVED", fromDate: { lte: date }, toDate: { gte: date } },
    select: { id: true },
  }));
}

export async function decideLeave(actor: AuthUser, id: string, approve: boolean): Promise<PublicLeave> {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "Only managers and admins can decide leave");

  return db.$transaction(async (tx) => {
    const leave = await tx.leave.findUnique({ where: { id } });
    const notFound = new AppError("NOT_FOUND", "Leave request not found");
    if (!leave) throw notFound;
    if (leave.userId === actor.id) throw new AppError("FORBIDDEN", "You cannot decide your own leave request");

    const user = await lockAssignee(tx, leave.userId);
    if (!user || (actor.role === "ADMIN" ? user.role !== "MANAGER"
      : user.role !== "STAFF" || !actor.siteId || user.siteId !== actor.siteId)) throw notFound;

    const status = approve ? "APPROVED" : "REJECTED";
    const { count } = await tx.leave.updateMany({
      where: { id, userId: user.id, status: "PENDING" },
      data: { status, approvedById: approve ? actor.id : null },
    });
    if (!count) throw new AppError("CONFLICT", "This leave request was already decided");

    if (approve) {
      const where = { assigneeId: user.id, date: { gte: leave.fromDate, lte: leave.toDate } };
      for (const currentStatus of OPEN_RUN_STATUSES) {
        const runs = await tx.taskRun.updateManyAndReturn({
          where: { ...where, status: currentStatus },
          data: { ...clearReview, assigneeId: null, status: currentStatus === "IN_PROGRESS" ? "PENDING" : currentStatus },
          select: { id: true, siteId: true, date: true },
        });
        for (const run of runs) {
          await notifySupervisors({ siteId: run.siteId, personRole: user.role, date: run.date }, {
            kind: "RUN_UNASSIGNED",
            title: "Task needs reassignment",
            body: `${user.name} is on approved leave. Reassign this task.`,
            runId: run.id,
            dedupeKey: `leave-unassigned:${leave.id}:${run.id}`,
          }, tx);
        }
      }
    }

    await audit({ actorId: actor.id, action: `LEAVE_${status}`, target: id }, tx);
    return tx.leave.findUniqueOrThrow({ where: { id }, ...publicLeave });
  });
}

export async function reassignRun(actor: AuthUser, runId: string, userId: string) {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "Only managers and admins can reassign runs");

  const scope: Prisma.TaskRunWhereInput = actor.role === "MANAGER" ? {
    siteId: actor.siteId ?? "",
    OR: [{ assigneeId: null }, { assignee: { role: "STAFF" } }],
  } : {};

  return db.$transaction(async (tx) => {
    const run = await tx.taskRun.findUnique({ where: { ...scope, id: runId }, select: publicRunSelect });
    if (!run) throw new AppError("NOT_FOUND", "Run not found");

    const user = await lockAssignee(tx, userId);
    if (!user?.active || user.siteId !== run.siteId || (actor.role === "MANAGER" && user.role !== "STAFF")) {
      throw new AppError("NOT_FOUND", "Assignee not found");
    }
    if (!OPEN_RUN_STATUSES.includes(run.status)) throw new AppError("CONFLICT", "Only open runs can be reassigned");
    if (await isOnLeave(userId, run.date, tx)) throw new AppError("CONFLICT", "This person is on leave that day");

    const [updated] = await tx.taskRun.updateManyAndReturn({
      where: { ...scope, id: runId, assigneeId: run.assigneeId, status: run.status },
      data: run.assigneeId === userId ? { assigneeId: userId } : {
        ...clearReview,
        assigneeId: userId,
        // The new person accepts it themselves, with a fresh 15 minutes.
        acceptedAt: null,
        assignedAt: new Date(),
        status: run.status === "IN_PROGRESS" ? "PENDING" : run.status,
      },
      select: publicRunSelect,
    });
    if (!updated) throw new AppError("CONFLICT", "This run changed while it was being reassigned");
    if (run.assigneeId !== userId) await audit({ actorId: actor.id, action: "RUN_REASSIGNED", target: runId }, tx);
    return toPublicRun(updated);
  });
}
