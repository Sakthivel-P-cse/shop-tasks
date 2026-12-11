import { istDateTime, addDays } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { awardBadges } from "@/server/jobs/badges";
import { makeOrg, makeUser, resetDb } from "./helpers";

afterAll(() => db.$disconnect());

let org: Awaited<ReturnType<typeof makeOrg>>;
let ana: { id: string };
let taskId: string;

beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
  ana = (await makeUser({ siteId: org.siteA.id })).user;
  const type = await db.taskType.create({ data: { name: "Labels", steps: [] } });
  taskId = (await db.task.create({
    data: { taskTypeId: type.id, title: "Labels", siteId: org.siteA.id, createdById: org.admin.user.id, deadlineTime: "17:30", repeat: "DAILY", startDate: "2026-01-01" },
  })).id;
});

/** Approved, on-time runs for consecutive days ending on the given day (YYYY-MM-DD). */
async function onTimeDaysEnding(last: string, count: number, late = false): Promise<void> {
  const dates = Array.from({ length: count }, (_, i) => addDays(last, i - count + 1));
  await db.taskRun.createMany({
    data: dates.map((date) => ({
      taskId,
      date,
      siteId: org.siteA.id,
      assigneeId: ana.id,
      steps: [],
      dueAt: istDateTime(date, "17:30"),
      status: "APPROVED" as const,
      submittedAt: istDateTime(date, late ? "18:00" : "17:00"),
    })),
  });
}

const at = (date: string) => istDateTime(addDays(date, 1), "09:00");

it("awards a 7-day streak once and tells the person", async () => {
  await onTimeDaysEnding("2026-12-13", 7);
  await awardBadges(at("2026-12-13"));
  await awardBadges(at("2026-12-13"));

  expect(await db.badge.findMany({ where: { userId: ana.id } })).toMatchObject([{ kind: "STREAK_7" }]);
  expect(await db.notification.count({ where: { userId: ana.id, kind: "BADGE" } })).toBe(1);
});

it("keeps an earned badge after the streak breaks", async () => {
  await onTimeDaysEnding("2026-12-13", 7);
  await awardBadges(at("2026-12-13"));
  await db.taskRun.create({
    data: { taskId, date: "2026-12-14", siteId: org.siteA.id, assigneeId: ana.id, steps: [], dueAt: istDateTime("2026-12-14", "17:30"), status: "OVERDUE" },
  });
  await awardBadges(at("2026-12-14"));
  expect(await db.badge.findMany({ where: { userId: ana.id } })).toMatchObject([{ kind: "STREAK_7" }]);
});

it("awards 30 days in a row", async () => {
  await onTimeDaysEnding("2026-12-13", 30);
  await awardBadges(at("2026-12-13"));
  expect((await db.badge.findMany({ where: { userId: ana.id } })).map((b) => b.kind).sort()).toEqual([
    "STREAK_30",
    "STREAK_7",
  ]);
});

it("awards 100 tasks done on time", async () => {
  await onTimeDaysEnding("2026-12-13", 100);
  await awardBadges(at("2026-12-13"));
  expect((await db.badge.findMany({ where: { userId: ana.id } })).map((b) => b.kind).sort()).toEqual([
    "ONTIME_100",
    "STREAK_30",
    "STREAK_7",
  ]);
});

it("does not award on-time badges to late work", async () => {
  await onTimeDaysEnding("2026-12-13", 7, true);
  await awardBadges(at("2026-12-13"));
  expect(await db.badge.count({ where: { userId: ana.id } })).toBe(0);
});
