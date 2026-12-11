import { istDate, runReasonSchema, type Evidence } from "@shop/shared";
import type { Shift } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { isOnLeave } from "@/server/leave/service";
import { checkLocation } from "@/server/proof/location";
import { consumeNonce } from "@/server/proof/nonce";
import { requireGenuineApp, type SubmitDeps } from "@/server/proof/submit";
import { OPEN_RUN_STATUSES } from "@/server/tasks/repo";

type Reading = NonNullable<Evidence["location"]>;

/** Tasks due today or earlier that this person still has to finish. */
export function openRuns(userId: string, date: string) {
  return db.taskRun.findMany({
    where: { assigneeId: userId, date: { lte: date }, status: { in: OPEN_RUN_STATUSES } },
    select: { id: true, date: true, task: { select: { title: true } } },
    orderBy: { dueAt: "asc" },
  });
}

export async function isCheckedIn(userId: string, now: Date): Promise<boolean> {
  const shift = await db.shift.findUnique({ where: { userId_date: { userId, date: istDate(now) } } });
  return shift !== null && shift.checkOutAt === null;
}

export async function checkIn(
  actor: AuthUser,
  input: { nonce: string; location: Reading; integrityToken?: string },
  now: Date,
  deps: SubmitDeps = {},
): Promise<Shift> {
  if (!actor.siteId) throw new AppError("FORBIDDEN", "You are not assigned to a site");
  const date = istDate(now);
  const existing = await db.shift.findUnique({ where: { userId_date: { userId: actor.id, date } } });
  if (existing?.checkOutAt) throw new AppError("CONFLICT", "Your day has already ended");
  if (existing) return existing;
  if (await isOnLeave(actor.id, date)) throw new AppError("CONFLICT", "You are on approved leave today");

  const site = await db.site.findUniqueOrThrow({ where: { id: actor.siteId } });
  if (!(await consumeNonce(input.nonce, actor.id, "CHECKIN", now))) {
    throw new AppError("FORBIDDEN", "The one-time code is missing, used or too old. Try again");
  }
  if (deps.integrityRequired ?? env.INTEGRITY_REQUIRED) await requireGenuineApp(input, deps.verifier);
  const result = checkLocation(input.location, site);
  if (!result.ok) {
    const message = { MOCKED: "Fake location detected", INACCURATE: "Location is not precise enough. Move near a window and try again", OUT_OF_RANGE: "You are not at the shop" }[result.reason];
    throw new AppError("VALIDATION", message);
  }
  try {
    const shift = await db.shift.create({ data: { userId: actor.id, siteId: site.id, date, checkInAt: now } });
    await audit({ actorId: actor.id, action: "CHECK_IN", target: shift.id });
    return shift;
  } catch {
    // Two check-ins at once: the other one won.
    return db.shift.findUniqueOrThrow({ where: { userId_date: { userId: actor.id, date } } });
  }
}

export async function endDay(actor: AuthUser, now: Date): Promise<Shift> {
  const date = istDate(now);
  const shift = await db.shift.findUnique({ where: { userId_date: { userId: actor.id, date } } });
  if (!shift || shift.checkOutAt) throw new AppError("CONFLICT", "You are not checked in");
  const open = await openRuns(actor.id, date);
  if (open.length) {
    throw new AppError("CONFLICT", "Finish your tasks, or report a problem, before ending the day", {
      runs: open.map((r) => ({ id: r.id, title: r.task.title })),
    });
  }
  const { count } = await db.shift.updateMany({ where: { id: shift.id, checkOutAt: null }, data: { checkOutAt: now } });
  if (count === 0) throw new AppError("CONFLICT", "You are not checked in");
  await audit({ actorId: actor.id, action: "CHECK_OUT", target: shift.id });
  return db.shift.findUniqueOrThrow({ where: { id: shift.id } });
}

export async function forceCheckOut(actor: AuthUser, userId: string, reason: string, now: Date): Promise<Shift> {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "You are not allowed to do this");
  const parsed = runReasonSchema.safeParse(reason);
  if (!parsed.success) throw new AppError("VALIDATION", "Enter a reason up to 500 characters");
  const person = await db.user.findUnique({ where: { id: userId }, select: { siteId: true, role: true } });
  const allowed = person && (actor.role === "ADMIN" || (person.siteId === actor.siteId && person.role === "STAFF"));
  if (!allowed) throw new AppError("NOT_FOUND", "User not found");

  const date = istDate(now);
  const shift = await db.shift.findUnique({ where: { userId_date: { userId, date } } });
  if (!shift || shift.checkOutAt) throw new AppError("CONFLICT", "They are not checked in");
  const incomplete = (await openRuns(userId, date)).length > 0;
  const { count } = await db.shift.updateMany({
    where: { id: shift.id, checkOutAt: null },
    data: { checkOutAt: now, forcedById: actor.id, reason: parsed.data, incomplete },
  });
  if (count === 0) throw new AppError("CONFLICT", "They are not checked in");
  await audit({ actorId: actor.id, action: "FORCED_CHECK_OUT", target: shift.id });
  return db.shift.findUniqueOrThrow({ where: { id: shift.id } });
}
