import type { TicketCategory } from "@shop/shared";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

/**
 * Who handles a new ticket: the site's rule, else the all-sites rule, else the oldest admin.
 * Never the person raising it, and never someone who has left.
 */
export async function routeTicket(
  category: TicketCategory,
  siteId: string,
  not: string[],
  tx: Prisma.TransactionClient = db,
): Promise<string | null> {
  const routes = await tx.ticketRoute.findMany({ where: { category, OR: [{ siteId }, { siteId: null }] } });
  routes.sort((a, b) => Number(a.siteId === null) - Number(b.siteId === null));
  for (const { assigneeId } of routes) {
    if (not.includes(assigneeId)) continue;
    const user = await tx.user.findFirst({ where: { id: assigneeId, active: true }, select: { id: true } });
    if (user) return user.id;
  }
  const admin = await tx.user.findFirst({
    where: { role: "ADMIN", active: true, id: { notIn: not } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  return admin?.id ?? null;
}
