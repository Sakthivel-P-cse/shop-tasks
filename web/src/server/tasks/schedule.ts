import type { TaskRepeat } from "@/generated/prisma/client";

/** Calendar parts of a YYYY-MM-DD date. The date is already an IST calendar date, so no time zone is involved. */
const weekday = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();
const dayOfMonth = (date: string): number => Number(date.slice(8, 10));
const lastDayOfMonth = (date: string): number => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).getUTCDate();

/** Weekly: the start date's weekday. Monthly: the start date's day, or the month's last day when that is shorter. */
export function occursOn(task: { repeat: TaskRepeat; startDate: string }, date: string): boolean {
  if (task.repeat === "WEEKLY") return weekday(date) === weekday(task.startDate);
  if (task.repeat === "MONTHLY") {
    return dayOfMonth(date) === Math.min(dayOfMonth(task.startDate), lastDayOfMonth(date));
  }
  return true;
}
