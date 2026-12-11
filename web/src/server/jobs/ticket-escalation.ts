import { istDate } from "@shop/shared";
import { db } from "@/lib/db";
import { audit } from "@/server/audit";
import { notify } from "@/server/notify/service";
import { RESPONSE_MS } from "@/server/tickets/service";

const WEEK = 7 * 24 * 3_600_000;

/** Level 1 is the site manager, level 2 an admin. A level that would change nothing is skipped. */
export async function escalateTickets(now: Date): Promise<void> {
  const late = await db.ticket.findMany({
    where: { status: { in: ["OPEN", "ASSIGNED", "REOPENED"] }, dueAt: { lte: now }, level: { lt: 2 } },
    take: 200,
  });
  for (const t of late) {
    let level = t.level + 1;
    let next: string | null = null;
    // HR matters never go to the site manager.
    if (level === 1 && t.category !== "HR") {
      const manager = await db.user.findFirst({
        where: {
          role: "MANAGER",
          siteId: t.siteId,
          active: true,
          id: { notIn: [t.raisedById, t.assigneeId ?? "none"] },
          requestedLeave: { none: { status: "APPROVED", fromDate: { lte: istDate(now) }, toDate: { gte: istDate(now) } } },
        },
        select: { id: true },
      });
      next = manager?.id ?? null;
    }
    if (!next) {
      level = 2;
      const admin = await db.user.findFirst({
        where: { role: "ADMIN", active: true, id: { notIn: [t.raisedById, t.assigneeId ?? "none"] } },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      next = admin?.id ?? null;
    }
    const { count } = await db.ticket.updateMany({
      where: { id: t.id, level: t.level, status: t.status },
      data: {
        // With nobody to hand it to, stay on this level so a later run can try again.
        ...(next && { level, assigneeId: next, status: "ASSIGNED" }),
        dueAt: new Date(now.getTime() + RESPONSE_MS[t.priority]),
      },
    });
    if (!count || !next) continue;
    await notify(next, {
      // A different kind keeps HR complaints out of the managers' Telegram group.
      kind: t.category === "HR" ? "HR_TICKET_ESCALATED" : "TICKET_ESCALATED",
      title: "Ticket waiting too long",
      body: t.description.slice(0, 120),
      dedupeKey: `ticket-escalated:${t.id}:${level}:${t.dueAt.toISOString()}`,
      createdAt: now,
    });
    await audit({ action: "TICKET_ESCALATED", target: t.id });
  }
}

/** A resolved ticket nobody answers closes itself after a week. */
export async function closeResolvedTickets(now: Date): Promise<void> {
  await db.ticket.updateMany({
    where: { status: "RESOLVED", resolvedAt: { lte: new Date(now.getTime() - WEEK) } },
    data: { status: "CLOSED" },
  });
}
