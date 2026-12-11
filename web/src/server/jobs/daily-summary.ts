import { istDate, istDateTime } from "@shop/shared";
import { db } from "@/lib/db";
import { env } from "@/lib/env";

interface Counts {
  done: number;
  late: number;
  missed: number;
  waiting: number;
  notEnded: string[];
}

function describe(c: Counts): string {
  const base = `Done ${c.done}, late ${c.late}, missed ${c.missed}, waiting for review ${c.waiting}.`;
  return c.notEnded.length ? `${base} Not checked out: ${c.notEnded.join(", ")}.` : base;
}

async function countsFor(date: string, now: Date, siteId?: string): Promise<Counts> {
  const [runs, shifts] = await Promise.all([
    db.taskRun.findMany({ where: { date, siteId }, select: { status: true, dueAt: true, submittedAt: true } }),
    db.shift.findMany({ where: { date, siteId, checkOutAt: null }, select: { user: { select: { name: true } } } }),
  ]);
  const handedIn = runs.filter((r) => r.status === "SUBMITTED" || r.status === "APPROVED");
  const late = handedIn.filter((r) => r.submittedAt && r.submittedAt > r.dueAt).length;
  return {
    done: handedIn.length - late,
    late,
    // A task whose deadline is still ahead is not missed yet.
    missed: runs.filter(
      (r) => r.status === "OVERDUE" || r.status === "FAILED" || ((r.status === "PENDING" || r.status === "IN_PROGRESS") && r.dueAt <= now),
    ).length,
    waiting: runs.filter((r) => r.status === "SUBMITTED").length,
    notEnded: shifts.map((s) => s.user.name),
  };
}

export async function sendDailySummary(now: Date): Promise<void> {
  const date = istDate(now);
  if (now < istDateTime(date, env.DAILY_SUMMARY_AT)) return;

  const people = await db.user.findMany({
    where: { active: true, role: { in: ["ADMIN", "MANAGER"] } },
    select: { id: true, role: true, siteId: true },
  });
  const cache = new Map<string, Promise<Counts>>();
  for (const person of people) {
    const siteId = person.role === "ADMIN" ? undefined : (person.siteId ?? "none");
    const key = siteId ?? "all";
    const dedupeKey = `summary:${date}:${person.id}`;
    if (await db.notification.findUnique({ where: { dedupeKey }, select: { id: true } })) continue;
    if (!cache.has(key)) cache.set(key, countsFor(date, now, siteId));
    await db.notification.createMany({
      data: {
        userId: person.id,
        kind: "DAILY_SUMMARY",
        title: person.role === "ADMIN" ? "Today, all sites" : "Today at your site",
        body: describe(await cache.get(key)!),
        dedupeKey,
        createdAt: now,
      },
      skipDuplicates: true,
    });
  }
}
