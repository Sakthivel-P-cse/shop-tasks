import { reassignRun } from "@/server/leave/service";
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { pickAssignee } from "@/server/automation/assign";
import { assignWaitingRuns } from "@/server/jobs/assign";
import { createTask } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, makeUser, resetDb } from "./helpers";

const now = new Date("2026-01-02T05:00:00Z"); // 10:30 IST
const date = "2026-01-02";
const later = new Date(now.getTime() + 60_000);
let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

const checkIn = (userId: string, siteId: string) =>
  db.shift.create({ data: { userId, siteId, date, checkInAt: now } });

async function openRun(userId: string) {
  const type = await db.taskType.create({ data: { name: `T ${randomUUID()}`, steps: [] } });
  const task = await db.task.create({
    data: { taskTypeId: type.id, title: randomUUID(), siteId: org.siteA.id, createdById: org.admin.user.id, deadlineTime: "23:00", repeat: "ONCE", startDate: date },
  });
  await db.taskRun.create({ data: { taskId: task.id, date, siteId: org.siteA.id, assigneeId: userId, steps: [], dueAt: now } });
}

/** An automatic task with no one on it yet. */
async function autoRun() {
  const type = await createTaskType(actor(org.admin.user), { name: `Auto ${randomUUID()}`, steps: [{ name: "Do", proofs: ["CHECK"] }] });
  const title = `Auto ${randomUUID()}`;
  await createTask(actor(org.managerA.user), {
    taskTypeId: type.id, title, details: "", siteId: org.siteA.id, deadlineTime: "23:00", repeat: "ONCE",
    startToday: true, assignMode: "AUTO",
  }, now);
  return db.taskRun.findFirstOrThrow({ where: { task: { title } } });
}

it("the checked-in person with the fewest open tasks is picked", async () => {
  const busy = await makeUser({ siteId: org.siteA.id });
  const free = await makeUser({ siteId: org.siteA.id });
  await checkIn(busy.user.id, org.siteA.id);
  await checkIn(free.user.id, org.siteA.id);
  await openRun(busy.user.id);
  await openRun(busy.user.id);
  expect(await pickAssignee(org.siteA.id, now)).toBe(free.user.id);
});

it("people on leave, not checked in, excluded, or not staff are skipped", async () => {
  const onLeave = await makeUser({ siteId: org.siteA.id });
  await checkIn(onLeave.user.id, org.siteA.id);
  await db.leave.create({ data: { userId: onLeave.user.id, fromDate: date, toDate: date, status: "APPROVED" } });
  const excluded = await makeUser({ siteId: org.siteA.id });
  await checkIn(excluded.user.id, org.siteA.id);
  await checkIn(org.managerA.user.id, org.siteA.id);
  expect(await pickAssignee(org.siteA.id, now, [excluded.user.id])).toBeNull();
  const ok = await makeUser({ siteId: org.siteA.id });
  await checkIn(ok.user.id, org.siteA.id);
  expect(await pickAssignee(org.siteA.id, now, [excluded.user.id])).toBe(ok.user.id);
});

it("with nobody available the task waits, managers are told once, and it goes to whoever arrives", async () => {
  const run = await autoRun();
  await assignWaitingRuns(now);
  await assignWaitingRuns(later);
  expect((await db.taskRun.findUniqueOrThrow({ where: { id: run.id } })).assigneeId).toBeNull();
  expect(await db.notification.count({ where: { kind: "NO_ASSIGNEE" } })).toBe(1);

  const arrived = await makeUser({ siteId: org.siteA.id });
  await checkIn(arrived.user.id, org.siteA.id);
  await assignWaitingRuns(later);
  expect((await db.taskRun.findUniqueOrThrow({ where: { id: run.id } })).assigneeId).toBe(arrived.user.id);
});

it("a task that changes hands must be accepted again", async () => {
  const first = await makeUser({ siteId: org.siteA.id });
  const second = await makeUser({ siteId: org.siteA.id });
  const run = await autoRun();
  const where = { id: run.id };

  // Unassigned after it was accepted (as approved leave does), then picked up by the job.
  await db.taskRun.update({ where, data: { assigneeId: null, acceptedAt: now } });
  await checkIn(first.user.id, org.siteA.id);
  await assignWaitingRuns(later);
  expect(await db.taskRun.findUniqueOrThrow({ where })).toMatchObject({ assigneeId: first.user.id, acceptedAt: null });

  // Moved by a manager after it was accepted.
  await db.taskRun.update({ where, data: { acceptedAt: now } });
  await reassignRun(actor(org.managerA.user), run.id, second.user.id);
  const moved = await db.taskRun.findUniqueOrThrow({ where });
  expect(moved.acceptedAt).toBeNull();
  // The 15 minutes start again for the new person.
  expect(moved.assignedAt!.getTime()).toBeGreaterThan(later.getTime());
});
