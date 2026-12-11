import { istDate } from "@shop/shared";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { OPEN_RUN_STATUSES } from "@/server/tasks/repo";

/** Assignments before a task goes to a manager: the first person, then one more. */
export const MAX_TRIES = 2;

/**
 * The checked-in staff member at the site, not on leave and not excluded, with the fewest open tasks.
 * A tie goes to whoever was given a task longest ago.
 */
export async function pickAssignee(
  siteId: string,
  now: Date,
  exclude: string[] = [],
  tx: Prisma.TransactionClient = db,
): Promise<string | null> {
  const date = istDate(now);
  const shifts = await tx.shift.findMany({ where: { siteId, date, checkOutAt: null }, select: { userId: true } });
  const ids = shifts.map((s) => s.userId).filter((id) => !exclude.includes(id));
  if (!ids.length) return null;
  const people = await tx.user.findMany({
    where: {
      id: { in: ids },
      role: "STAFF",
      active: true,
      siteId,
      requestedLeave: { none: { status: "APPROVED", fromDate: { lte: date }, toDate: { gte: date } } },
    },
    select: { id: true },
  });
  const load = await Promise.all(
    people.map(async ({ id }) => {
      const open = await tx.taskRun.count({ where: { assigneeId: id, status: { in: OPEN_RUN_STATUSES } } });
      const last = await tx.taskRun.findFirst({
        where: { assigneeId: id, assignedAt: { not: null } },
        orderBy: { assignedAt: "desc" },
        select: { assignedAt: true },
      });
      return { id, open, last: last?.assignedAt?.getTime() ?? 0 };
    }),
  );
  load.sort((a, b) => a.open - b.open || a.last - b.last);
  return load[0]?.id ?? null;
}
