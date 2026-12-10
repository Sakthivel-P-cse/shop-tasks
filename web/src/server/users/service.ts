import type { PublicUser, Role, UserCreate, UserUpdate } from "@shop/shared";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { isPrismaError } from "@/lib/prisma-errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { generateTempPassword, hashPassword } from "@/server/auth/password";
import { requireAdmin } from "@/server/auth/require";
import { revokeAllSessions } from "@/server/auth/sessions";
import { publicFields, usersRepo } from "./repo";

const notFound = () => new AppError("NOT_FOUND", "User not found");
const phoneTaken = () => new AppError("CONFLICT", "This phone number is already in use");

/** Admins belong to no site; everyone else must belong to one. */
export async function siteFor(role: Role, siteId: string | null | undefined): Promise<string | null> {
  if (role === "ADMIN") return null;
  if (!siteId) throw new AppError("VALIDATION", "Choose a site for this person");
  if (!(await db.site.findUnique({ where: { id: siteId } }))) throw new AppError("VALIDATION", "That site does not exist");
  return siteId;
}

export async function listUsers(actor: AuthUser): Promise<PublicUser[]> {
  if (actor.role === "ADMIN") return usersRepo.list();
  if (actor.role === "MANAGER" && actor.siteId) return usersRepo.list(actor.siteId);
  throw new AppError("FORBIDDEN", "You are not allowed to do this");
}

export async function getUser(actor: AuthUser, id: string): Promise<PublicUser> {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "You are not allowed to do this");
  const user = await usersRepo.find(id);
  if (!user || (actor.role === "MANAGER" && user.siteId !== actor.siteId)) throw notFound();
  return user;
}

export async function createUser(
  actor: AuthUser,
  input: UserCreate,
): Promise<{ user: PublicUser; tempPassword: string }> {
  requireAdmin(actor);
  const siteId = await siteFor(input.role, input.siteId);
  const tempPassword = generateTempPassword();
  try {
    const user = await db.user.create({
      data: { ...input, siteId, passwordHash: await hashPassword(tempPassword) },
      select: publicFields,
    });
    await audit({ actorId: actor.id, action: "USER_CREATED", target: user.id });
    return { user, tempPassword };
  } catch (e) {
    if (isPrismaError(e, "P2002")) throw phoneTaken();
    throw e;
  }
}

export async function updateUser(actor: AuthUser, id: string, input: UserUpdate): Promise<PublicUser> {
  requireAdmin(actor);
  const before = await usersRepo.find(id);
  if (!before) throw notFound();
  const role = input.role ?? before.role;
  const siteId = await siteFor(role, input.siteId === undefined ? before.siteId : input.siteId);
  const active = input.active ?? before.active;

  let user: PublicUser;
  try {
    user = await db.$transaction(async (tx) => {
      // Locking the admin rows makes two admins removing each other take turns.
      if (before.role === "ADMIN") {
        await tx.$queryRaw`SELECT id FROM "User" WHERE role = 'ADMIN' AND active ORDER BY id FOR UPDATE`;
      }
      const updated = await tx.user.update({ where: { id }, data: { ...input, siteId }, select: publicFields });
      if (before.role === "ADMIN" && (await tx.user.count({ where: { role: "ADMIN", active: true } })) === 0) {
        throw new AppError("LAST_ADMIN", "There must be at least one active admin");
      }
      return updated;
    });
  } catch (e) {
    if (isPrismaError(e, "P2002")) throw phoneTaken();
    throw e;
  }

  const changed = role !== before.role || siteId !== before.siteId || user.phone !== before.phone;
  if (!active || changed) await revokeAllSessions(id);
  await audit({ actorId: actor.id, action: "USER_UPDATED", target: id });
  return user;
}

export async function resetPassword(actor: AuthUser, id: string): Promise<{ tempPassword: string }> {
  requireAdmin(actor);
  if (!(await usersRepo.find(id))) throw notFound();
  const tempPassword = generateTempPassword();
  await db.user.update({
    where: { id },
    data: {
      passwordHash: await hashPassword(tempPassword),
      mustChangePassword: true,
      failedLogins: 0,
      lockedUntil: null,
      totpSecretEnc: null,
      totpEnabledAt: null,
      totpLastStep: null,
    },
  });
  await revokeAllSessions(id);
  await audit({ actorId: actor.id, action: "PASSWORD_RESET", target: id });
  return { tempPassword };
}
