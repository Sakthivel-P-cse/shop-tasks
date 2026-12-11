import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { apiKeyCreateSchema, type ApiKeyScope, type PublicApiKey } from "@shop/shared";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { requireAdmin } from "@/server/auth/require";

const MAX_PER_MINUTE = 60;
const WINDOW_MS = 60_000;
// ponytail: per-process counter, use a shared store when running more than one server
const hits = new Map<string, number[]>();

const KEY_FORMAT = /^Bearer (shk_([0-9a-f]{12})_[0-9a-f]{64})$/;
const unauthenticated = () => new AppError("UNAUTHENTICATED", "Missing or unknown API key");

const hashKey = (key: string): string => createHash("sha256").update(key).digest("hex");

/** Returns the key once. Only its hash is stored, found again by its public prefix. */
export async function createApiKey(actor: AuthUser, name: string, scopes: ApiKeyScope[]): Promise<{ key: string }> {
  requireAdmin(actor);
  const input = apiKeyCreateSchema.parse({ name, scopes });
  const prefix = randomBytes(6).toString("hex");
  const key = `shk_${prefix}_${randomBytes(32).toString("hex")}`;
  await db.$transaction(async (tx) => {
    const created = await tx.apiKey.create({
      data: { name: input.name, prefix, hash: hashKey(key), scopes: input.scopes },
    });
    await audit({ actorId: actor.id, action: "API_KEY_CREATED", target: created.id }, tx);
  });
  return { key };
}

export async function listApiKeys(actor: AuthUser): Promise<PublicApiKey[]> {
  requireAdmin(actor);
  const rows = await db.apiKey.findMany({ orderBy: { createdAt: "desc" } });
  return rows.map((k) => ({
    id: k.id,
    name: k.name,
    prefix: k.prefix,
    scopes: k.scopes as ApiKeyScope[],
    createdAt: k.createdAt.toISOString(),
    revokedAt: k.revokedAt?.toISOString() ?? null,
    lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
  }));
}

export async function revokeApiKey(actor: AuthUser, id: string, now: Date): Promise<void> {
  requireAdmin(actor);
  const key = await db.apiKey.findUnique({ where: { id } });
  if (!key) throw new AppError("NOT_FOUND", "Key not found");
  if (key.revokedAt) return;
  await db.$transaction(async (tx) => {
    await tx.apiKey.update({ where: { id }, data: { revokedAt: now } });
    await audit({ actorId: actor.id, action: "API_KEY_REVOKED", target: id }, tx);
  });
}

function limitKey(id: string, now: number): void {
  const recent = (hits.get(id) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_MINUTE) throw new AppError("RATE_LIMITED", "Too many requests. Wait a minute");
  recent.push(now);
  hits.set(id, recent);
}

/** Checks the Bearer key, its scope and its rate. Returns the key's name for audit trails. */
export async function requireApiKey(req: Request, scope: ApiKeyScope): Promise<{ id: string; name: string }> {
  const match = req.headers.get("authorization")?.match(KEY_FORMAT);
  if (!match) throw unauthenticated();
  const [, key, prefix] = match;
  const row = await db.apiKey.findUnique({ where: { prefix } });
  if (!row || row.revokedAt) throw unauthenticated();
  const stored = Buffer.from(row.hash, "hex");
  const given = Buffer.from(hashKey(key), "hex");
  if (stored.length !== given.length || !timingSafeEqual(stored, given)) throw unauthenticated();
  if (!row.scopes.includes(scope)) throw new AppError("FORBIDDEN", "This key is not allowed to do that");
  limitKey(row.id, Date.now());
  await db.apiKey.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } });
  return { id: row.id, name: row.name };
}
