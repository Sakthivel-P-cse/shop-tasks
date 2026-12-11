import { dailyRuns } from "./daily-runs";
import { escalateReview } from "./escalate-review";

export interface Job {
  name: string;
  run(now: Date): Promise<void>;
}

const scheduledJobs: Job[] = [
  { name: "daily-runs", run: dailyRuns },
  { name: "escalate-review", run: escalateReview },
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
