import { istDate } from "@shop/shared";
import { db } from "@/lib/db";
import { notifySiteManagers } from "@/server/notify/service";

/** A shift still open after its day ended is closed as incomplete and the manager is told. */
export async function closeStaleShifts(now: Date): Promise<void> {
  const stale = await db.shift.findMany({
    where: { checkOutAt: null, date: { lt: istDate(now) } },
    include: { user: { select: { name: true } } },
  });
  for (const shift of stale) {
    const { count } = await db.shift.updateMany({
      where: { id: shift.id, checkOutAt: null },
      data: { checkOutAt: now, incomplete: true },
    });
    if (count === 0) continue;
    await notifySiteManagers(shift.siteId, {
      kind: "SHIFT_NOT_ENDED",
      title: "Day not ended",
      body: `${shift.user.name} did not end the day on ${shift.date}.`,
      dedupeKey: `shift-not-ended:${shift.id}`,
    });
  }
}
