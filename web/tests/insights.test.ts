import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, expect, it } from "vitest";
import type { RunStatus } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { insights } from "@/server/ranking/insights";
import { actor, makeOrg, resetDb } from "./helpers";

const now = new Date("2026-01-08T05:00:00Z");
const today = "2026-01-08";
let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

async function task(title: string, siteId = org.siteA.id) {
  const type = await db.taskType.create({ data: { name: randomUUID(), steps: [] } });
  return db.task.create({ data: { taskTypeId: type.id, title, siteId, deadlineTime: "10:00", repeat: "DAILY", startDate: "2026-01-01" } });
}

interface Over { status?: RunStatus; flagReason?: string; reviewedAfterS?: number; assigneeId?: string }
async function run(t: { id: string; siteId: string }, date: string, o: Over = {}) {
  const dueAt = new Date(`${date}T04:30:00Z`);
  const submittedAt = o.reviewedAfterS === undefined ? null : new Date(dueAt.getTime() - 60_000);
  await db.taskRun.create({
    data: {
      taskId: t.id, siteId: t.siteId, date, dueAt, steps: [], status: o.status ?? "PENDING", flagReason: o.flagReason,
      assigneeId: o.assigneeId, submittedAt,
      ...(submittedAt && { reviewedById: org.managerA.user.id, reviewedAt: new Date(submittedAt.getTime() + o.reviewedAfterS! * 1000) }),
    },
  });
}

it("counts today's tasks per branch", async () => {
  await run(await task("a"), today, { status: "APPROVED" });
  await run(await task("b"), today, { status: "OVERDUE", flagReason: "Photo is dark or blank" });
  await run(await task("c"), today);
  await run(await task("d", org.siteB.id), today, { status: "SUBMITTED" });

  const { sites } = await insights(actor(org.admin.user), now);

  expect(sites).toEqual([
    { name: "Shop A", total: 3, done: 1, late: 1, flagged: 1 },
    { name: "Shop B", total: 1, done: 1, late: 0, flagged: 0 },
  ]);
});

it("names a task that was late three days in the last seven, and not one late twice", async () => {
  const often = await task("Open the shutter");
  const rarely = await task("Sweep");
  for (const date of ["2026-01-05", "2026-01-06", "2026-01-07"]) await run(often, date, { status: "OVERDUE" });
  for (const date of ["2026-01-06", "2026-01-07"]) await run(rarely, date, { status: "FAILED" });

  const { oftenLate } = await insights(actor(org.admin.user), now);

  expect(oftenLate).toEqual([{ title: "Open the shutter", site: "Shop A", times: 3 }]);
});

it("points out approvals made seconds after submission, five or more times for one person", async () => {
  const quick = await task("Quick");
  for (let day = 2; day <= 6; day++) {
    await run(quick, `2026-01-0${day}`, { status: "APPROVED", reviewedAfterS: 3, assigneeId: org.staffA.user.id });
  }
  const slow = await task("Slow");
  for (let day = 2; day <= 6; day++) {
    await run(slow, `2026-01-0${day}`, { status: "APPROVED", reviewedAfterS: 600, assigneeId: org.staffB.user.id });
  }

  const { quickApprovals } = await insights(actor(org.admin.user), now);

  expect(quickApprovals).toEqual([{ reviewer: "Test User", person: "Test User", times: 5 }]);
});

it("a manager sees only their branch and no one's approval habits; staff see nothing", async () => {
  await run(await task("a"), today);
  await run(await task("d", org.siteB.id), today);
  const mine = await insights(actor(org.managerA.user), now);
  expect(mine.sites.map((s) => s.name)).toEqual(["Shop A"]);
  expect(mine.quickApprovals).toEqual([]);
  await expect(insights(actor(org.staffA.user), now)).rejects.toMatchObject({ code: "FORBIDDEN" });
});
