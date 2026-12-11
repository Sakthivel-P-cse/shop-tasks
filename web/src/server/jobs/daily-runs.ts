import { istDate } from "@shop/shared";
import { materializeRuns } from "@/server/tasks/tasks.service";

export async function dailyRuns(now: Date): Promise<void> {
  await materializeRuns(istDate(now));
}
