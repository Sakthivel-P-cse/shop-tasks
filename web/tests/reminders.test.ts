import { istDateTime } from "@shop/shared";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { login, logout } from "@/server/auth/sessions";
import { sendDailySummary } from "@/server/jobs/daily-summary";
import { markOverdue } from "@/server/jobs/overdue";
import { sendReminders } from "@/server/jobs/reminders";
import { checkPushReceipts, deliverNotifications } from "@/server/notify/deliver";
import type { PushMessage, PushSender } from "@/server/notify/push";
import { nudge } from "@/server/tasks/nudge";
import { submitRun } from "@/server/tasks/runs.service";
import { createTask } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";
import { updateUser } from "@/server/users/service";
import { actor, makeOrg, makeUser, resetDb } from "./helpers";

const at = (hhmm: string, date = "2026-01-02") => istDateTime(date, hhmm);
let org: Awaited<ReturnType<typeof makeOrg>>;
let runId: string;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
  const type = await createTaskType(actor(org.admin.user), { name: "Close", steps: [{ name: "Do", proofs: ["CHECK"] }] });
  await createTask(actor(org.managerA.user), {
    taskTypeId: type.id, title: "Close shop", details: "", siteId: org.siteA.id, assigneeId: org.staffA.user.id,
    deadlineTime: "23:00", repeat: "ONCE", startToday: true,
  }, at("09:00"));
  runId = (await db.taskRun.findFirstOrThrow()).id;
});
afterAll(() => db.$disconnect());

const notes = (userId: string, kind?: string) => db.notification.count({ where: { userId, kind } });
const checkInStaff = () =>
  db.shift.create({ data: { userId: org.staffA.user.id, siteId: org.siteA.id, date: "2026-01-02", checkInAt: at("09:00") } });
const giveToken = (userId: string, token = "ExponentPushToken[abc]") =>
  db.device.upsert({ where: { userId }, create: { userId, deviceId: `d-${userId}`, pushToken: token }, update: { pushToken: token } });
const fakeSender = (over: Partial<PushSender> = {}): PushSender => ({
  send: vi.fn(async (m: PushMessage[]) => m.map((_, i) => ({ ok: true, ticketId: `t${i}` }))),
  receipts: vi.fn(async () => ({})),
  ...over,
});

it("reminds at 9 PM, once, then urgently", async () => {
  await checkInStaff();
  await sendReminders(at("20:59"));
  expect(await notes(org.staffA.user.id)).toBe(0);
  await sendReminders(at("21:00"));
  await sendReminders(at("21:01"));
  expect(await notes(org.staffA.user.id, "REMINDER")).toBe(1);
  await sendReminders(at("21:15"));
  expect(await notes(org.staffA.user.id, "REMINDER_URGENT")).toBe(1);
});

it("an outage gives one reminder, not a pile", async () => {
  await checkInStaff();
  await sendReminders(at("22:05"));
  expect(await notes(org.staffA.user.id)).toBe(1);
});

it("someone not checked in is not alarmed; the manager is told once", async () => {
  await sendReminders(at("21:00"));
  await sendReminders(at("21:30"));
  expect(await notes(org.staffA.user.id)).toBe(0);
  expect(await notes(org.managerA.user.id, "NOT_AT_WORK")).toBe(1);
});

it("a finished task is not reminded", async () => {
  await checkInStaff();
  await submitRun(actor(org.staffA.user), runId, at("20:00"));
  await sendReminders(at("21:00"));
  expect(await notes(org.staffA.user.id)).toBe(0);
});

