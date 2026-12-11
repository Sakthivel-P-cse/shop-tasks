import { addDays, istDate, istDateTime } from "@shop/shared";
import { db } from "@/lib/db";
import { rankPeople } from "@/server/ranking/rankings";
import { mondayOf, periodFor } from "@/server/ranking/score";

/** Monday from 09:00 IST: tells everyone who topped last week. Safe to run every minute. */
export async function announceEmployeeOfWeek(now: Date): Promise<void> {
  const today = istDate(now);
  const monday = mondayOf(today);
  if (monday !== today || now < istDateTime(today, "09:00")) return;

  const [top] = await rankPeople(periodFor("week", addDays(monday, -1)));
  if (!top) return;

  const people = await db.user.findMany({ where: { active: true }, select: { id: true } });
  await db.notification.createMany({
    data: people.map(({ id }) => ({
      userId: id,
      kind: "EMPLOYEE_OF_WEEK",
      title: "Employee of the week",
      body: `${top.name} from ${top.site} topped last week with a score of ${top.score}%.`,
      dedupeKey: `eow:${monday}:${id}`,
      createdAt: now,
    })),
    skipDuplicates: true,
  });
}
