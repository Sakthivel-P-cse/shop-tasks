import { istDateTime } from "@shop/shared";
import { afterAll, expect, it, vi } from "vitest";
import { POST } from "@/app/api/internal/tick/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { tick } from "@/server/jobs/tick";
import { createTask } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, request, resetDb } from "./helpers";

afterAll(() => db.$disconnect());

it("rejects a missing or incorrect scheduler secret", async () => {
  for (const token of [undefined, "x".repeat(env.CRON_SECRET.length)]) {
    expect((await POST(request("POST", "/api/internal/tick", { token }))).status).toBe(401);
  }
});

it("concurrent and repeated ticks produce one run and one reassignment notification", async () => {
  await resetDb();
  const { siteA, admin, managerA, staffA } = await makeOrg();
  const type = await createTaskType(actor(admin.user), { name: "Labels", steps: [{ name: "Print", proofs: ["CHECK"] }] });
  const task = await createTask(actor(managerA.user), {
    taskTypeId: type.id, title: "Print labels", details: "", siteId: siteA.id, assigneeId: staffA.user.id, repeat: "DAILY", deadlineTime: "20:00",
  }, istDateTime("2026-01-01", "09:00"));
  await db.user.update({ where: { id: staffA.user.id }, data: { active: false } });

  const now = istDateTime("2026-01-02", "11:00");
  expect(await Promise.all([tick(now), tick(now)])).toEqual([{ failed: [] }, { failed: [] }]);
  expect(await tick(now)).toEqual({ failed: [] });
  const runs = await db.taskRun.findMany({ where: { taskId: task.id } });
  expect(runs).toMatchObject([{ assigneeId: null, status: "PENDING", date: "2026-01-02" }]);
  expect(await db.notification.findMany({ where: { userId: managerA.user.id } })).toMatchObject([{ runId: runs[0].id }]);
});

it("lists a failed job and continues running later jobs", async () => {
  const logError = vi.spyOn(console, "error").mockImplementation(() => {});
  const later = vi.fn(async () => {});
  const now = new Date();
  try {
    expect(await tick(now, [
      { name: "first", run: async () => { throw new Error("example job failure"); } },
      { name: "later", run: later },
    ])).toEqual({ failed: ["first"] });
    expect(later).toHaveBeenCalledWith(now);
  } finally {
    logError.mockRestore();
  }
});
