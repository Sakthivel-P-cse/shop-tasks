import { dailyRuns } from "./daily-runs";
import { closeStaleShifts } from "./close-stale-shifts";
import { escalateReview } from "./escalate-review";
import { sendDailySummary } from "./daily-summary";
import { markOverdue } from "./overdue";
import { sendReminders } from "./reminders";
import { closeResolvedTickets, escalateTickets } from "./ticket-escalation";
import { checkPushReceipts, deliverNotifications } from "@/server/notify/deliver";
import { deleteOldFiles } from "./retention";
import { deliverWebhooks } from "./webhooks";
import { sendTelegramAlerts } from "@/server/notify/telegram";
import { assignWaitingRuns } from "./assign";
import { reassignIgnored } from "./reassign";
import { runSpotChecks } from "@/server/automation/spot-check";
import { awardBadges } from "./badges";
import { announceEmployeeOfWeek } from "./employee-of-week";

export interface Job {
  name: string;
  run(now: Date): Promise<void>;
}

const scheduledJobs: Job[] = [
  { name: "daily-runs", run: dailyRuns },
  { name: "escalate-review", run: escalateReview },
  { name: "close-stale-shifts", run: closeStaleShifts },
  { name: "delete-old-files", run: deleteOldFiles },
  { name: "overdue", run: markOverdue },
  { name: "reminders", run: sendReminders },
  { name: "daily-summary", run: sendDailySummary },
  { name: "ticket-escalation", run: escalateTickets },
  { name: "close-tickets", run: closeResolvedTickets },
  { name: "assign-waiting", run: assignWaitingRuns },
  { name: "reassign-ignored", run: reassignIgnored },
  { name: "spot-check", run: (now) => runSpotChecks(now) },
  { name: "badges", run: awardBadges },
  { name: "employee-of-week", run: announceEmployeeOfWeek },
  // Last, so everything created above goes out in the same minute.
  { name: "deliver-notifications", run: (now) => deliverNotifications(now) },
  { name: "push-receipts", run: (now) => checkPushReceipts(now) },
  { name: "telegram-alerts", run: (now) => sendTelegramAlerts(now) },
  { name: "deliver-webhooks", run: (now) => deliverWebhooks(now) },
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
