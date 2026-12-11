import { istDateTime, type TaskCreate } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { GET as filesGET } from "@/app/api/v1/runs/[id]/files/route";
import { GET as runsGET } from "@/app/api/v1/runs/route";
import { db } from "@/lib/db";
import { newFileKey } from "@/server/storage/storage";
import { boardRuns, claimRun, failRun, myRuns, submitRun } from "@/server/tasks/runs.service";
import { createTask, materializeRuns } from "@/server/tasks/tasks.service";
import { createTaskType, updateTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, makeUser, request, resetDb, tokenFor } from "./helpers";

const now = new Date("2026-01-01T19:00:00Z");
const today = "2026-01-02";
const tomorrow = "2026-01-03";
const steps = [{ name: "Unload", proofs: ["CHECK"] }] as const;

let org: Awaited<ReturnType<typeof makeOrg>>;
let input: TaskCreate;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
  const type = await createTaskType(actor(org.admin.user), { name: "Unload truck", steps: [{ name: "Unload", proofs: ["CHECK"] }] });
  input = {
    taskTypeId: type.id,
    title: "Unload stock",
    details: "",
    siteId: org.siteA.id,
    assigneeId: org.staffA.user.id,
    deadlineTime: "23:00",
    repeat: "DAILY",
  };
});
afterAll(() => db.$disconnect());

async function createToday(overrides: Partial<TaskCreate> = {}) {
  await createTask(actor(org.managerA.user), { ...input, ...overrides, startToday: true }, now);
  return db.taskRun.findFirstOrThrow();
}

it("starts the next Indian day and materializes each daily run only once", async () => {
  const task = await createTask(actor(org.managerA.user), input, now);
  expect(task.startDate).toBe(tomorrow);
  expect(await materializeRuns(today)).toBe(0);
  const counts = await Promise.all([materializeRuns(tomorrow), materializeRuns(tomorrow)]);
  expect(counts.reduce((total, count) => total + count, 0)).toBe(1);
  expect(await myRuns(actor(org.staffA.user), tomorrow)).toMatchObject([
    { date: tomorrow, dueAt: "2026-01-03T17:30:00.000Z", steps },
  ]);
});

it("catches up a missed one-off once even when schedulers target different dates", async () => {
  await createTask(actor(org.managerA.user), { ...input, repeat: "ONCE" }, now);
  const counts = await Promise.all([materializeRuns("2026-01-04"), materializeRuns("2026-01-05")]);
  expect(counts.reduce((total, count) => total + count, 0)).toBe(1);
  expect(await db.taskRun.count()).toBe(1);
});

