import { istDateTime } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { announceEmployeeOfWeek } from "@/server/jobs/employee-of-week";
import { makeOrg, makeUser, resetDb } from "./helpers";

afterAll(() => db.$disconnect());

// Monday 14 December 2026 in India. The previous week is 7 to 13 December.
const monday9am = istDateTime("2026-12-14", "09:00");
let org: Awaited<ReturnType<typeof makeOrg>>;
let taskTypeId: string;

beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
  taskTypeId = (await db.taskType.create({ data: { name: "Labels", steps: [] } })).id;
});

/** Ten on-time runs in the previous week for one person (each run needs its own task). */
async function tenOnTimeRuns(userId: string, siteId: string): Promise<void> {
  for (let i = 0; i < 10; i++) {
    const date = `2026-12-${String(7 + (i % 7)).padStart(2, "0")}`;
    const task = await db.task.create({
      data: { taskTypeId, title: `Task ${i}`, siteId, createdById: org.admin.user.id, deadlineTime: "17:30", repeat: "DAILY", startDate: date },
    });
    await db.taskRun.create({
      data: { taskId: task.id, date, siteId, assigneeId: userId, steps: [], dueAt: istDateTime(date, "17:30"), status: "APPROVED", submittedAt: istDateTime(date, "17:00") },
    });
  }
}

it("announces the top person of last week to everyone, once", async () => {
  const ana = await makeUser({ siteId: org.siteA.id });
  await db.user.update({ where: { id: ana.user.id }, data: { name: "Ana" } });
  await tenOnTimeRuns(ana.user.id, org.siteA.id);

  await announceEmployeeOfWeek(monday9am);
  await announceEmployeeOfWeek(istDateTime("2026-12-14", "09:30"));

  const announcements = await db.notification.findMany({ where: { kind: "EMPLOYEE_OF_WEEK" } });
  const people = await db.user.count({ where: { active: true } });
  expect(announcements).toHaveLength(people);
  expect(new Set(announcements.map((n) => n.userId)).size).toBe(people);
  expect(announcements[0].body).toContain("Ana");
});

it("does nothing before Monday 09:00 or on other days", async () => {
  const ana = await makeUser({ siteId: org.siteA.id });
  await tenOnTimeRuns(ana.user.id, org.siteA.id);

  await announceEmployeeOfWeek(istDateTime("2026-12-14", "08:59"));
  await announceEmployeeOfWeek(istDateTime("2026-12-15", "10:00"));
  expect(await db.notification.count({ where: { kind: "EMPLOYEE_OF_WEEK" } })).toBe(0);
});

it("announces nothing when nobody was ranked last week", async () => {
  await announceEmployeeOfWeek(monday9am);
  expect(await db.notification.count({ where: { kind: "EMPLOYEE_OF_WEEK" } })).toBe(0);
});
