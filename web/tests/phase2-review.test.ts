import { afterAll, beforeEach, expect, it } from "vitest";
import { PATCH as taskPATCH } from "@/app/api/v1/tasks/[id]/route";
import { db } from "@/lib/db";
import { decideLeave, requestLeave } from "@/server/leave/service";
import { rejectRun } from "@/server/tasks/review.service";
import { myRuns, submitRun } from "@/server/tasks/runs.service";
import { createTask, listTasks, materializeRuns } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, request, resetDb, tokenFor } from "./helpers";

const day1 = new Date("2026-01-01T05:00:00Z"); // 10:30 IST, 1 Jan
const day2 = new Date("2026-01-02T05:00:00Z"); // 10:30 IST, 2 Jan
let org: Awaited<ReturnType<typeof makeOrg>>;
let typeId: string;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
  typeId = (await createTaskType(actor(org.admin.user), { name: "Plain", steps: [{ name: "Do", proofs: ["CHECK"] }] })).id;
});
afterAll(() => db.$disconnect());

const base = () => ({ taskTypeId: typeId, title: "Job", details: "", siteId: org.siteA.id, deadlineTime: "23:00", startToday: true });

it("a rejected task is still there the next morning", async () => {
  await createTask(actor(org.managerA.user), { ...base(), repeat: "ONCE", assigneeId: org.staffA.user.id }, day1);
  const run = await db.taskRun.findFirstOrThrow();
  await submitRun(actor(org.staffA.user), run.id, day1);
  await rejectRun(actor(org.managerA.user), run.id, "redo it", day2);
  expect(await myRuns(actor(org.staffA.user), "2026-01-02")).toMatchObject([{ id: run.id, status: "PENDING" }]);
});

it("yesterday's finished work does not follow people into today", async () => {
  await createTask(actor(org.managerA.user), { ...base(), repeat: "ONCE", assigneeId: org.staffA.user.id }, day1);
  const run = await db.taskRun.findFirstOrThrow();
  await submitRun(actor(org.staffA.user), run.id, day1);
  expect(await myRuns(actor(org.staffA.user), "2026-01-02")).toEqual([]);
});

it("when a manager is on leave, the admin is told which runs need a new owner", async () => {
  await createTask(actor(org.admin.user), { ...base(), repeat: "DAILY", assigneeId: org.managerA.user.id }, day1);
  const leave = await requestLeave(actor(org.managerA.user), "2026-01-01", "2026-01-03");
  await decideLeave(actor(org.admin.user), leave.id, true);
  await materializeRuns("2026-01-02");
  const notes = (userId: string) => db.notification.count({ where: { userId, kind: "RUN_UNASSIGNED" } });
  expect(await notes(org.admin.user.id)).toBeGreaterThanOrEqual(2); // today's run and tomorrow's
  expect(await notes(org.managerA.user.id)).toBe(0);
});

it("staff on leave still tell their own manager", async () => {
  await createTask(actor(org.managerA.user), { ...base(), repeat: "ONCE", assigneeId: org.staffA.user.id }, day1);
  const leave = await requestLeave(actor(org.staffA.user), "2026-01-01", "2026-01-02");
  await decideLeave(actor(org.managerA.user), leave.id, true);
  expect(await db.notification.count({ where: { userId: org.managerA.user.id, kind: "RUN_UNASSIGNED" } })).toBe(1);
  expect(await db.notification.count({ where: { userId: org.admin.user.id, kind: "RUN_UNASSIGNED" } })).toBe(0);
});

it("a site with no manager sends the notice to the admins instead of dropping it", async () => {
  const lone = await db.site.create({ data: { name: "Lone", kind: "SHOP", lat: 1, lng: 1 } });
  const { makeUser } = await import("./helpers");
  const worker = await makeUser({ siteId: lone.id });
  await createTask(actor(org.admin.user), { ...base(), siteId: lone.id, repeat: "DAILY", assigneeId: worker.user.id }, day1);
  await db.user.update({ where: { id: worker.user.id }, data: { active: false } });
  await materializeRuns("2026-01-02");
  expect(await db.notification.count({ where: { userId: org.admin.user.id, kind: "RUN_UNASSIGNED" } })).toBe(1);
});

it("a daily task can be stopped, and then makes no more runs", async () => {
  const task = await createTask(actor(org.managerA.user), { ...base(), repeat: "DAILY", assigneeId: org.staffA.user.id, startToday: false }, day1);
  const token = await tokenFor(org.managerA.user, org.managerA.password);
  const res = await taskPATCH(request("PATCH", "/x", { token, body: { active: false } }), { params: Promise.resolve({ id: task.id }) });
  expect(res.status).toBe(200);
  expect(await materializeRuns("2026-01-05")).toBe(0);
});

it("only people who manage the site can stop its tasks", async () => {
  const task = await createTask(actor(org.managerA.user), { ...base(), repeat: "DAILY", startToday: false }, day1);
  const other = await tokenFor(org.staffB.user, org.staffB.password);
  const call = (token: string) => taskPATCH(request("PATCH", "/x", { token, body: { active: false } }), { params: Promise.resolve({ id: task.id }) });
  expect((await call(other)).status).toBe(403);
  const { makeUser } = await import("./helpers");
  const otherManager = await makeUser({ role: "MANAGER", siteId: org.siteB.id });
  expect((await call(await tokenFor(otherManager.user, otherManager.password))).status).toBe(404);
});

it("managers list only their own site's tasks", async () => {
  await createTask(actor(org.managerA.user), { ...base(), repeat: "DAILY", startToday: false }, day1);
  await createTask(actor(org.admin.user), { ...base(), siteId: org.siteB.id, title: "B job", repeat: "DAILY", startToday: false }, day1);
  expect((await listTasks(actor(org.managerA.user))).map((t) => t.siteId)).toEqual([org.siteA.id]);
  expect(await listTasks(actor(org.admin.user))).toHaveLength(2);
});
