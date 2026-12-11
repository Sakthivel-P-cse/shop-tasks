import type { ChallengeInput, ChallengeStanding, PublicChallenge } from "@shop/shared";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { requireAdmin } from "@/server/auth/require";
import { COUNTED_STATUSES, POINTS_ON_TIME, pointsFor } from "./score";

export async function createChallenge(actor: AuthUser, input: ChallengeInput): Promise<PublicChallenge> {
  requireAdmin(actor);
  const challenge = await db.challenge.create({ data: input });
  await audit({ actorId: actor.id, action: "CHALLENGE_CREATED", target: challenge.id });
  return challenge;
}

export function listChallenges(): Promise<PublicChallenge[]> {
  return db.challenge.findMany({ orderBy: [{ startDate: "desc" }, { id: "asc" }] });
}

/** Sites ranked by the share of their counted tasks done on time, within the challenge dates. */
export async function challengeStandings(id: string): Promise<ChallengeStanding[]> {
  const challenge = await db.challenge.findUnique({ where: { id } });
  if (!challenge) throw new AppError("NOT_FOUND", "Challenge not found");

  const runs = await db.taskRun.findMany({
    where: { date: { gte: challenge.startDate, lte: challenge.endDate }, status: { in: COUNTED_STATUSES } },
    select: { status: true, dueAt: true, submittedAt: true, site: { select: { name: true } } },
  });
  const bySite = new Map<string, { site: string; onTime: number; counted: number }>();
  for (const run of runs) {
    const points = pointsFor(run);
    if (points === null) continue;
    const entry = bySite.get(run.site.name) ?? { site: run.site.name, onTime: 0, counted: 0 };
    entry.counted += 1;
    if (points === POINTS_ON_TIME) entry.onTime += 1;
    bySite.set(run.site.name, entry);
  }
  return [...bySite.values()]
    .map((s) => ({ site: s.site, ratio: (s.onTime / s.counted) * 100 }))
    .sort((a, b) => b.ratio - a.ratio || a.site.localeCompare(b.site))
    // Rounded down for display and judged on the exact ratio, so 79.8% never meets 80%.
    .map((s, i) => ({ rank: i + 1, site: s.site, percent: Math.floor(s.ratio), met: s.ratio >= challenge.targetPercent }));
}
