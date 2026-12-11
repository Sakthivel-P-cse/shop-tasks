import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, expect, it } from "vitest";
import type { TaskRepeat } from "@/generated/prisma/client";
import { db } from "@/lib/db";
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
const atB = () => db.task.findMany({ where: { siteId: org.siteB.id }, orderBy: { title: "asc" } });

it("copies repeating tasks only, with nobody assigned and the other branch's location left behind", async () => {
  await task("Open shop", "DAILY");
  await task("Stock count", "WEEKLY");
  await task("One delivery", "ONCE");
  await task("Retired", "DAILY", false);

  expect(await copyTasks(admin(), org.siteA.id, org.siteB.id)).toEqual({ copied: 2 });

  const copies = await atB();
  expect(copies.map((t) => t.title)).toEqual(["Open shop", "Stock count"]);
  expect(copies[1]).toMatchObject({ assigneeId: null, targetLat: null, targetLng: null, startDate: "2026-01-05", deadlineTime: "09:30" });
});

it("copying twice, even at the same moment, makes no duplicates", async () => {
  await task("Open shop", "DAILY");
  await Promise.all([copyTasks(admin(), org.siteA.id, org.siteB.id), copyTasks(admin(), org.siteA.id, org.siteB.id)]);
  expect(await copyTasks(admin(), org.siteA.id, org.siteB.id)).toEqual({ copied: 0 });
  expect(await atB()).toHaveLength(1);
});

it("only an admin may copy, and not onto the same branch", async () => {
  await expect(copyTasks(actor(org.managerA.user), org.siteA.id, org.siteB.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(copyTasks(admin(), org.siteA.id, org.siteA.id)).rejects.toMatchObject({ code: "VALIDATION" });
  await expect(copyTasks(admin(), org.siteA.id, randomUUID())).rejects.toMatchObject({ code: "NOT_FOUND" });
});
