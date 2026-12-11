import { db } from "@/lib/db";
import { env } from "@/lib/env";

/** Problems a manager should hear about straight away. Reminders and praise stay on the person's own phone. */
const ALERTS = ["OVERDUE", "CASH_MISMATCH", "TRANSFER_MISMATCH", "NO_ASSIGNEE", "NOT_ACCEPTED", "TICKET_ESCALATED"];
const FRESH_MS = 24 * 60 * 60 * 1000;

export type TelegramSend = (text: string) => Promise<void>;

/** Null unless both the bot token and the chat are set. */
function configured(): TelegramSend | null {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat } = env;
  if (!token || !chat) return null;
  return async (text) => {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text }),
      signal: AbortSignal.timeout(10_000),
    });
    // The address holds the token, so only the status goes into the error.
    if (!res.ok) throw new Error(`Telegram refused the message (${res.status})`);
  };
}

/** Posts new alerts to the managers' Telegram group. */
export async function sendTelegramAlerts(now: Date, send: TelegramSend | null = configured()): Promise<void> {
  if (!send) return;
  const waiting = await db.notification.findMany({
    where: { telegramAt: null, kind: { in: ALERTS }, createdAt: { gt: new Date(now.getTime() - FRESH_MS) } },
    select: { id: true, kind: true, title: true, body: true, runId: true },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  // Each manager has their own copy of an alert; the group needs it once.
  const alerts = new Map<string, { text: string; ids: string[] }>();
  for (const n of waiting) {
    const key = `${n.kind}|${n.runId}|${n.body}`;
    const alert = alerts.get(key) ?? { text: `${n.title}\n${n.body}`, ids: [] };
    alert.ids.push(n.id);
    alerts.set(key, alert);
  }
  for (const { text, ids } of alerts.values()) {
    // Claim before sending, so two schedulers cannot both send it.
    const { count } = await db.notification.updateMany({ where: { id: { in: ids }, telegramAt: null }, data: { telegramAt: now } });
    if (!count) continue;
    try {
      await send(text);
    } catch {
      // Telegram is down or refusing: put it back and try on the next run.
      await db.notification.updateMany({ where: { id: { in: ids } }, data: { telegramAt: null } });
      return;
    }
  }
}
