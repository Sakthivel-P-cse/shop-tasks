import type { PublicRun, RunStatus } from "./tasks";

export const statusLabels: Record<RunStatus, string> = {
  PENDING: "To do",
  IN_PROGRESS: "In progress",
  SUBMITTED: "To review",
  APPROVED: "Done",
  FAILED: "Failed",
  OVERDUE: "Late",
  EXCUSED: "Excused",
};

/** A day's runs in due order, with the counts a manager or worker looks for first. */
export function summarizeDay(runs: PublicRun[]) {
  const count = (...statuses: RunStatus[]) => runs.filter((run) => statuses.includes(run.status)).length;
  return {
    stops: [...runs].sort((a, b) => a.dueAt.localeCompare(b.dueAt)),
    late: count("OVERDUE"),
    open: count("PENDING", "IN_PROGRESS"),
    review: count("SUBMITTED"),
    done: count("APPROVED"),
    // Excused runs ask nothing of anyone, so they are not part of the total.
    total: runs.length - count("EXCUSED"),
  };
}
