import type { Me } from "@shop/shared";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "./guard";
import { hashPassword, verifyPassword } from "./password";
import { recordFailure, revokeAllSessions } from "./sessions";

export async function getMe(actor: AuthUser): Promise<Me> {
  const u = await db.user.findUniqueOrThrow({ where: { id: actor.id } });
  return {
    id: u.id,
    name: u.name,
    phone: u.phone,
    role: u.role,
    siteId: u.siteId,
    mustChangePassword: u.mustChangePassword,
    totpRequired: u.role === "ADMIN" && !u.totpEnabledAt,
    consentRequired: !u.consentAt,
  };
}

export async function changePassword(actor: AuthUser, current: string, next: string, now: Date): Promise<void> {
  const u = await db.user.findUniqueOrThrow({ where: { id: actor.id } });
  if (u.lockedUntil && u.lockedUntil > now) {
    throw new AppError("ACCOUNT_LOCKED", "Too many wrong attempts. Try again in 15 minutes");
  }
  if (!(await verifyPassword(u.passwordHash, current))) {
    await recordFailure(u.id, now);
    throw new AppError("INVALID_CREDENTIALS", "Current password is wrong");
  }
  await db.user.update({
    where: { id: u.id },
    data: { passwordHash: await hashPassword(next), mustChangePassword: false },
  });
  await revokeAllSessions(u.id, actor.sessionId);
  await audit({ actorId: u.id, action: "PASSWORD_CHANGED", target: u.id });
}

export async function giveConsent(actor: AuthUser, now: Date): Promise<void> {
  await db.user.update({ where: { id: actor.id }, data: { consentAt: now } });
  await audit({ actorId: actor.id, action: "LOCATION_CONSENT", target: actor.id });
}
