import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { materializeRuns } from "@/server/tasks/tasks.service";
import { occursOn } from "@/server/tasks/schedule";
import { makeOrg, resetDb } from "./helpers";

beforeEach(async () => {
  await resetDb();
});
afterAll(() => db.$disconnect());

it("a monthly task on the 31st runs on the last day of shorter months", () => {
  const monthly = { repeat: "MONTHLY" as const, startDate: "2026-01-31" };
  expect(occursOn(monthly, "2026-02-28")).toBe(true);
  expect(occursOn(monthly, "2026-02-27")).toBe(false);
  expect(occursOn(monthly, "2026-03-31")).toBe(true);
  expect(occursOn(monthly, "2026-04-30")).toBe(true);
});

it("a weekly task runs on its weekday only", () => {
  const weekly = { repeat: "WEEKLY" as const, startDate: "2026-01-05" }; // a Monday
  expect(occursOn(weekly, "2026-01-12")).toBe(true);
  expect(occursOn(weekly, "2026-01-06")).toBe(false);
});

it("materialises a monthly task on the last day of February, and not the day before", async () => {
  const org = await makeOrg();
  const type = await db.taskType.create({ data: { name: "Freezer", steps: [{ name: "Read", proofs: ["NUMBER"] }] } });
  await db.task.create({
    data: {
      taskTypeId: type.id,
      title: "Freezer check",
      siteId: org.siteA.id,
      createdById: org.admin.user.id,
      deadlineTime: "23:00",
      repeat: "MONTHLY",
      startDate: "2026-01-31",
    },
  });
  expect(await materializeRuns("2026-02-27")).toBe(0);
  expect(await materializeRuns("2026-02-28")).toBe(1);
  expect(await materializeRuns("2026-02-28")).toBe(0);
});

it("a weekly task does not run the next day", async () => {
  const org = await makeOrg();
  const type = await db.taskType.create({ data: { name: "Vehicle", steps: [{ name: "Check", proofs: ["CHECK"] }] } });
  await db.task.create({
    data: {
      taskTypeId: type.id,
      title: "Vehicle check",
      siteId: org.siteA.id,
      createdById: org.admin.user.id,
      deadlineTime: "23:00",
      repeat: "WEEKLY",
      startDate: "2026-01-05",
    },
  });
  expect(await materializeRuns("2026-01-12")).toBe(1);
  expect(await materializeRuns("2026-01-13")).toBe(0);
});
