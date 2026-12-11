import { badgeNames, istDate, type BadgeKind } from "@shop/shared";
import { db } from "@/lib/db";
import { notify } from "@/server/notify/service";
import { streak } from "@/server/ranking/rankings";
import { POINTS_ON_TIME, pointsFor } from "@/server/ranking/score";

async function onTimeTotal(userId: string): Promise<number> {
  const runs = await db.taskRun.findMany({
    where: { assigneeId: userId, status: "APPROVED" },
    select: { status: true, dueAt: true, submittedAt: true },
  });
  return runs.filter((run) => pointsFor(run) === POINTS_ON_TIME).length;
}

/** Gives each staff member the badges they have now earned. A badge once earned is never taken back. */
// ponytail: reads each person's history on every tick; cache or run daily if staff numbers grow.
export async function awardBadges(now: Date): Promise<void> {
  const today = istDate(now);
  const people = await db.user.findMany({ where: { active: true, role: "STAFF" }, select: { id: true } });
  for (const person of people) {
    const days = await streak(person.id, today);
    const onTime = await onTimeTotal(person.id);
    const earned: [BadgeKind, boolean][] = [
      ["STREAK_7", days >= 7],
      ["STREAK_30", days >= 30],
      ["ONTIME_100", onTime >= 100],
    ];
    for (const [kind, has] of earned) {
      if (!has) continue;
      const { count } = await db.badge.createMany({
        data: [{ userId: person.id, kind, earnedAt: now }],
        skipDuplicates: true,
      });
      if (count) {
        await notify(person.id, {
          kind: "BADGE",
          title: "Badge earned",
          body: badgeNames[kind],
          dedupeKey: `badge:${person.id}:${kind}`,
          createdAt: now,
        });
      }
    }
  }
}
