import { addDays } from "@shop/shared";
import type { RunStatus } from "@/generated/prisma/client";

export const POINTS_ON_TIME = 10;
export const POINTS_LATE = 5;
/** Runs that count towards scores: approved, or past their deadline and missed. */
export const COUNTED_STATUSES: RunStatus[] = ["APPROVED", "OVERDUE", "FAILED"];

export interface Period {
  from: string;
  to: string;
}

/** Points for one run, or null when the run does not count yet. */
export function pointsFor(run: { status: RunStatus; dueAt: Date; submittedAt?: Date | null }): 0 | 5 | 10 | null {
  switch (run.status) {
    case "APPROVED":
      return run.submittedAt && run.submittedAt > run.dueAt ? POINTS_LATE : POINTS_ON_TIME;
    case "OVERDUE":
    case "FAILED":
      return 0;
    default:
      return null;
  }
}

/** The Monday of the IST week that contains the given date. */
export function mondayOf(date: string): string {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

export function periodFor(kind: "week" | "month", today: string): Period {
  if (kind === "week") {
    const monday = mondayOf(today);
    return { from: monday, to: addDays(monday, 6) };
  }
  const firstOfNextMonth = addDays(`${today.slice(0, 8)}01`, 31).slice(0, 8) + "01";
  return { from: `${today.slice(0, 8)}01`, to: addDays(firstOfNextMonth, -1) };
}
