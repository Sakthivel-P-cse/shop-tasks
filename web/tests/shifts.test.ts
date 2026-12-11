import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { closeStaleShifts } from "@/server/jobs/close-stale-shifts";
import { requestLeave, decideLeave } from "@/server/leave/service";
import { issueNonce } from "@/server/proof/nonce";
import { checkIn, endDay, forceCheckOut, isCheckedIn } from "@/server/shifts/service";
import { failRun } from "@/server/tasks/runs.service";
import { createTask } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, resetDb } from "./helpers";

const morning = new Date("2026-01-02T04:00:00Z"); // 09:30 in India
const evening = new Date("2026-01-02T14:00:00Z"); // 19:30
let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

const staff = () => actor(org.staffA.user);
const here = { lat: 13.0827, lng: 80.2707, accuracyM: 8, mocked: false };

async function arrive(user = org.staffA.user, when = morning, location = here) {
  const nonce = await issueNonce(user.id, "CHECKIN", when);
  return checkIn(actor(user), { nonce, location }, when);
}

async function openTask() {
  const type = await createTaskType(actor(org.admin.user), { name: `T${randomUUID()}`, steps: [{ name: "Do", proofs: ["CHECK"] }] });
  await createTask(actor(org.managerA.user), {
    taskTypeId: type.id, title: "Sweep", details: "", siteId: org.siteA.id, assigneeId: org.staffA.user.id,
    deadlineTime: "21:00", repeat: "ONCE", startToday: true,
  }, morning);
  return db.taskRun.findFirstOrThrow();
}

it("checking in at the site starts a shift", async () => {
  const shift = await arrive();
  expect(shift).toMatchObject({ date: "2026-01-02", checkOutAt: null });
  expect(await isCheckedIn(org.staffA.user.id, evening)).toBe(true);
});

it("checking in from elsewhere is refused", async () => {
  await expect(arrive(org.staffA.user, morning, { ...here, lat: here.lat + 0.05 })).rejects.toMatchObject({ code: "VALIDATION" });
  expect(await isCheckedIn(org.staffA.user.id, evening)).toBe(false);
});

it("checking in twice returns the same shift", async () => {
  const a = await arrive();
  const b = await arrive();
  expect(b.id).toBe(a.id);
  expect(await db.shift.count()).toBe(1);
});

it("an admin has no site to check in to", async () => {
  await expect(arrive(org.admin.user)).rejects.toMatchObject({ code: "FORBIDDEN" });
});

it("checking in on approved leave is refused", async () => {
  const leave = await requestLeave(staff(), "2026-01-02", "2026-01-02");
  await decideLeave(actor(org.managerA.user), leave.id, true);
  await expect(arrive()).rejects.toMatchObject({ code: "CONFLICT" });
});

it("the day cannot end with an open task", async () => {
  const run = await openTask();
  await arrive();
  await expect(endDay(staff(), evening)).rejects.toMatchObject({
    code: "CONFLICT",
    details: { runs: [expect.objectContaining({ id: run.id })] },
  });
});

it("reporting that a task cannot be done unblocks the day", async () => {
  const run = await openTask();
  await arrive();
  await failRun(staff(), run.id, "printer broken");
  const shift = await endDay(staff(), evening);
  expect(shift.checkOutAt).not.toBeNull();
  expect(await isCheckedIn(org.staffA.user.id, evening)).toBe(false);
});

it("ending the day without checking in is refused", async () => {
  await expect(endDay(staff(), evening)).rejects.toMatchObject({ code: "CONFLICT" });
});

it("a manager can force a check-out with a reason, and it is marked incomplete", async () => {
  await openTask();
  await arrive();
  const shift = await forceCheckOut(actor(org.managerA.user), org.staffA.user.id, "family emergency", evening);
  expect(shift).toMatchObject({ forcedById: org.managerA.user.id, reason: "family emergency", incomplete: true });
});

it("force check-out needs a reason and the right site", async () => {
  await arrive();
  await expect(forceCheckOut(actor(org.managerA.user), org.staffA.user.id, "  ", evening)).rejects.toMatchObject({ code: "VALIDATION" });
  const other = await makeOrgManagerOfB();
  await expect(forceCheckOut(other, org.staffA.user.id, "x", evening)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(forceCheckOut(staff(), org.staffA.user.id, "x", evening)).rejects.toMatchObject({ code: "FORBIDDEN" });
});

async function makeOrgManagerOfB() {
  const { makeUser } = await import("./helpers");
  return actor((await makeUser({ role: "MANAGER", siteId: org.siteB.id })).user);
}

it("a shift left open overnight is closed as incomplete and the manager is told once", async () => {
  await arrive();
  const nextMorning = new Date("2026-01-03T04:00:00Z");
  await closeStaleShifts(nextMorning);
  await closeStaleShifts(nextMorning);
  expect(await db.shift.findFirstOrThrow()).toMatchObject({ incomplete: true });
  expect(await db.shift.findFirstOrThrow().then((s) => s.checkOutAt)).not.toBeNull();
  expect(await db.notification.count({ where: { userId: org.managerA.user.id } })).toBe(1);
});

it("checking in again after ending the day is refused, not silently ignored", async () => {
  await arrive();
  await endDay(staff(), evening);
  await expect(arrive(org.staffA.user, evening)).rejects.toMatchObject({ code: "CONFLICT" });
});
