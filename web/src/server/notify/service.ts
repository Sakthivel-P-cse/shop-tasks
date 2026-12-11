import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

interface NotificationInput {
  kind: string;
  title: string;
  body: string;
  runId?: string;
  dedupeKey: string;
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
