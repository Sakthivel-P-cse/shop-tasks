import { randomBytes } from "node:crypto";
import { webhookCreateSchema, type WebhookCreate, type WebhookEvent } from "@shop/shared";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { encrypt } from "@/server/auth/totp";
import { requireAdmin } from "@/server/auth/require";
import { parseWebhookUrl } from "./outbound";

/** Returns the signing secret once. It is stored encrypted. */
export async function createWebhook(actor: AuthUser, input: WebhookCreate): Promise<{ id: string; secret: string }> {
  requireAdmin(actor);
  const { url, events } = webhookCreateSchema.parse(input);
  parseWebhookUrl(url);
  const secret = randomBytes(32).toString("hex");
  return db.$transaction(async (tx) => {
    const hook = await tx.webhook.create({ data: { url, events, secretEnc: encrypt(secret) } });
    await audit({ actorId: actor.id, action: "WEBHOOK_CREATED", target: hook.id }, tx);
    return { id: hook.id, secret };
  });
}

export async function listWebhooks(actor: AuthUser) {
  requireAdmin(actor);
  return db.webhook.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, url: true, events: true, active: true, createdAt: true },
  });
}

export async function deactivateWebhook(actor: AuthUser, id: string): Promise<void> {
  requireAdmin(actor);
  await db.$transaction(async (tx) => {
    const { count } = await tx.webhook.updateMany({ where: { id }, data: { active: false } });
    if (count === 0) throw new AppError("NOT_FOUND", "Webhook not found");
    await audit({ actorId: actor.id, action: "WEBHOOK_DEACTIVATED", target: id }, tx);
  });
}

/**
 * Queues one delivery per active webhook that subscribes to the event.
 * The eventId must be deterministic: a repeat call for the same event queues nothing new.
 */
export async function publish(
  event: WebhookEvent,
  eventId: string,
  data: Record<string, string>,
  tx: Prisma.TransactionClient = db,
): Promise<void> {
  const now = new Date();
  const hooks = await tx.webhook.findMany({ where: { active: true, events: { has: event } }, select: { id: true } });
  if (hooks.length === 0) return;
  const body = JSON.stringify({ eventId, event, at: now.toISOString(), data });
  await tx.webhookDelivery.createMany({
    data: hooks.map((h) => ({ webhookId: h.id, eventId, body, attempts: 0, nextAt: now })),
    skipDuplicates: true,
  });
}