it("allows one same-site claimant and hides the run from another site", async () => {
  const run = await createToday({ assigneeId: null });
  const other = await makeUser({ siteId: org.siteA.id });
  await expect(claimRun(actor(org.staffB.user), run.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  const results = await Promise.allSettled([
    claimRun(actor(org.staffA.user), run.id),
    claimRun(actor(other.user), run.id),
  ]);
  expect(results).toEqual(expect.arrayContaining([
    expect.objectContaining({ status: "fulfilled", value: expect.objectContaining({ status: "IN_PROGRESS" }) }),
    expect.objectContaining({ status: "rejected", reason: expect.objectContaining({ code: "CONFLICT" }) }),
  ]));
  expect(await db.taskRun.count({ where: { assigneeId: { not: null } } })).toBe(1);
});

it("rejects cross-site assignments, manager assignees from managers and past start-today deadlines", async () => {
  const manager = actor(org.managerA.user);
  await expect(createTask(manager, { ...input, assigneeId: org.staffB.user.id }, now))
    .rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(createTask(manager, { ...input, assigneeId: manager.id }, now))
    .rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(createTask(manager, { ...input, startToday: true, deadlineTime: "00:29" }, now))
    .rejects.toMatchObject({ code: "VALIDATION" });
  expect(await db.task.count()).toBe(0);
});

it("creates a moved assignee's run unassigned and alerts the site manager once", async () => {
  const prior = await createToday();
  await db.user.update({ where: { id: org.staffA.user.id }, data: { siteId: org.siteB.id } });
  expect(await boardRuns(actor(org.managerA.user), today)).toMatchObject([{ id: prior.id, assignee: null }]);
  await materializeRuns(tomorrow);
  await materializeRuns(tomorrow);
  const run = await db.taskRun.findFirstOrThrow({ where: { date: tomorrow } });
  expect(run.assigneeId).toBeNull();
  expect(await db.notification.findMany({ where: { runId: run.id } })).toMatchObject([
    { userId: org.managerA.user.id, kind: "RUN_UNASSIGNED" },
  ]);
});

it("preserves the run's steps when its type changes and lets only the assignee submit overdue", async () => {
  const run = await createToday();
  await updateTaskType(actor(org.admin.user), input.taskTypeId, { steps: [{ name: "Photograph", proofs: ["PHOTO"] }] });
  await db.taskRun.update({ where: { id: run.id }, data: { status: "OVERDUE" } });
  await expect(submitRun(actor(org.staffB.user), run.id, now)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(submitRun(actor(org.managerA.user), run.id, now)).rejects.toMatchObject({ code: "NOT_FOUND" });
  const submittedAt = istDateTime(tomorrow, "01:00");
  await expect(submitRun(actor(org.staffA.user), run.id, submittedAt)).resolves.toMatchObject({
    status: "SUBMITTED",
    steps,
    submittedAt: submittedAt.toISOString(),
  });
  const token = await tokenFor(org.managerA.user, org.managerA.password);
  const backlog = await runsGET(request("GET", `/api/v1/runs?view=review&date=${tomorrow}`, { token }));
  expect(await backlog.json()).toMatchObject([{ id: run.id, date: today }]);
  await materializeRuns(tomorrow);
  const [next] = await myRuns(actor(org.staffA.user), tomorrow);
  await expect(submitRun(actor(org.staffA.user), next.id, submittedAt)).rejects.toMatchObject({ code: "VALIDATION" });
  await expect(failRun(actor(org.staffA.user), next.id, " ")).rejects.toMatchObject({ code: "VALIDATION" });
  await expect(failRun(actor(org.staffA.user), next.id, " No stock ")).resolves.toMatchObject({
    status: "FAILED",
    reason: "No stock",
  });
});

it("scopes board and private files, and omits file keys from run data", async () => {
  const manager = actor(org.managerA.user);
  const key = newFileKey("reference", manager.id);
  await expect(createTask(manager, { ...input, referencePhotoKey: newFileKey("reference", org.admin.user.id) }, now))
    .rejects.toMatchObject({ code: "VALIDATION" });
  const run = await createToday({ referencePhotoKey: key, assigneeId: null });
  const token = await tokenFor(org.staffA.user, org.staffA.password);
  const listed = await runsGET(request("GET", `/api/v1/runs?date=${today}`, { token }));
  const body = await listed.json();
  expect(body).toMatchObject([{ id: run.id, task: { hasReferencePhoto: true } }]);
  expect(JSON.stringify(body)).not.toContain(key);
  await expect(boardRuns(actor(org.staffA.user), today)).rejects.toMatchObject({ code: "FORBIDDEN" });

  const path = `/api/v1/runs/${run.id}/files`;
  const ctx = { params: Promise.resolve({ id: run.id }) };
  expect((await filesGET(request("GET", path, { token }), ctx)).status).toBe(404);
  await claimRun(actor(org.staffA.user), run.id);
  const allowed = await filesGET(request("GET", path, { token }), ctx);
  expect(allowed.status).toBe(200);
  expect(allowed.headers.get("cache-control")).toBe("private, no-store");
  expect(await allowed.json()).toMatchObject({ referencePhotoUrl: expect.any(String), voiceNoteUrl: null });
  const outsider = await tokenFor(org.staffB.user, org.staffB.password);
  expect((await filesGET(request("GET", path, { token: outsider }), ctx)).status).toBe(404);
});
