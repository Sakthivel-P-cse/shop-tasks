import { beforeEach, describe, expect, it } from "vitest";
import type { User } from "@/generated/prisma/client";
import { POST as approve } from "@/app/api/v1/runs/approve/route";
import { db } from "@/lib/db";
import { escalateReview } from "@/server/jobs/escalate-review";
import { approveRuns, excuseRun, rejectRun } from "@/server/tasks/review.service";
import { failRun, submitRun } from "@/server/tasks/runs.service";
import { createTask } from "@/server/tasks/tasks.service";
import { actor, at, makeOrg, request, resetDb, t0, tokenFor } from "./helpers";

beforeEach(resetDb);

async function setup() {
  const org = await makeOrg();
  const admin = actor(org.admin.user);
  const manager = actor(org.managerA.user);
  const taskType = await db.taskType.create({ data: { name: "Cleaning", steps: [{ name: "Clean", proofs: ["CHECK"] }] } });

  async function runFor(user: User, submit = true) {
    const task = await createTask(admin, {
      taskTypeId: taskType.id,
      siteId: user.siteId!,
      assigneeId: user.id,
      title: "Clean the counter",
      details: "",
      deadlineTime: "23:00",
      repeat: "ONCE",
      startToday: true,
    }, t0);
    const run = await db.taskRun.findFirstOrThrow({ where: { taskId: task.id } });
    if (submit) await submitRun(actor(user), run.id, t0);
    return run.id;
  }

  return { ...org, admin, manager, runFor };
}

describe("run review", () => {
  it("rejects a manager's own run and hides runs from other sites", async () => {
    const { managerA, staffB, runFor } = await setup();
    const token = await tokenFor(managerA.user, managerA.password);
    const own = await runFor(managerA.user);
    const foreign = await runFor(staffB.user);

    for (const [id, status, code] of [[own, 403, "FORBIDDEN"], [foreign, 404, "NOT_FOUND"]] as const) {
      const res = await approve(request("POST", "/api/v1/runs/approve", { token, body: { runIds: [id] } }));
      expect(res.status).toBe(status);
      expect(await res.json()).toMatchObject({ error: { code } });
    }
    expect(await db.taskRun.count({ where: { status: "SUBMITTED" } })).toBe(2);
  });

  it("approves submitted runs and skips previously approved runs", async () => {
    const { manager, staffA, runFor } = await setup();
    const first = await runFor(staffA.user);
    const second = await runFor(staffA.user);
    const third = await runFor(staffA.user);
    await approveRuns(manager, [second], at(60));

    expect(await approveRuns(manager, [first, second, third], at(120))).toEqual({
      approved: [first, third], skipped: [{ id: second, reason: "CONFLICT" }],
    });
    expect(await db.auditLog.count({ where: { action: "RUN_APPROVED", actorId: manager.id } })).toBe(3);
  });

  it("does not review the same submission twice under concurrent approvals", async () => {
    const { manager, admin, staffA, runFor } = await setup();
    const id = await runFor(staffA.user);
    const results = await Promise.all([approveRuns(manager, [id], at(60)), approveRuns(admin, [id], at(60))]);

    expect(results.flatMap(({ approved }) => approved)).toEqual([id]);
    expect(await db.auditLog.count({ where: { action: "RUN_APPROVED", target: id } })).toBe(1);
  });

  it("requires a rejection reason and notifies the assignee to submit again", async () => {
    const { manager, staffA, runFor } = await setup();
    const id = await runFor(staffA.user);

    await expect(rejectRun(manager, id, " ", at(60))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(rejectRun(manager, id, " Clean the second shelf. ", at(60))).resolves.toMatchObject({
      status: "PENDING", reason: "Clean the second shelf.", submittedAt: null,
    });
    await expect(rejectRun(manager, id, "Another reason", at(120))).rejects.toMatchObject({ code: "CONFLICT" });
    await submitRun(actor(staffA.user), id, at(180));
    await rejectRun(manager, id, " Wipe the counter again. ", at(240));
    const notifications = await db.notification.findMany({ where: { runId: id, userId: staffA.user.id } });
    expect(notifications.map(({ body }) => body)).toEqual(expect.arrayContaining(["Clean the second shelf.", "Wipe the counter again."]));
    expect(notifications).toHaveLength(2);
  });

  it("excuses a failed run with a recorded reason", async () => {
    const { manager, staffA, runFor } = await setup();
    const id = await runFor(staffA.user, false);
    await failRun(actor(staffA.user), id, "Broken equipment");
    await expect(excuseRun(manager, id, "Equipment repair scheduled", at(60))).resolves.toMatchObject({
      status: "EXCUSED", reason: "Equipment repair scheduled",
    });
    expect(await db.auditLog.count({ where: { action: "RUN_EXCUSED", target: id } })).toBe(1);
  });

  it("escalates after 24 hours and notifies each admin once", async () => {
    const { admin, staffA, runFor } = await setup();
    const id = await runFor(staffA.user);
    const where = { runId: id, kind: "RUN_REVIEW_ESCALATED" };
    await escalateReview(at(24 * 3600));
    expect(await db.notification.count({ where })).toBe(0);

    await Promise.all([escalateReview(at(25 * 3600)), escalateReview(at(25 * 3600))]);
    await escalateReview(at(26 * 3600));
    expect(await db.notification.findMany({ where, select: { userId: true } })).toEqual([{ userId: admin.id }]);
    expect(await db.auditLog.count({ where: { action: "RUN_REVIEW_ESCALATED", target: id } })).toBe(1);
  });
});
