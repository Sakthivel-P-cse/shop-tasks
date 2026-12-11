import { dailyRuns } from "./daily-runs";
import { closeStaleShifts } from "./close-stale-shifts";
import { escalateReview } from "./escalate-review";
import { deleteOldFiles } from "./retention";

export interface Job {
  name: string;
  run(now: Date): Promise<void>;
}

const scheduledJobs: Job[] = [
  { name: "daily-runs", run: dailyRuns },
  { name: "escalate-review", run: escalateReview },
  { name: "close-stale-shifts", run: closeStaleShifts },
  { name: "delete-old-files", run: deleteOldFiles },
];

export async function tick(now: Date, jobs: Job[] = scheduledJobs): Promise<{ failed: string[] }> {
  const failed: string[] = [];
  for (const job of jobs) {
    try {
      await job.run(now);
    } catch (error) {
      failed.push(job.name);
      console.error(`Job ${job.name} failed`, error);
    }
  }
  return { failed };
}
