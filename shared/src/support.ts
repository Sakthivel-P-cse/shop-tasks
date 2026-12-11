/** A ready-written email to whoever maintains the app, so a report arrives with the details already in it. */
export function supportLink(email: string, details: { from: string; screen: string; role: string }): string {
  const subject = `Shop Tasks problem (${details.from})`;
  const body = `What went wrong?\n\n\nWhat were you trying to do?\n\n\n---\nScreen: ${details.screen}\nRole: ${details.role}\nFrom: ${details.from}`;
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
