import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { runSpotChecks } from "@/server/automation/spot-check";
import { actor, makeOrg, makeUser, resetDb } from "./helpers";

const now = new Date("2026-01-02T05:00:00Z"); // 10:30 IST, 2 Jan
const checkedInAt = new Date("2026-01-02T03:30:00Z"); // 09:00 IST, so an hour has passed
const always = () => 0; // below any chance: the check goes ahead
let org: Awaited<ReturnType<typeof makeOrg>>;
let person: Awaited<ReturnType<typeof makeUser>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
  person = await makeUser({ siteId: org.siteA.id });
  await db.shift.create({ data: { userId: person.user.id, siteId: org.siteA.id, date: "2026-01-02", checkInAt: checkedInAt } });
  await db.spotCheckSetting.create({ data: { siteId: org.siteA.id, enabled: true, perWeek: 2, minutes: 15 } });
});
afterAll(() => db.$disconnect());

const spotChecks = (userId: string) =>
  db.taskRun.count({ where: { assigneeId: userId, task: { taskType: { name: "Spot check" } } } });

/** A spot check the person already had on an earlier day. */
async function earlierCheck(userId: string, date: string) {
  const type = await db.taskType.upsert({ where: { name: "Spot check" }, update: {}, create: { name: "Spot check", steps: [] } });
  const task = await db.task.create({
    data: { taskTypeId: type.id, title: `Spot ${date}`, siteId: org.siteA.id, deadlineTime: "23:00", repeat: "ONCE", startDate: date },
  });
  await db.taskRun.create({ data: { taskId: task.id, date, siteId: org.siteA.id, assigneeId: userId, steps: [], dueAt: now } });
}

it("a checked-in person gets one spot check a day, with a fixed random", async () => {
  await runSpotChecks(now, always);
  await runSpotChecks(now, always);
  expect(await spotChecks(person.user.id)).toBe(1);
  const task = await db.task.findFirstOrThrow({ where: { taskType: { name: "Spot check" } } });
  expect(task.createdById).toBeNull();
});

it("the weekly limit is respected", async () => {
  await earlierCheck(person.user.id, "2025-12-31");
  await earlierCheck(person.user.id, "2026-01-01");
  await runSpotChecks(now, always);
  expect(await spotChecks(person.user.id)).toBe(2);
});

it("only checked-in staff get one", async () => {
  const notIn = await makeUser({ siteId: org.siteA.id });
  await runSpotChecks(now, always);
  expect(await spotChecks(notIn.user.id)).toBe(0);
  expect(await spotChecks(org.managerA.user.id)).toBe(0);
});

it("a site with the setting off gets none", async () => {
  await db.spotCheckSetting.update({ where: { siteId: org.siteA.id }, data: { enabled: false } });
  await runSpotChecks(now, always);
  expect(await spotChecks(person.user.id)).toBe(0);
});

it("nobody who has just arrived is checked, nor anyone on leave", async () => {
  await db.shift.update({ where: { userId_date: { userId: person.user.id, date: "2026-01-02" } }, data: { checkInAt: new Date(now.getTime() - 30 * 60_000) } });
  await runSpotChecks(now, always);
  expect(await spotChecks(person.user.id)).toBe(0);
  await db.shift.update({ where: { userId_date: { userId: person.user.id, date: "2026-01-02" } }, data: { checkInAt: checkedInAt } });
  await db.leave.create({ data: { userId: person.user.id, fromDate: "2026-01-02", toDate: "2026-01-02", status: "APPROVED" } });
  await runSpotChecks(now, always);
  expect(await spotChecks(person.user.id)).toBe(0);
});

it("no check when its 15 minutes would run past 18:00, or before 10:00", async () => {
  await runSpotChecks(new Date("2026-01-02T12:20:00Z"), always); // 17:50 IST
  await runSpotChecks(new Date("2026-01-02T03:50:00Z"), always); // 09:20 IST
  expect(await spotChecks(person.user.id)).toBe(0);
});

it("a random roll above the chance makes nothing", async () => {
  await runSpotChecks(now, () => 0.99);
  expect(await spotChecks(person.user.id)).toBe(0);
});
