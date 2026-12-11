export const REMINDER_LEAD_MIN = 120;
export const REMINDER_REPEAT_MIN = 15;

/** Which reminder is due now: 0 is the first calm one, 1 and up are urgent, null means none. */
export function reminderSlot(dueAt: Date, now: Date, leadMin = REMINDER_LEAD_MIN, repeatMin = REMINDER_REPEAT_MIN): number | null {
  const left = dueAt.getTime() - now.getTime();
  const lead = leadMin * 60_000;
  if (left <= 0 || left > lead) return null;
  return Math.floor((lead - left) / (repeatMin * 60_000));
}

/** All reminder moments still ahead for a task, for the phone to schedule by itself. */
export function reminderTimes(dueAt: Date, now: Date, leadMin = REMINDER_LEAD_MIN, repeatMin = REMINDER_REPEAT_MIN) {
  const times: { at: Date; urgent: boolean }[] = [];
  for (let slot = 0; slot * repeatMin < leadMin; slot++) {
    const at = new Date(dueAt.getTime() - (leadMin - slot * repeatMin) * 60_000);
    if (at > now) times.push({ at, urgent: slot > 0 });
  }
  return times;
}
