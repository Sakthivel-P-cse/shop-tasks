import { addDays, istDate, istDateTime, REMINDER_LEAD_MIN } from "@shop/shared";
import { materializeRuns } from "@/server/tasks/tasks.service";

export async function dailyRuns(now: Date): Promise<void> {
  const today = istDate(now);
  await materializeRuns(today);

  // A deadline just after midnight needs its run the evening before, or the reminders come too late.
  const tomorrow = addDays(today, 1);
  const minutesLeft = (istDateTime(tomorrow, "00:00").getTime() - now.getTime()) / 60_000;
  if (minutesLeft > REMINDER_LEAD_MIN) return;
  const latest = REMINDER_LEAD_MIN - Math.ceil(minutesLeft);
  const hhmm = `${String(Math.floor(latest / 60)).padStart(2, "0")}:${String(latest % 60).padStart(2, "0")}`;
  await materializeRuns(tomorrow, hhmm);
}
