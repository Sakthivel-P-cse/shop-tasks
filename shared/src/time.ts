const indianDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function istDate(at: Date): string {
  const { year, month, day } = Object.fromEntries(indianDate.formatToParts(at).map(({ type, value }) => [type, value]));
  return `${year.padStart(4, "0")}-${month}-${day}`;
}

export function istDateTime(date: string, hhmm: string): Date {
  return new Date(`${date}T${hhmm}:00+05:30`);
}

export function addDays(date: string, n: number): string {
  const at = istDateTime(date, "00:00");
  at.setUTCDate(at.getUTCDate() + n);
  return istDate(at);
}
