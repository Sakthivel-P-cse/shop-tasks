import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { generateSecret, generateURI, verify } from "otplib";
import type { User } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";

const key = Buffer.from(env.TOTP_ENC_KEY, "hex");

export function encrypt(text: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}

export function decrypt(stored: string): string {
  const [iv, tag, data] = stored.split(".").map((p) => Buffer.from(p, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

export async function startTotpSetup(userId: string): Promise<{ secret: string; uri: string }> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.totpEnabledAt) throw new AppError("CONFLICT", "Two-step login is already set up");
  const secret = generateSecret();
  await db.user.update({ where: { id: userId }, data: { totpSecretEnc: encrypt(secret) } });
  return { secret, uri: generateURI({ issuer: "Shop Tasks", label: user.phone, secret }) };
}

/** Each code works once: the time step it matched is remembered. */
export async function checkTotp(user: User, code: string, now: Date): Promise<boolean> {
  if (!user.totpSecretEnc || !/^\d{6}$/.test(code)) return false;
  const result = await verify({
    secret: decrypt(user.totpSecretEnc),
    token: code,
    epoch: Math.floor(now.getTime() / 1000),
    epochTolerance: 30,
  });
  if (!result.valid || !("timeStep" in result)) return false;
  const { timeStep } = result;
  const claimed = await db.user.updateMany({
    where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: timeStep } }] },
    data: { totpLastStep: timeStep },
  });
  return claimed.count === 1;
}

export async function confirmTotp(userId: string, code: string, now: Date): Promise<void> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.totpEnabledAt) throw new AppError("CONFLICT", "Two-step login is already set up");
  if (!(await checkTotp(user, code, now))) throw new AppError("INVALID_TOTP", "That code is not right");
  await db.user.update({ where: { id: userId }, data: { totpEnabledAt: now } });
  await audit({ actorId: userId, action: "TOTP_ENABLED", target: userId });
}
