import { istDateTime } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { changePassword } from "@/server/auth/account";
import { login } from "@/server/auth/sessions";
import { dailyRuns } from "@/server/jobs/daily-runs";
import { sendDailySummary } from "@/server/jobs/daily-summary";
import { sendReminders } from "@/server/jobs/reminders";
import { myRuns } from "@/server/tasks/runs.service";
import { createTask } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, resetDb } from "./helpers";

const at = (hhmm: string, date = "2026-01-02") => istDateTime(date, hhmm);
let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

async function daily(deadlineTime: string) {
  const type = await createTaskType(actor(org.admin.user), { name: "Night", steps: [{ name: "Do", proofs: ["CHECK"] }] });
  await createTask(actor(org.managerA.user), {
    taskTypeId: type.id, title: "Night lock", details: "", siteId: org.siteA.id, assigneeId: org.staffA.user.id,
    deadlineTime, repeat: "DAILY",
  }, at("09:00", "2026-01-01"));
}

it("a 00:30 deadline gets its calm reminder at 22:30 the night before", async () => {
  await daily("00:30");
  await db.shift.create({ data: { userId: org.staffA.user.id, siteId: org.siteA.id, date: "2026-01-02", checkInAt: at("14:00") } });
  await dailyRuns(at("22:30"));
  await sendReminders(at("22:30"));
  expect(await db.notification.count({ where: { userId: org.staffA.user.id, kind: "REMINDER" } })).toBe(1);
  const list = await myRuns(actor(org.staffA.user), "2026-01-02", at("22:30"));
  expect(list.map((r) => r.date)).toContain("2026-01-03");
});

it("a normal deadline is not created a day early", async () => {
  await daily("18:00");
  await dailyRuns(at("22:30"));
  expect(await db.taskRun.count({ where: { date: "2026-01-03" } })).toBe(0);
});

it("changing the password on the web stops pushes to the signed-out phone", async () => {
  const phone = org.staffA.user.phone;
  const password = org.staffA.password;
  await login({ phone, password, client: "MOBILE", deviceId: "p1" }, new Date());
  await db.device.update({ where: { userId: org.staffA.user.id }, data: { pushToken: "ExponentPushToken[a]" } });
  const web = await login({ phone, password, client: "WEB" }, new Date());
  await changePassword({ ...actor(org.staffA.user), sessionId: web.sessionId }, password, "another-pass-1", new Date());
  expect((await db.device.findUniqueOrThrow({ where: { userId: org.staffA.user.id } })).pushToken).toBeNull();
});

it("changing the password on the phone keeps that phone's pushes", async () => {
  const phone = org.staffA.user.phone;
  const password = org.staffA.password;
  const mobile = await login({ phone, password, client: "MOBILE", deviceId: "p1" }, new Date());
  await db.device.update({ where: { userId: org.staffA.user.id }, data: { pushToken: "ExponentPushToken[a]" } });
  await changePassword({ ...actor(org.staffA.user), sessionId: mobile.sessionId }, password, "another-pass-1", new Date());
  expect((await db.device.findUniqueOrThrow({ where: { userId: org.staffA.user.id } })).pushToken).toBe("ExponentPushToken[a]");
});

it("a task not yet due at summary time is not counted as missed", async () => {
  await daily("23:45");
  await dailyRuns(at("09:00"));
  await sendDailySummary(at("23:30"));
  const note = await db.notification.findFirstOrThrow({ where: { userId: org.managerA.user.id, kind: "DAILY_SUMMARY" } });
  expect(note.body).toContain("missed 0");
});
