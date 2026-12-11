import type { PublicTicket } from "@shop/shared";
import type { Prisma } from "@/generated/prisma/client";
import type { AuthUser } from "@/server/auth/guard";

/** HR matters are between the person, whoever handles them, and the admins. */
export function visibleTo(actor: AuthUser): Prisma.TicketWhereInput {
  if (actor.role === "ADMIN") return {};
  const mine: Prisma.TicketWhereInput[] = [{ raisedById: actor.id }, { assigneeId: actor.id }];
  if (actor.role === "MANAGER" && actor.siteId) mine.push({ siteId: actor.siteId, category: { not: "HR" } });
  return { OR: mine };
}

export const ticketInclude = {
  site: { select: { id: true, name: true } },
  raisedBy: { select: { id: true, name: true } },
  assignee: { select: { id: true, name: true } },
} satisfies Prisma.TicketInclude;

export function toPublicTicket(t: Prisma.TicketGetPayload<{ include: typeof ticketInclude }>): PublicTicket {
  return {
    id: t.id,
    category: t.category,
    priority: t.priority,
    status: t.status,
    description: t.description,
    item: t.item,
    quantity: t.quantity,
    runId: t.runId,
    level: t.level,
    dueAt: t.dueAt.toISOString(),
    createdAt: t.createdAt.toISOString(),
    hasPhoto: t.photoKey !== null,
    site: t.site,
    raisedBy: t.raisedBy,
    assignee: t.assignee,
  };
}
