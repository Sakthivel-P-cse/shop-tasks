import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, expect, it } from "vitest";
import type { TaskRepeat } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { dailyRuns } from "@/server/jobs/daily-runs";
import { markOverdue } from "@/server/jobs/overdue";
import { copyTasks } from "@/server/tasks/copy";
import { actor, makeOrg, resetDb } from "./helpers";

let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());
const admin = () => actor(org.admin.user);

async function task(title: string, repeat: TaskRepeat, active = true) {
  const type = await db.taskType.create({ data: { name: randomUUID(), steps: [] } });
  await db.task.create({
    data: {
      taskTypeId: type.id, title, siteId: org.siteA.id, createdById: org.admin.user.id, assigneeId: org.staffA.user.id,
      deadlineTime: "09:30", repeat, startDate: "2026-01-05", active, targetLat: 1, targetLng: 2,
    },
  });
}
const afternoon = new Date("2026-01-07T08:30:00Z"); // 14:00 in India, after the 09:30 deadline
const copy = (now = afternoon) => copyTasks(admin(), org.siteA.id, org.siteB.id, now);
const atB = () => db.task.findMany({ where: { siteId: org.siteB.id }, orderBy: { title: "asc" } });

it("copies repeating tasks only, with nobody assigned and the other branch's location left behind", async () => {
  await task("Open shop", "DAILY");
  await task("Stock count", "WEEKLY");
  await task("One delivery", "ONCE");
  await task("Retired", "DAILY", false);

  expect(await copy()).toEqual({ copied: 2 });

  const copies = await atB();
  expect(copies.map((t) => t.title)).toEqual(["Open shop", "Stock count"]);
  expect(copies[1]).toMatchObject({ assigneeId: null, targetLat: null, targetLng: null, startDate: "2026-01-12", deadlineTime: "09:30" });
});

it("copying twice, even at the same moment, makes no duplicates", async () => {
  await task("Open shop", "DAILY");
  await Promise.all([copy(), copy()]);
  expect(await copy()).toEqual({ copied: 0 });
  expect(await atB()).toHaveLength(1);
});

it("only an admin may copy, and not onto the same branch", async () => {
  await expect(copyTasks(actor(org.managerA.user), org.siteA.id, org.siteB.id, afternoon)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(copyTasks(admin(), org.siteA.id, org.siteA.id, afternoon)).rejects.toMatchObject({ code: "VALIDATION" });
  await expect(copyTasks(admin(), org.siteA.id, randomUUID(), afternoon)).rejects.toMatchObject({ code: "NOT_FOUND" });
});

it("copying after the deadline makes nothing overdue today; the tasks start next time", async () => {
  await task("Open shop", "DAILY");
  await copy();
  await dailyRuns(afternoon);
  await markOverdue(afternoon);
  expect(await db.taskRun.count({ where: { siteId: org.siteB.id } })).toBe(0);
  expect((await atB())[0].startDate).toBe("2026-01-08");
});

it("copying before the deadline starts today", async () => {
  await task("Open shop", "DAILY");
  await copy(new Date("2026-01-07T02:00:00Z")); // 07:30 in India
  expect((await atB())[0].startDate).toBe("2026-01-07");
});

it("a monthly task keeps its day of the month", async () => {
  await task("Audit", "MONTHLY"); // started on the 5th
  await copy();
  expect((await atB())[0].startDate).toBe("2026-02-05");
});

it("leaves out delivery tasks, which cannot be finished without a customer phone", async () => {
  await task("Open shop", "DAILY");
  await task("Daily delivery", "DAILY");
  const delivery = await db.task.findFirstOrThrow({ where: { title: "Daily delivery" } });
  await db.taskType.update({ where: { id: delivery.taskTypeId }, data: { steps: [{ name: "Hand over", proofs: ["OTP"] }] } });
  expect(await copy()).toEqual({ copied: 1 });
  expect((await atB()).map((t) => t.title)).toEqual(["Open shop"]);
});
