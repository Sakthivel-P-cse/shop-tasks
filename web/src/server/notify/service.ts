import type { Prisma, Role } from "@/generated/prisma/client";
import { db } from "@/lib/db";

interface NotificationInput {
  kind: string;
  title: string;
  body: string;
  runId?: string;
  dedupeKey: string;
  createdAt?: Date;
}

export async function notify(userId: string, notification: NotificationInput, tx: Prisma.TransactionClient = db): Promise<void> {
  await tx.notification.createMany({ data: { ...notification, userId }, skipDuplicates: true });
}

export async function notifySiteManagers(siteId: string, notification: NotificationInput, tx: Prisma.TransactionClient = db): Promise<void> {
  const managers = await tx.user.findMany({ where: { role: "MANAGER", siteId, active: true }, select: { id: true } });
  if (!managers.length) return;
  await tx.notification.createMany({
    data: managers.map(({ id }) => ({ ...notification, userId: id, dedupeKey: `${notification.dedupeKey}:${id}` })),
    skipDuplicates: true,
  });
}

export function listNotifications(userId: string) {
  return db.notification.findMany({
    where: { userId },
    select: { id: true, kind: true, title: true, body: true, runId: true, createdAt: true, readAt: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50,
  });
}

/**
 * Tells whoever must find the run a new owner: the site's managers who are at work that day,
 * or the admins when the person was a manager or no manager is available.
 */
export async function notifySupervisors(
  site: { siteId: string; personRole: Role; date: string },
  notification: NotificationInput,
  tx: Prisma.TransactionClient = db,
): Promise<void> {
  let recipients: { id: string }[] = [];
  if (site.personRole === "STAFF") {
    const managers = await tx.user.findMany({
      where: {
        role: "MANAGER",
        siteId: site.siteId,
        active: true,
        requestedLeave: { none: { status: "APPROVED", fromDate: { lte: site.date }, toDate: { gte: site.date } } },
      },
      select: { id: true },
    });
    recipients = managers;
  }
  if (!recipients.length) recipients = await tx.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true } });
  if (!recipients.length) return;
  await tx.notification.createMany({
    data: recipients.map(({ id }) => ({ ...notification, userId: id, dedupeKey: `${notification.dedupeKey}:${id}` })),
    skipDuplicates: true,
  });
}
