import { afterAll, beforeEach, expect, it } from "vitest";
import { istDateTime } from "@shop/shared";
import { db } from "@/lib/db";
import { challengeStandings, createChallenge } from "@/server/ranking/challenge";
import { actor, makeOrg, makeUser, resetDb } from "./helpers";

afterAll(() => db.$disconnect());

let org: Awaited<ReturnType<typeof makeOrg>>;
let taskTypeId: string;

beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
  taskTypeId = (await db.taskType.create({ data: { name: "Labels", steps: [] } })).id;
});

/** Runs for one site: `onTime` runs done on time, `late` runs done late. Dates fall in December 2026. */
async function runsAt(siteId: string, onTime: number, late: number): Promise<void> {
  const { user } = await makeUser({ siteId });
  const task = await db.task.create({
    data: { taskTypeId, title: "Labels", siteId, createdById: org.admin.user.id, deadlineTime: "17:30", repeat: "DAILY", startDate: "2026-12-01" },
  });
  const rows = Array.from({ length: onTime + late }, (_, i) => {
    const date = `2026-12-${String(i + 1).padStart(2, "0")}`;
    return {
      taskId: task.id,
      date,
      siteId,
      assigneeId: user.id,
      steps: [],
      dueAt: istDateTime(date, "17:30"),
      status: "APPROVED" as const,
      submittedAt: istDateTime(date, i < onTime ? "17:00" : "18:00"),
    };
  });
  await db.taskRun.createMany({ data: rows });
}

it("only admins create challenges", async () => {
  const input = { name: "December on time", startDate: "2026-12-01", endDate: "2026-12-31", targetPercent: 80 };
  await expect(createChallenge(actor(org.managerA.user), input)).rejects.toMatchObject({ code: "FORBIDDEN" });
  const created = await createChallenge(actor(org.admin.user), input);
  expect(created).toMatchObject({ name: "December on time", targetPercent: 80 });
});

it("orders sites by on-time percentage and marks who met the target", async () => {
  const challenge = await db.challenge.create({
    data: { name: "December on time", startDate: "2026-12-01", endDate: "2026-12-31", targetPercent: 80 },
  });
  await runsAt(org.siteA.id, 9, 1);
  await runsAt(org.siteB.id, 5, 5);

  expect(await challengeStandings(challenge.id)).toEqual([
    { rank: 1, site: "Shop A", percent: 90, met: true },
    { rank: 2, site: "Shop B", percent: 50, met: false },
  ]);
});

it("ignores runs outside the challenge dates and sites with no counted runs", async () => {
  const challenge = await db.challenge.create({
    data: { name: "First week", startDate: "2026-12-01", endDate: "2026-12-07", targetPercent: 50 },
  });
  await runsAt(org.siteA.id, 2, 0);
  const task = await db.task.findFirstOrThrow({ where: { siteId: org.siteA.id } });
  await db.taskRun.create({
    data: { taskId: task.id, date: "2026-12-10", siteId: org.siteA.id, steps: [], dueAt: istDateTime("2026-12-10", "17:30"), status: "OVERDUE" },
  });
  expect(await challengeStandings(challenge.id)).toEqual([{ rank: 1, site: "Shop A", percent: 100, met: true }]);
  await expect(challengeStandings("00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ code: "NOT_FOUND" });
});
