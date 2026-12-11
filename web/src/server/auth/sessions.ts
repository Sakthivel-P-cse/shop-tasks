import { randomUUID } from "node:crypto";
import { istDate } from "@shop/shared";
import type { Client, User } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import { notifySupervisors } from "@/server/notify/service";
import { hashPassword, verifyPassword } from "./password";
import { sessionsRepo } from "./sessions.repo";
import { hashToken, newRefreshToken, signAccess } from "./tokens";
import { checkTotp } from "./totp";

const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const REUSE_GRACE_MS = 10_000;
// A refresh answer can be lost on a bad network. Within a day, the token it replaced is accepted once more.
const LOST_REPLY_MS = 24 * 60 * 60 * 1000;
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
const locked = () => new AppError("ACCOUNT_LOCKED", "Too many wrong attempts. Try again in 15 minutes");
const signedOut = () => new AppError("UNAUTHENTICATED", "Please log in again");

/**
 * Counts an attempt *before* the secret is checked, so a burst of parallel guesses
 * cannot all slip past the lock. A successful login resets the count.
 * Returns true if this was the last allowed attempt and the account is now locked.
 */
export async function claimAttempt(userId: string, now: Date): Promise<boolean> {
  const [claimed] = await db.user.updateManyAndReturn({
    where: { id: userId, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] },
    data: { failedLogins: { increment: 1 }, lockedUntil: null },
    select: { failedLogins: true },
  });
  if (!claimed || claimed.failedLogins > MAX_FAILURES) throw locked();
  if (claimed.failedLogins < MAX_FAILURES) return false;
  await db.user.update({
    where: { id: userId },
    data: { failedLogins: 0, lockedUntil: new Date(now.getTime() + LOCK_MS) },
  });
  return true;
}

export const resetAttempts = async (userId: string): Promise<void> => {
  await db.user.update({ where: { id: userId }, data: { failedLogins: 0, lockedUntil: null } });
};

/** Gives an attempt back: the password was right and we are only asking for the code. */
async function releaseAttempt(userId: string, causedLock: boolean): Promise<void> {
  if (causedLock) {
    await db.user.update({ where: { id: userId }, data: { failedLogins: MAX_FAILURES - 1, lockedUntil: null } });
    return;
  }
  await db.user.updateMany({ where: { id: userId, failedLogins: { gt: 0 } }, data: { failedLogins: { decrement: 1 } } });
}

async function checkPassword(input: LoginInput, now: Date): Promise<{ user: User; causedLock: boolean }> {
  const user = await db.user.findUnique({ where: { phone: input.phone } });
  if (!user) {
    dummyHash ??= hashPassword("not-a-real-password");
    await verifyPassword(await dummyHash, input.password);
    throw badCredentials();
  }
  const causedLock = await claimAttempt(user.id, now);
  if (!(await verifyPassword(user.passwordHash, input.password))) throw badCredentials();
  if (!user.active) throw badCredentials();
  return { user, causedLock };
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
  if (!changed) return;
  await audit({ actorId: userId, action: "DEVICE_REPLACED", target: userId, deviceId });
  await alertNewPhone(userId, deviceId);
}

async function alertNewPhone(userId: string, deviceId: string): Promise<void> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true, role: true, siteId: true } });
  if (!user.siteId) return;
  const now = new Date();
  await notifySupervisors({ siteId: user.siteId, personRole: user.role, date: istDate(now) }, {
    kind: "NEW_PHONE",
    title: "New phone",
    body: `${user.name} logged in on a different phone.`,
    dedupeKey: `new-phone:${userId}:${deviceId}:${istDate(now)}`,
  });
}

export async function login(input: LoginInput, now: Date): Promise<Tokens> {
  if (input.client === "MOBILE" && !input.deviceId) {
    throw new AppError("VALIDATION", "deviceId is required on mobile");
  }
  const { user, causedLock } = await checkPassword(input, now);
  if (user.totpEnabledAt) {
    if (!input.totp) {
      await releaseAttempt(user.id, causedLock);
      throw new AppError("TOTP_REQUIRED", "Enter the code from your authenticator app");
    }
    if (!(await checkTotp(user, input.totp, now))) throw new AppError("INVALID_TOTP", "That code is not right");
  }
  await resetAttempts(user.id);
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

export async function refresh(token: string, now: Date, deviceId?: string): Promise<Tokens> {
  const sessionId = token.split(".")[0];
  const session = await sessionsRepo.findWithUser(sessionId);
  if (!session || session.revokedAt || session.expiresAt <= now || !session.user.active) throw signedOut();

  // A phone's token is useless from any other device.
  if (session.client === "MOBILE" && session.deviceId !== deviceId) {
    await sessionsRepo.revoke(sessionId);
    await audit({ actorId: session.userId, action: "REFRESH_DEVICE_MISMATCH", target: sessionId });
    throw signedOut();
  }

  const accessToken = await signAccess({ userId: session.userId, sessionId }, now);
  const hash = hashToken(token);

  const rotateFrom = async (current: string, rescued = false): Promise<Tokens> => {
    const next = newRefreshToken(sessionId);
    const won = await sessionsRepo.rotate(sessionId, current, hashToken(next), now, new Date(now.getTime() + REFRESH_TTL_MS), rescued);
    return { accessToken, refreshToken: won ? next : null, sessionId };
  };

  if (hash === session.refreshHash) return rotateFrom(hash);

  const justReplaced =
    hash === session.prevRefreshHash &&
    session.rotatedAt !== null &&
    now.getTime() - session.rotatedAt.getTime() <= REUSE_GRACE_MS;
  if (justReplaced) return { accessToken, refreshToken: null, sessionId };

  // The newest token was never used, so the answer that carried it was probably lost: hand out another.
  // Only once between normal refreshes, or a stolen token could take turns with the real one for ever.
  const lostReply =
    !session.rescued &&
    hash === session.prevRefreshHash &&
    session.rotatedAt !== null &&
    now.getTime() - session.rotatedAt.getTime() <= LOST_REPLY_MS;
  if (lostReply) return rotateFrom(session.refreshHash, true);

  // An old token came back: assume it was stolen and end everything.
  await sessionsRepo.revokeForUser(session.userId);
  await audit({ actorId: session.userId, action: "REFRESH_REUSE", target: sessionId });
  throw signedOut();
}

/** A shared phone must stop getting the previous person's reminders. */
const forgetPushToken = async (userId: string): Promise<void> => {
  await db.device.updateMany({ where: { userId }, data: { pushToken: null } });
};

export async function logout(sessionId: string): Promise<void> {
  const session = await sessionsRepo.findWithUser(sessionId);
  await sessionsRepo.revoke(sessionId);
  if (session?.client === "MOBILE") await forgetPushToken(session.userId);
}

export async function revokeAllSessions(userId: string, exceptSessionId?: string): Promise<void> {
  await sessionsRepo.revokeForUser(userId, { exceptId: exceptSessionId });
  // Keep the push address only if the phone is the session that survives.
  const phoneStillSignedIn = await db.session.count({ where: { userId, client: "MOBILE", revokedAt: null } });
  if (!phoneStillSignedIn) await forgetPushToken(userId);
}
