import { randomUUID } from "node:crypto";
import type { Client, User } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import { hashPassword, verifyPassword } from "./password";
import { sessionsRepo } from "./sessions.repo";
import { hashToken, newRefreshToken, signAccess } from "./tokens";
import { checkTotp } from "./totp";

const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const REUSE_GRACE_MS = 10_000;
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;

export interface Tokens {
  accessToken: string;
  /** null means: keep the refresh token you already have. */
  refreshToken: string | null;
  sessionId: string;
}

export interface LoginInput {
  phone: string;
  password: string;
  client: Client;
  deviceId?: string;
  totp?: string;
}

// Verified for unknown phones so the response takes as long as for real ones.
let dummyHash: Promise<string> | undefined;

const badCredentials = () => new AppError("INVALID_CREDENTIALS", "Wrong phone number or password");
const signedOut = () => new AppError("UNAUTHENTICATED", "Please log in again");

export async function recordFailure(userId: string, now: Date): Promise<void> {
  const { failedLogins } = await db.user.update({
    where: { id: userId },
    data: { failedLogins: { increment: 1 } },
    select: { failedLogins: true },
  });
  if (failedLogins >= MAX_FAILURES) {
    await db.user.update({
      where: { id: userId },
      data: { failedLogins: 0, lockedUntil: new Date(now.getTime() + LOCK_MS) },
    });
  }
}

async function checkPassword(input: LoginInput, now: Date): Promise<User> {
  const user = await db.user.findUnique({ where: { phone: input.phone } });
  if (!user) {
    dummyHash ??= hashPassword("not-a-real-password");
    await verifyPassword(await dummyHash, input.password);
    throw badCredentials();
  }
  if (user.lockedUntil && user.lockedUntil > now) {
    throw new AppError("ACCOUNT_LOCKED", "Too many wrong attempts. Try again in 15 minutes");
  }
  if (!(await verifyPassword(user.passwordHash, input.password))) {
    await recordFailure(user.id, now);
    throw badCredentials();
  }
  if (!user.active) throw badCredentials();
  return user;
}

/** One active phone per user: any earlier mobile session ends. */
async function bindDevice(userId: string, deviceId: string): Promise<void> {
  const current = await db.device.findUnique({ where: { userId } });
  await sessionsRepo.revokeForUser(userId, { client: "MOBILE" });
  const changed = current !== null && current.deviceId !== deviceId;
  await db.device.upsert({
    where: { userId },
    create: { userId, deviceId },
    update: changed ? { deviceId, pushToken: null } : {},
  });
  if (changed) await audit({ actorId: userId, action: "DEVICE_REPLACED", target: userId, deviceId });
}

export async function login(input: LoginInput, now: Date): Promise<Tokens> {
  if (input.client === "MOBILE" && !input.deviceId) {
    throw new AppError("VALIDATION", "deviceId is required on mobile");
  }
  const user = await checkPassword(input, now);
  if (user.totpEnabledAt) {
    if (!input.totp) throw new AppError("TOTP_REQUIRED", "Enter the code from your authenticator app");
    if (!(await checkTotp(user, input.totp, now))) {
      await recordFailure(user.id, now);
      throw new AppError("INVALID_TOTP", "That code is not right");
    }
  }
  await db.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
  const deviceId = input.client === "MOBILE" ? input.deviceId : undefined;
  if (deviceId) await bindDevice(user.id, deviceId);

  const sessionId = randomUUID();
  const refreshToken = newRefreshToken(sessionId);
  await sessionsRepo.create({
    id: sessionId,
    userId: user.id,
    client: input.client,
    deviceId,
    refreshHash: hashToken(refreshToken),
    expiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
  });
  await audit({ actorId: user.id, action: "LOGIN", deviceId });
  return { accessToken: await signAccess({ userId: user.id, sessionId }, now), refreshToken, sessionId };
}

export async function refresh(token: string, now: Date): Promise<Tokens> {
  const sessionId = token.split(".")[0];
  const session = await sessionsRepo.findWithUser(sessionId);
  if (!session || session.revokedAt || session.expiresAt <= now || !session.user.active) throw signedOut();

  const accessToken = await signAccess({ userId: session.userId, sessionId }, now);
  const hash = hashToken(token);

  if (hash === session.refreshHash) {
    const next = newRefreshToken(sessionId);
    const won = await sessionsRepo.rotate(
      sessionId, hash, hashToken(next), now, new Date(now.getTime() + REFRESH_TTL_MS),
    );
    return { accessToken, refreshToken: won ? next : null, sessionId };
  }

  const justReplaced =
    hash === session.prevRefreshHash &&
    session.rotatedAt !== null &&
    now.getTime() - session.rotatedAt.getTime() <= REUSE_GRACE_MS;
  if (justReplaced) return { accessToken, refreshToken: null, sessionId };

  // An old token came back: assume it was stolen and end everything.
  await sessionsRepo.revokeForUser(session.userId);
  await audit({ actorId: session.userId, action: "REFRESH_REUSE", target: sessionId });
  throw signedOut();
}

export const logout = (sessionId: string): Promise<void> => sessionsRepo.revoke(sessionId);

export const revokeAllSessions = (userId: string, exceptSessionId?: string): Promise<void> =>
  sessionsRepo.revokeForUser(userId, { exceptId: exceptSessionId });
