import { addDays, istDate, type Insights } from "@shop/shared";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { AuthUser } from "@/server/auth/guard";

const LATE_TIMES = 3;
const QUICK_APPROVAL_MS = 15_000;
const QUICK_TIMES = 5;

/** What needs a look: today by branch, tasks that keep slipping, and approvals nobody can have checked. */
export async function insights(actor: AuthUser, now: Date): Promise<Insights> {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "Only managers and admins can see insights");
  const today = istDate(now);
  const runs = await db.taskRun.findMany({
    where: {
      date: { gte: addDays(today, -6), lte: today },
      ...(actor.role === "MANAGER" && { siteId: actor.siteId ?? "none" }),
    },
    select: {
      taskId: true,
      date: true,
      status: true,
      dueAt: true,
      submittedAt: true,
      reviewedAt: true,
      flagReason: true,
      task: { select: { title: true } },
      site: { select: { name: true } },
      assignee: { select: { id: true, name: true } },
      reviewedBy: { select: { id: true, name: true } },
    },
  });

  const sites = new Map<string, Insights["sites"][number]>();
  const late = new Map<string, Insights["oftenLate"][number]>();
  const quick = new Map<string, Insights["quickApprovals"][number]>();
  for (const run of runs) {
    const isLate =
      run.status === "OVERDUE" || run.status === "FAILED" || (run.submittedAt !== null && run.submittedAt > run.dueAt);
    if (run.date === today && run.status !== "EXCUSED") {
      const site = sites.get(run.site.name) ?? { name: run.site.name, total: 0, done: 0, late: 0, flagged: 0 };
      site.total += 1;
      if (run.status === "SUBMITTED" || run.status === "APPROVED") site.done += 1;
      if (isLate) site.late += 1;
      if (run.flagReason) site.flagged += 1;
      sites.set(site.name, site);
    }
    if (isLate && run.status !== "EXCUSED") {
      const row = late.get(run.taskId) ?? { title: run.task.title, site: run.site.name, times: 0 };
      row.times += 1;
      late.set(run.taskId, row);
    }
    // Only admins see this: it is about how managers review.
    const { reviewedBy, assignee, submittedAt, reviewedAt } = run;
    if (actor.role === "ADMIN" && run.status === "APPROVED" && reviewedBy && assignee && submittedAt && reviewedAt
      && reviewedAt.getTime() - submittedAt.getTime() < QUICK_APPROVAL_MS) {
      const pair = `${reviewedBy.id}:${assignee.id}`;
      const row = quick.get(pair) ?? { reviewer: reviewedBy.name, person: assignee.name, times: 0 };
      row.times += 1;
      quick.set(pair, row);
    }
  }

  const most = <T extends { times: number }>(rows: Iterable<T>, atLeast: number): T[] =>
    [...rows].filter((r) => r.times >= atLeast).sort((a, b) => b.times - a.times);
  return {
    sites: [...sites.values()].sort((a, b) => a.name.localeCompare(b.name)),
    oftenLate: most(late.values(), LATE_TIMES),
    quickApprovals: most(quick.values(), QUICK_TIMES),
  };
}
