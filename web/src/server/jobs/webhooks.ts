import { db } from "@/lib/db";
import { decrypt } from "@/server/auth/totp";
import { postSigned, type Sender, signBody } from "@/server/integrations/outbound";

/** Waits before retries 1 to 5: 1 min, 5 min, 30 min, 2 h, 12 h. After the last one we stop. */
export const RETRY_MINUTES = [1, 5, 30, 120, 720];
const LEASE_MINUTES = 5;
const BATCH = 20;

export async function deliverWebhooks(now: Date, send: Sender = postSigned): Promise<void> {
  const due = await db.webhookDelivery.findMany({
    where: { doneAt: null, nextAt: { lte: now }, webhook: { active: true } },
    include: { webhook: { select: { url: true, secretEnc: true } } },
    orderBy: { nextAt: "asc" },
    take: BATCH,
  });
  // One slow receiver must not hold up the others.
  await Promise.allSettled(due.map((d) => deliverOne(d, now, send)));
}

interface Due {
  id: string;
  attempts: number;
  body: string;
  webhook: { url: string; secretEnc: string };
}

async function deliverOne(d: Due, now: Date, send: Sender): Promise<void> {
  // Claim first, so two runs of the job cannot send the same delivery. The lease is also the retry time if we crash.
  const { count } = await db.webhookDelivery.updateMany({
    where: { id: d.id, attempts: d.attempts, doneAt: null },
    data: { attempts: d.attempts + 1, nextAt: new Date(now.getTime() + LEASE_MINUTES * 60_000) },
  });
  if (count === 0) return;

  let ok = false;
  try {
    const status = await send(d.webhook.url, d.body, signBody(decrypt(d.webhook.secretEnc), d.body));
    ok = status >= 200 && status < 300;
  } catch {
    // Refused address, timeout or no connection: a failed try like any other.
    ok = false;
  }
  if (ok) {
    await db.webhookDelivery.update({ where: { id: d.id }, data: { doneAt: now, nextAt: null } });
    return;
  }
  const wait = RETRY_MINUTES[d.attempts]; // d.attempts is the number of tries before this one
  await db.webhookDelivery.update({
    where: { id: d.id },
    data: { nextAt: wait === undefined ? null : new Date(now.getTime() + wait * 60_000) },
  });
}
