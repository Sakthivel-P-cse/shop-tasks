import { reminderTimes, type PublicRun } from "@shop/shared";

// iOS keeps only 64 pending notifications.
const MAX = 60;

export interface PlannedReminder {
  id: string;
  at: Date;
  title: string;
  body: string;
  urgent: boolean;
  runId: string;
}

/** What the phone should ring by itself, even without a network. */
export function planReminders(runs: PublicRun[], myId: string, now: Date): PlannedReminder[] {
  return runs
    .filter((r) => r.assigneeId === myId && (r.status === "PENDING" || r.status === "IN_PROGRESS"))
    .flatMap((r) =>
      reminderTimes(new Date(r.dueAt), now).map(({ at, urgent }) => ({
        id: `reminder-${r.id}-${at.getTime()}`,
        at,
        urgent,
        runId: r.id,
        title: urgent ? "Urgent: task not done" : "Task due soon",
        body: r.task.title,
      })),
    )
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, MAX);
}
