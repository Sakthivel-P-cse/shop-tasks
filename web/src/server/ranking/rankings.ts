import { addDays, istDate, type Progress, type RankedPerson, type RankedSite, type Rankings } from "@shop/shared";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { AuthUser } from "@/server/auth/guard";
import { balance } from "./rewards";
import { COUNTED_STATUSES, mondayOf, periodFor, POINTS_ON_TIME, pointsFor, type Period } from "./score";

export const MIN_COUNTED_RUNS = 10;

interface Tally {
  userId: string;
  name: string;
  site: string;
  points: number;
  counted: number;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;
const scoreOf = (t: Tally): number => (t.points / (POINTS_ON_TIME * t.counted)) * 100;

/** Points and counted runs per assignee in a period. Runs on approved leave days are left out. */
async function tally(period: Period, where: Prisma.TaskRunWhereInput): Promise<Tally[]> {
  const [runs, leaves] = await Promise.all([
    db.taskRun.findMany({
      where: { ...where, date: { gte: period.from, lte: period.to }, status: { in: COUNTED_STATUSES }, assigneeId: { not: null } },
      select: {
        date: true,
        status: true,
        dueAt: true,
        submittedAt: true,
        assignee: { select: { id: true, name: true, site: { select: { name: true } } } },
      },
    }),
    db.leave.findMany({
      where: { status: "APPROVED", fromDate: { lte: period.to }, toDate: { gte: period.from } },
      select: { userId: true, fromDate: true, toDate: true },
    }),
  ]);
  const onLeave = (userId: string, date: string) =>
    leaves.some((l) => l.userId === userId && l.fromDate <= date && date <= l.toDate);

  const byUser = new Map<string, Tally>();
  for (const run of runs) {
    const { assignee } = run;
    const points = pointsFor(run);
    if (!assignee || points === null || onLeave(assignee.id, run.date)) continue;
    const t = byUser.get(assignee.id) ?? { userId: assignee.id, name: assignee.name, site: assignee.site?.name ?? "", points: 0, counted: 0 };
    t.points += points;
    t.counted += 1;
    byUser.set(assignee.id, t);
  }
  return [...byUser.values()];
}

/** Active staff with enough counted runs, best first. Ties: more counted runs, then name. */
async function rankedTallies(period: Period, taskTypeId?: string): Promise<Tally[]> {
  const tallies = await tally(period, {
    assignee: { role: "STAFF", active: true },
    ...(taskTypeId ? { task: { taskTypeId } } : {}),
  });
  return tallies
    .filter((t) => t.counted >= MIN_COUNTED_RUNS)
    .sort((a, b) => scoreOf(b) - scoreOf(a) || b.counted - a.counted || a.name.localeCompare(b.name));
}

export async function rankPeople(period: Period, taskTypeId?: string): Promise<RankedPerson[]> {
  const people = await rankedTallies(period, taskTypeId);
  return people.map((t, i) => ({ rank: i + 1, name: t.name, site: t.site, score: round1(scoreOf(t)) }));
}

/** A site's score is the average of its ranked people. */
export async function rankSites(period: Period, taskTypeId?: string): Promise<RankedSite[]> {
  const people = await rankedTallies(period, taskTypeId);
  const bySite = new Map<string, number[]>();
  for (const t of people) {
    if (!t.site) continue;
    bySite.set(t.site, [...(bySite.get(t.site) ?? []), scoreOf(t)]);
  }
  return [...bySite]
    .map(([name, scores]) => ({ name, score: scores.reduce((sum, s) => sum + s, 0) / scores.length }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .map((site, i) => ({ rank: i + 1, name: site.name, score: round1(site.score) }));
}

/**
 * Days in a row, up to today, where every run was on time.
 * A day with no runs does not break the streak; a late or missed run does.
 */
export async function streak(userId: string, today: string): Promise<number> {
  const runs = await db.taskRun.findMany({
    where: { assigneeId: userId, date: { lte: today }, status: { in: COUNTED_STATUSES } },
    select: { date: true, status: true, dueAt: true, submittedAt: true },
    orderBy: { date: "desc" },
  });
  const dayOnTime = new Map<string, boolean>();
  for (const run of runs) {
    dayOnTime.set(run.date, (dayOnTime.get(run.date) ?? true) && pointsFor(run) === POINTS_ON_TIME);
  }
  let count = 0;
  for (const onTime of dayOnTime.values()) {
    if (!onTime) break;
    count += 1;
  }
  return count;
}

export async function myProgress(actor: AuthUser, now: Date): Promise<Progress> {
  const today = istDate(now);
  const thisMonday = mondayOf(today);
  const weekStarts = Array.from({ length: 8 }, (_, i) => addDays(thisMonday, (i - 7) * 7));
  const [trend, badges, current, points] = await Promise.all([
    Promise.all(
      weekStarts.map(async (weekStart) => {
        const [t] = await tally({ from: weekStart, to: addDays(weekStart, 6) }, { assigneeId: actor.id });
        return { weekStart, score: t ? round1(scoreOf(t)) : null };
      }),
    ),
    db.badge.findMany({ where: { userId: actor.id }, orderBy: { earnedAt: "asc" }, select: { kind: true, earnedAt: true } }),
    streak(actor.id, today),
    balance(actor.id),
  ]);
  return {
    streak: current,
    balance: points,
    badges: badges.map((b) => ({ kind: b.kind, earnedAt: b.earnedAt.toISOString() })),
    trend,
  };
}

export async function rankingsFor(query: { period: "week" | "month"; taskTypeId?: string }, now: Date): Promise<Rankings> {
  const period = periodFor(query.period, istDate(now));
  const [people, sites] = await Promise.all([rankPeople(period, query.taskTypeId), rankSites(period, query.taskTypeId)]);
  return { people, sites };
}
