import { beforeEach, describe, expect, it } from "vitest";
import { GET, POST } from "@/app/api/v1/leave/route";
import { db } from "@/lib/db";
import { decideLeave, isOnLeave, reassignRun, requestLeave } from "@/server/leave/service";
import { claimRun, submitRun } from "@/server/tasks/runs.service";
import { createTask, materializeRuns } from "@/server/tasks/tasks.service";
import { actor, makeOrg, makeUser, request, resetDb, t0, tokenFor } from "./helpers";

const firstDay = "2026-01-01";
const nextDay = "2026-01-02";

beforeEach(resetDb);

async function setup() {
  const org = await makeOrg();
  const manager = actor(org.managerA.user);
  const staff = actor(org.staffA.user);
  const taskType = await db.taskType.create({ data: { name: "Cleaning", steps: [{ name: "Clean", proofs: ["CHECK"] }] } });
  const task = await createTask(manager, {
    taskTypeId: taskType.id,
    siteId: org.siteA.id,
    assigneeId: staff.id,
    title: "Clean the counter",
    details: "",
    deadlineTime: "23:00",
    repeat: "DAILY",
    startToday: true,
  }, t0);
  const run = await db.taskRun.findFirstOrThrow({ where: { taskId: task.id } });
  return { ...org, manager, staff, task, run };
}

describe("leave", () => {
  it("unassigns and reopens in-progress work, and leaves the next day's run unassigned", async () => {
    const { manager, staff, staffB, siteA, run, task } = await setup();
    await db.taskRun.update({ where: { id: run.id }, data: { status: "IN_PROGRESS" } });
    const leave = await requestLeave(staff, firstDay, nextDay);

    expect(await isOnLeave(staff.id, firstDay)).toBe(false);
    await expect(decideLeave(manager, leave.id, true)).resolves.toMatchObject({ status: "APPROVED", approvedById: manager.id });
    expect(await isOnLeave(staff.id, firstDay)).toBe(true);
    expect(await isOnLeave(staff.id, nextDay)).toBe(true);
    expect(await isOnLeave(staff.id, "2026-01-03")).toBe(false);

    await materializeRuns(nextDay);
    expect(await db.taskRun.findMany({ where: { taskId: task.id }, select: { assigneeId: true, status: true } })).toEqual([
      { assigneeId: null, status: "PENDING" }, { assigneeId: null, status: "PENDING" },
    ]);
    expect(await db.notification.count({ where: { userId: manager.id, kind: "RUN_UNASSIGNED" } })).toBe(2);

    await expect(claimRun(staff, run.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(reassignRun(manager, run.id, staff.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(reassignRun(manager, run.id, staffB.user.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const replacement = await makeUser({ siteId: siteA.id });
    await expect(reassignRun(manager, run.id, replacement.user.id)).resolves.toMatchObject({ assigneeId: replacement.user.id });
    expect(await db.auditLog.count({ where: { action: "RUN_REASSIGNED", target: run.id } })).toBe(1);
  });

  it("serializes approval with materialization and keeps submitted runs assigned", async () => {
    const { manager, staff, task, run } = await setup();
    await submitRun(staff, run.id, t0);
    const leave = await requestLeave(staff, firstDay, nextDay);

    await Promise.all([materializeRuns(nextDay), decideLeave(manager, leave.id, true)]);

    const runs = await db.taskRun.findMany({ where: { taskId: task.id }, orderBy: { date: "asc" } });
    expect(runs).toMatchObject([
      { date: firstDay, assigneeId: staff.id, status: "SUBMITTED" },
      { date: nextDay, assigneeId: null, status: "PENDING" },
    ]);
    expect(await db.notification.count({ where: { userId: manager.id, kind: "RUN_UNASSIGNED" } })).toBe(1);
  });

  it("lets a manager reassign open work after the original staff member moves to another site", async () => {
    const { manager, staff, siteA, siteB, run } = await setup();
    const replacement = await makeUser({ siteId: siteA.id });
    await db.user.update({ where: { id: staff.id }, data: { siteId: siteB.id } });

    await expect(reassignRun(manager, run.id, replacement.user.id)).resolves.toMatchObject({ assigneeId: replacement.user.id });
  });

  it("allows only scoped decisions and refuses a manager's own leave", async () => {
    const { admin, manager, staff, staffB } = await setup();
    const own = await requestLeave(manager, firstDay, nextDay);
    const foreign = await requestLeave(actor(staffB.user), firstDay, nextDay);
    const local = await requestLeave(staff, firstDay, nextDay);

    await expect(decideLeave(manager, own.id, true)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(decideLeave(manager, foreign.id, true)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(decideLeave(actor(admin.user), local.id, true)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(decideLeave(actor(admin.user), own.id, true)).resolves.toMatchObject({ status: "APPROVED" });
    await expect(decideLeave(manager, local.id, false)).resolves.toMatchObject({ status: "REJECTED" });
    await expect(decideLeave(manager, local.id, true)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await isOnLeave(staff.id, firstDay)).toBe(false);
  });

  it("validates dates and only lists leave visible to the signed-in user", async () => {
    const { managerA, staff, staffB } = await setup();
    const token = await tokenFor(managerA.user, managerA.password);
    const local = await requestLeave(staff, firstDay, nextDay);
    await requestLeave(actor(staffB.user), firstDay, nextDay);
    await expect(requestLeave(staff, nextDay, firstDay)).rejects.toMatchObject({ code: "VALIDATION" });

    const invalid = await POST(request("POST", "/api/v1/leave", { token, body: { fromDate: "2026-02-30", toDate: nextDay } }));
    expect(invalid.status).toBe(400);
    const list = await GET(request("GET", "/api/v1/leave", { token }));
    expect(await list.json()).toMatchObject([{ id: local.id }]);
  });
});
