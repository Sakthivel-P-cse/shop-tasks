import { addDays, istDate, istDateTime, type KudosInput } from "@shop/shared";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { notify } from "@/server/notify/service";
import { mondayOf } from "./score";

export const WEEKLY_KUDOS_CAP = 30;

/** Managers thank their own staff; admins can thank anyone. Kudos count for rewards, not rankings. */
export async function giveKudos(actor: AuthUser, input: KudosInput, now: Date) {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "Only managers and admins can give kudos");
  if (input.userId === actor.id) throw new AppError("FORBIDDEN", "You cannot give kudos to yourself");

  return db.$transaction(async (tx) => {
    // Locks the giver's row, so two kudos at once cannot both pass the weekly limit.
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${actor.id} FOR UPDATE`;
    const recipient = await tx.user.findUnique({
      where: { id: input.userId },
      select: { id: true, name: true, role: true, siteId: true, active: true },
    });
    const allowed = actor.role === "ADMIN" || (recipient?.role === "STAFF" && recipient.siteId === actor.siteId);
    if (!recipient?.active || !allowed) throw new AppError("NOT_FOUND", "Person not found");

    const monday = mondayOf(istDate(now));
    const { _sum } = await tx.pointEntry.aggregate({
      where: { byId: actor.id, at: { gte: istDateTime(monday, "00:00"), lt: istDateTime(addDays(monday, 7), "00:00") } },
      _sum: { points: true },
    });
    const given = _sum.points ?? 0;
    if (given + input.points > WEEKLY_KUDOS_CAP) {
      throw new AppError("CONFLICT", `You can give ${WEEKLY_KUDOS_CAP - given} more kudos points this week`);
    }

    const entry = await tx.pointEntry.create({
      data: { userId: recipient.id, points: input.points, message: input.message, byId: actor.id, at: now },
    });
    await notify(recipient.id, {
      kind: "KUDOS",
      title: "Thank you",
      body: `${actor.name} gave you ${input.points} points: ${input.message}`,
      dedupeKey: `kudos:${entry.id}`,
      createdAt: now,
    }, tx);
    await audit({ actorId: actor.id, action: "KUDOS_GIVEN", target: recipient.id }, tx);
    return entry;
  });
}
