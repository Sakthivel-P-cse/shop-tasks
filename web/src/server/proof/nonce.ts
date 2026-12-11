import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { hashToken } from "@/server/auth/tokens";

const TTL_MS = 2 * 60 * 1000;

/** A one-time code tied to one person and one purpose (a run id, or "CHECKIN"). */
export async function issueNonce(userId: string, purpose: string, now: Date): Promise<string> {
  const nonce = randomBytes(24).toString("base64url");
  await db.proofNonce.create({
    data: { hash: hashToken(nonce), userId, purpose, expiresAt: new Date(now.getTime() + TTL_MS) },
  });
  return nonce;
}

export async function consumeNonce(nonce: string, userId: string, purpose: string, now: Date): Promise<boolean> {
  const { count } = await db.proofNonce.updateMany({
    where: { hash: hashToken(nonce), userId, purpose, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  return count === 1;
}
