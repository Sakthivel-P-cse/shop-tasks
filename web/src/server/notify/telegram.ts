import { db } from "@/lib/db";
import { env } from "@/lib/env";

/** Problems a manager should hear about straight away. Reminders and praise stay on the person's own phone. */
const ALERTS = ["OVERDUE", "CASH_MISMATCH", "TRANSFER_MISMATCH", "NO_ASSIGNEE", "NOT_ACCEPTED", "TICKET_ESCALATED"];
const FRESH_MS = 24 * 60 * 60 * 1000;
/** Telegram refuses a longer message. It also limits how often a group can be posted to, so alerts are grouped. */
const MAX_LENGTH = 4096;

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
  const found = await db.notification.findMany({
    where: { telegramAt: null, kind: { in: ALERTS }, createdAt: { gt: new Date(now.getTime() - FRESH_MS) } },
    select: { id: true },
    orderBy: { createdAt: "asc" },
    take: 1000,
  });
  // Claim before building the messages, so two schedulers cannot both send an alert.
  // ponytail: a crash before sending drops the claimed alerts; claim with an expiry if that ever matters.
  const waiting = await db.notification.updateManyAndReturn({
    where: { id: { in: found.map((n) => n.id) }, telegramAt: null },
    data: { telegramAt: now },
    select: { id: true, kind: true, title: true, body: true, runId: true, createdAt: true },
  });
  waiting.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  // Each manager has their own copy of an alert; the group needs it once.
  const alerts = new Map<string, { text: string; ids: string[] }>();
  for (const n of waiting) {
    const key = `${n.kind}|${n.runId}|${n.body}`;
    const alert = alerts.get(key) ?? { text: `${n.title}\n${n.body}`, ids: [] };
    alert.ids.push(n.id);
    alerts.set(key, alert);
  }
  const messages: { text: string; ids: string[] }[] = [];
  for (const alert of alerts.values()) {
    const text = alert.text.slice(0, MAX_LENGTH);
    const last = messages.at(-1);
    if (last && last.text.length + 2 + text.length <= MAX_LENGTH) {
      last.text += `\n\n${text}`;
      last.ids.push(...alert.ids);
    } else messages.push({ text, ids: [...alert.ids] });
  }
  for (const [i, { text }] of messages.entries()) {
    try {
      await send(text);
    } catch {
      // Telegram is down or refusing: put back what was not sent and try on the next run.
      const unsent = messages.slice(i).flatMap((m) => m.ids);
      await db.notification.updateMany({ where: { id: { in: unsent } }, data: { telegramAt: null } });
      return;
    }
  }
}
