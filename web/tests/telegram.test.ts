import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { escalateTickets } from "@/server/jobs/ticket-escalation";
import { sendTelegramAlerts } from "@/server/notify/telegram";
import { actor, makeOrg, makeUser, resetDb } from "./helpers";

const now = new Date("2026-01-02T05:00:00Z");
let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

const note = (userId: string, kind: string, body: string, createdAt = now) =>
  db.notification.create({ data: { userId, kind, title: "Task overdue", body, createdAt, dedupeKey: `${userId}:${kind}:${body}` } });

function outbox() {
  const sent: string[] = [];
  return { sent, send: async (text: string) => void sent.push(text) };
}

it("sends one message per problem, however many managers were told, and only once", async () => {
  const second = await makeUser({ role: "MANAGER", siteId: org.siteA.id });
  await note(actor(org.managerA.user).id, "OVERDUE", "Open shop (Ravi) was not done in time.");
  await note(second.user.id, "OVERDUE", "Open shop (Ravi) was not done in time.");
  const box = outbox();

  await sendTelegramAlerts(now, box.send);
  await sendTelegramAlerts(now, box.send);

  expect(box.sent).toEqual(["Task overdue\nOpen shop (Ravi) was not done in time."]);
});

it("keeps personal and old notifications out of the group", async () => {
  await note(org.staffA.user.id, "KUDOS", "Well done");
  await note(org.managerA.user.id, "OVERDUE", "Last week", new Date("2025-12-25T05:00:00Z"));
  const box = outbox();
  await sendTelegramAlerts(now, box.send);
  expect(box.sent).toEqual([]);
});

it("tries again later when Telegram is unreachable, without failing the scheduler", async () => {
  await note(org.managerA.user.id, "OVERDUE", "Open shop was not done in time.");
  await sendTelegramAlerts(now, async () => {
    throw new Error("offline");
  });
  const box = outbox();
  await sendTelegramAlerts(now, box.send);
  expect(box.sent).toHaveLength(1);
});

it("does nothing when no bot is set up", async () => {
  await note(org.managerA.user.id, "OVERDUE", "x");
  await sendTelegramAlerts(now, null);
  expect(await db.notification.count({ where: { telegramAt: null } })).toBe(1);
});

it("puts a rush of alerts into a few messages that Telegram will accept", async () => {
  for (let i = 0; i < 200; i++) await note(org.managerA.user.id, "OVERDUE", `Task ${i} (Ravi) was not done in time.`);
  const box = outbox();
  await sendTelegramAlerts(now, box.send);
  expect(box.sent.length).toBeLessThanOrEqual(4);
  expect(box.sent.every((m) => m.length <= 4096)).toBe(true);
  expect(box.sent.join("\n")).toContain("Task 199 ");
});

it("never posts an HR complaint to the group", async () => {
  await db.ticket.create({
    data: { raisedById: org.staffA.user.id, siteId: org.siteA.id, category: "HR", priority: "MEDIUM", description: "Private complaint", dueAt: now },
  });
  await escalateTickets(now);
  expect(await db.notification.count({ where: { body: "Private complaint" } })).toBe(1);
  const box = outbox();
  await sendTelegramAlerts(now, box.send);
  expect(box.sent).toEqual([]);
});

it("does not repeat an alert that another scheduler took after this one had read it", async () => {
  await note(org.managerA.user.id, "OVERDUE", "Task A was not done in time.");
  await note(org.managerA.user.id, "OVERDUE", "Task B was not done in time.");
  const read = db.notification.findMany.bind(db.notification);
  // The other scheduler claims A between this one's read and its claim.
  const spy = vi.spyOn(db.notification, "findMany").mockImplementationOnce((async (args: Parameters<typeof read>[0]) => {
    const rows = await read(args);
    await db.notification.updateMany({ where: { body: "Task A was not done in time." }, data: { telegramAt: now } });
    return rows;
  }) as unknown as typeof db.notification.findMany);
  const box = outbox();
  await sendTelegramAlerts(now, box.send);
  spy.mockRestore();
  expect(box.sent).toEqual(["Task overdue\nTask B was not done in time."]);
});