it("at the deadline the run turns overdue and the manager is told once", async () => {
  await markOverdue(at("23:00"));
  await markOverdue(at("23:01"));
  expect((await db.taskRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe("OVERDUE");
  expect(await notes(org.managerA.user.id, "OVERDUE")).toBe(1);
});

it("a manager's overdue task goes to the admin", async () => {
  await db.taskRun.update({ where: { id: runId }, data: { assigneeId: org.managerA.user.id } });
  await markOverdue(at("23:00"));
  expect(await notes(org.admin.user.id, "OVERDUE")).toBe(1);
  expect(await notes(org.managerA.user.id, "OVERDUE")).toBe(0);
});

it("sends a push once even when two schedulers run together", async () => {
  await checkInStaff();
  await giveToken(org.staffA.user.id);
  await sendReminders(at("21:00"));
  const sender = fakeSender();
  await Promise.all([deliverNotifications(at("21:00"), sender), deliverNotifications(at("21:00"), sender)]);
  const sent = vi.mocked(sender.send).mock.calls.flatMap(([m]) => m);
  expect(sent).toHaveLength(1);
});

it("drops a reminder if the task was finished before it was sent", async () => {
  await checkInStaff();
  await giveToken(org.staffA.user.id);
  await sendReminders(at("21:00"));
  await submitRun(actor(org.staffA.user), runId, at("21:00"));
  const sender = fakeSender();
  await deliverNotifications(at("21:01"), sender);
  expect(sender.send).not.toHaveBeenCalled();
});

it("tries again after the push service was unreachable", async () => {
  await checkInStaff();
  await giveToken(org.staffA.user.id);
  await sendReminders(at("21:00"));
  await expect(deliverNotifications(at("21:00"), fakeSender({ send: async () => { throw new Error("down"); } }))).rejects.toThrow();
  const sender = fakeSender();
  await deliverNotifications(at("21:01"), sender);
  expect(sender.send).toHaveBeenCalledTimes(1);
});

it("forgets the token of a phone that no longer has the app", async () => {
  await checkInStaff();
  await giveToken(org.staffA.user.id);
  await sendReminders(at("21:00"));
  await deliverNotifications(at("21:00"), fakeSender());
  await checkPushReceipts(at("21:20"), fakeSender({ receipts: async () => ({ t0: "DeviceNotRegistered" }) }));
  expect((await db.device.findUniqueOrThrow({ where: { userId: org.staffA.user.id } })).pushToken).toBeNull();
});

it("logging out or being deactivated stops pushes to that phone", async () => {
  const token = async () => (await db.device.findUniqueOrThrow({ where: { userId: org.staffA.user.id } })).pushToken;
  const s = await login({ phone: org.staffA.user.phone, password: org.staffA.password, client: "MOBILE", deviceId: "p1" }, new Date());
  await giveToken(org.staffA.user.id);
  await logout(s.sessionId);
  expect(await token()).toBeNull();
  await giveToken(org.staffA.user.id);
  await updateUser(actor(org.admin.user), org.staffA.user.id, { active: false });
  expect(await token()).toBeNull();
});

it("a new phone alerts the manager", async () => {
  const phone = (deviceId: string) =>
    login({ phone: org.staffA.user.phone, password: org.staffA.password, client: "MOBILE", deviceId }, new Date());
  await phone("one");
  await phone("two");
  expect(await notes(org.managerA.user.id, "NEW_PHONE")).toBe(1);
});

it("nudge works once every 5 minutes, for the right site and only open tasks", async () => {
  const manager = actor(org.managerA.user);
  await nudge(manager, runId, at("12:00"));
  await expect(nudge(manager, runId, at("12:04"))).rejects.toMatchObject({ code: "RATE_LIMITED" });
  await nudge(manager, runId, at("12:06"));
  const other = await makeUser({ role: "MANAGER", siteId: org.siteB.id });
  await expect(nudge(actor(other.user), runId, at("13:00"))).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(nudge(actor(org.staffA.user), runId, at("13:00"))).rejects.toMatchObject({ code: "FORBIDDEN" });
  await submitRun(actor(org.staffA.user), runId, at("13:00"));
  await expect(nudge(manager, runId, at("14:00"))).rejects.toMatchObject({ code: "CONFLICT" });
});

it("sends the day's summary once, after the set time", async () => {
  await submitRun(actor(org.staffA.user), runId, at("20:00"));
  await sendDailySummary(at("23:00"));
  expect(await notes(org.managerA.user.id, "DAILY_SUMMARY")).toBe(0);
  await sendDailySummary(at("23:30"));
  await sendDailySummary(at("23:45"));
  expect(await notes(org.managerA.user.id, "DAILY_SUMMARY")).toBe(1);
  expect(await notes(org.admin.user.id, "DAILY_SUMMARY")).toBe(1);
  const note = await db.notification.findFirstOrThrow({ where: { userId: org.managerA.user.id, kind: "DAILY_SUMMARY" } });
  expect(note.body).toContain("Done 1, late 0, missed 0, waiting for review 1");
});
