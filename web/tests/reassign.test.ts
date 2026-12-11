import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { acceptRun } from "@/server/automation/accept";
import { reassignIgnored } from "@/server/jobs/reassign";
import { assignWaitingRuns } from "@/server/jobs/assign";
import { submitStep } from "@/server/proof/submit";
import { createTask } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, makeUser, resetDb } from "./helpers";

const t0 = new Date("2026-01-02T05:00:00Z");
const at = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);
const date = "2026-01-02";
let org: Awaited<ReturnType<typeof makeOrg>>;
let first: string;
let second: string;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
  const a = await makeUser({ siteId: org.siteA.id });
  const b = await makeUser({ siteId: org.siteA.id });
  for (const u of [a, b]) await db.shift.create({ data: { userId: u.user.id, siteId: org.siteA.id, date, checkInAt: t0 } });
  [first, second] = [a.user.id, b.user.id];
});
afterAll(() => db.$disconnect());

/** An automatic task, given to one of the two checked-in people. */
async function autoRun(steps = [{ name: "Do", proofs: ["CHECK" as const] }]) {
  const type = await createTaskType(actor(org.admin.user), { name: `Auto ${randomUUID()}`, steps });
  const title = `Auto ${randomUUID()}`;
  await createTask(actor(org.managerA.user), {
    taskTypeId: type.id, title, details: "", siteId: org.siteA.id, deadlineTime: "23:00", repeat: "ONCE",
    startToday: true, assignMode: "AUTO",
  }, t0);
  await assignWaitingRuns(t0);
  return db.taskRun.findFirstOrThrow({ where: { task: { title } } });
}

const holder = async (runId: string) => (await db.taskRun.findUniqueOrThrow({ where: { id: runId } })).assigneeId;

it("nothing moves before 15 minutes", async () => {
  const run = await autoRun();
  const before = await holder(run.id);
  await reassignIgnored(at(14));
  expect(await holder(run.id)).toBe(before);
});

it("after 15 minutes unanswered it goes to someone else", async () => {
  const run = await autoRun();
  const before = await holder(run.id);
  await reassignIgnored(at(15));
  const after = await holder(run.id);
  expect(after).not.toBe(before);
  expect([first, second]).toContain(after);
});

it("an accepted task never moves", async () => {
  const run = await autoRun();
  const holderNow = (await holder(run.id))!;
  await acceptRun(actor(await db.user.findUniqueOrThrow({ where: { id: holderNow } })), run.id, at(1));
  await reassignIgnored(at(15));
  expect(await holder(run.id)).toBe(holderNow);
});

it("submitting a step counts as accepting, so the task stays put", async () => {
  const run = await autoRun([{ name: "Do", proofs: ["CHECK"] }, { name: "More", proofs: ["CHECK"] }]);
  const holderNow = (await holder(run.id))!;
  await submitStep(actor(await db.user.findUniqueOrThrow({ where: { id: holderNow } })), run.id, 0, { submissionId: randomUUID(), evidence: [] }, at(1));
  await reassignIgnored(at(15));
  expect(await holder(run.id)).toBe(holderNow);
});

it("accepting after the move is refused, and the new holder keeps the task", async () => {
  const run = await autoRun();
  const original = (await holder(run.id))!;
  await reassignIgnored(at(15));
  const moved = (await holder(run.id))!;
  await expect(acceptRun(actor(await db.user.findUniqueOrThrow({ where: { id: original } })), run.id, at(16))).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  expect(await holder(run.id)).toBe(moved);
});

it("the third time it goes to the manager, once", async () => {
  const run = await autoRun();
  await reassignIgnored(at(15));
  await reassignIgnored(at(30));
  expect(await holder(run.id)).toBeNull();
  await reassignIgnored(at(45));
  await assignWaitingRuns(at(45));
  expect(await holder(run.id)).toBeNull();
  expect(await db.notification.count({ where: { kind: "NOT_ACCEPTED", userId: org.managerA.user.id } })).toBe(1);
});
