import { db } from "@/lib/db";
import { OPEN_RUN_STATUSES } from "@/server/tasks/repo";
import { expoPush } from "./expo-push";
import type { PushSender } from "./push";

const FRESH_MS = 24 * 60 * 60 * 1000;
const RECEIPT_AFTER_MS = 15 * 60 * 1000;
const URGENT = new Set(["REMINDER_URGENT", "NUDGE", "OVERDUE"]);
const ABOUT_AN_OPEN_RUN = new Set(["REMINDER", "REMINDER_URGENT", "NUDGE"]);

export async function deliverNotifications(now: Date, sender: PushSender = expoPush): Promise<void> {
  const waiting = await db.notification.findMany({
    where: {
      sentAt: null,
      createdAt: { gt: new Date(now.getTime() - FRESH_MS) },
      user: { active: true, device: { pushToken: { not: null } } },
    },
    include: { run: { select: { status: true } }, user: { select: { device: { select: { pushToken: true } } } } },
    take: 500,
    orderBy: { createdAt: "asc" },
  });

  const claimed: typeof waiting = [];
  for (const n of waiting) {
    // Claim before sending, so two schedulers cannot both send it.
    const { count } = await db.notification.updateMany({ where: { id: n.id, sentAt: null }, data: { sentAt: now } });
    if (!count) continue;
    // Finished in the meantime: nothing to remind about.
    if (ABOUT_AN_OPEN_RUN.has(n.kind) && n.run && !OPEN_RUN_STATUSES.includes(n.run.status)) continue;
    claimed.push(n);
  }
  if (!claimed.length) return;

  const messages = claimed.map((n) => ({
    to: n.user.device!.pushToken!,
    title: n.title,
    body: n.body,
    urgent: URGENT.has(n.kind),
    data: n.runId ? { runId: n.runId } : undefined,
  }));
  let results;
  try {
    results = await sender.send(messages);
  } catch (e) {
    await db.notification.updateMany({ where: { id: { in: claimed.map((n) => n.id) } }, data: { sentAt: null } });
    throw e;
  }
  for (const [i, result] of results.entries()) {
    const token = messages[i].to;
    if (result.ticketId) {
      await db.notification.update({ where: { id: claimed[i].id }, data: { ticketId: result.ticketId, pushToken: token } });
    } else if (result.error === "DeviceNotRegistered") {
      await db.device.updateMany({ where: { pushToken: token }, data: { pushToken: null } });
    }
  }
}

export async function checkPushReceipts(now: Date, sender: PushSender = expoPush): Promise<void> {
  const sent = await db.notification.findMany({
    where: { ticketId: { not: null }, receiptCheckedAt: null, sentAt: { lt: new Date(now.getTime() - RECEIPT_AFTER_MS) } },
    select: { id: true, ticketId: true, pushToken: true, sentAt: true },
    take: 500,
  });
  if (!sent.length) return;
  const receipts = await sender.receipts(sent.map((n) => n.ticketId!));
  for (const n of sent) {
    const error = receipts[n.ticketId!];
    // Expo drops receipts after a day; stop asking then.
    if (error === undefined && n.sentAt!.getTime() > now.getTime() - FRESH_MS) continue;
    if (error === "DeviceNotRegistered" && n.pushToken) {
      await db.device.updateMany({ where: { pushToken: n.pushToken }, data: { pushToken: null } });
    }
    await db.notification.update({ where: { id: n.id }, data: { receiptCheckedAt: now } });
  }
}
