import {
  commentSchema,
  ticketCreateSchema,
  type PublicTicket,
  type TicketCategory,
  type TicketCreate,
  type TicketPriority,
  type TicketStatus,
} from "@shop/shared";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import { publish } from "@/server/integrations/webhooks";
import type { AuthUser } from "@/server/auth/guard";
import { requireAdmin } from "@/server/auth/require";
import { notify } from "@/server/notify/service";
import { isOwnedFileKey, storage } from "@/server/storage/storage";
import { ticketInclude, toPublicTicket, visibleTo } from "./repo";
import { routeTicket } from "./routing";

const HOUR = 3_600_000;
export const RESPONSE_MS: Record<TicketPriority, number> = { HIGH: 2 * HOUR, MEDIUM: 8 * HOUR, LOW: 24 * HOUR };

const notFound = () => new AppError("NOT_FOUND", "Ticket not found");

interface NewTicket {
  raisedById: string;
  siteId: string;
  category: TicketCategory;
  priority: TicketPriority;
  description: string;
  photoKey?: string;
  item?: string;
  quantity?: number;
  runId?: string;
}

/** Creates, routes and announces a ticket inside the caller's transaction. */
export async function openTicket(tx: Prisma.TransactionClient, data: NewTicket, now: Date, notTo: string[] = []) {
  const assigneeId = await routeTicket(data.category, data.siteId, [data.raisedById, ...notTo], tx)
    // Better the excluded admin than nobody.
    ?? (notTo.length ? await routeTicket(data.category, data.siteId, [data.raisedById], tx) : null);
  const ticket = await tx.ticket.create({
    data: {
      ...data,
      assigneeId,
      status: assigneeId ? "ASSIGNED" : "OPEN",
      dueAt: new Date(now.getTime() + RESPONSE_MS[data.priority]),
      createdAt: now,
    },
    include: ticketInclude,
  });
  if (assigneeId) {
    await notify(assigneeId, {
      kind: "TICKET_ASSIGNED",
      title: "New ticket",
      body: data.description.slice(0, 120),
      dedupeKey: `ticket-new:${ticket.id}`,
      createdAt: now,
    }, tx);
  }
  await audit({ actorId: data.raisedById, action: "TICKET_RAISED", target: ticket.id }, tx);
  return toPublicTicket(ticket);
}

export async function raiseTicket(actor: AuthUser, input: TicketCreate, now: Date): Promise<PublicTicket> {
  const { siteId: chosen, damage, ...data } = ticketCreateSchema.parse(input);
  const siteId = actor.role === "ADMIN" ? chosen : actor.siteId;
  if (!siteId || !(await db.site.findUnique({ where: { id: siteId } }))) throw new AppError("VALIDATION", "Choose a site");
  if (data.photoKey && !isOwnedFileKey(data.photoKey, "ticket", actor.id)) {
    throw new AppError("VALIDATION", "Choose a photo you uploaded");
  }
  if (damage && !data.photoKey) throw new AppError("VALIDATION", "A damage report needs a photo");
  return db.$transaction((tx) =>
    openTicket(tx, { ...data, ...damage, category: damage ? "STOCK" : data.category, siteId, raisedById: actor.id }, now),
  );
}

export async function listTickets(actor: AuthUser): Promise<PublicTicket[]> {
  const rows = await db.ticket.findMany({
    where: visibleTo(actor),
    include: ticketInclude,
    orderBy: [{ createdAt: "desc" }],
    take: 200,
  });
  return rows.map(toPublicTicket);
}

async function find(actor: AuthUser, id: string) {
  const ticket = await db.ticket.findFirst({ where: { AND: [{ id }, visibleTo(actor)] }, include: ticketInclude });
  if (!ticket) throw notFound();
  return ticket;
}

export async function getTicket(actor: AuthUser, id: string) {
  const ticket = await find(actor, id);
  const comments = await db.ticketComment.findMany({
    where: { ticketId: id },
    orderBy: { at: "asc" },
    select: { id: true, body: true, at: true, author: { select: { id: true, name: true } } },
  });
  return {
    ...toPublicTicket(ticket),
    photoUrl: ticket.photoKey ? await storage.downloadUrl(ticket.photoKey) : null,
    comments,
  };
}

const MOVES: Record<TicketStatus, TicketStatus[]> = {
  OPEN: ["IN_PROGRESS"],
  ASSIGNED: ["IN_PROGRESS"],
  IN_PROGRESS: ["RESOLVED"],
  RESOLVED: ["CLOSED", "REOPENED"],
  CLOSED: [],
  REOPENED: ["IN_PROGRESS"],
};

export async function setStatus(actor: AuthUser, id: string, status: TicketStatus, now: Date): Promise<PublicTicket> {
  const ticket = await find(actor, id);
  const byRaiser = status === "CLOSED" || status === "REOPENED";
  const owner = byRaiser ? ticket.raisedById : ticket.assigneeId;
  if (actor.role !== "ADMIN" && actor.id !== owner) {
    throw new AppError("FORBIDDEN", byRaiser ? "Only the person who raised it can do this" : "Only the person it is assigned to can do this");
  }
  if (!MOVES[ticket.status].includes(status)) throw new AppError("CONFLICT", "The ticket cannot change that way now");
  const { count } = await db.ticket.updateMany({
    where: { id, status: ticket.status },
    data: {
      status,
      resolvedAt: status === "RESOLVED" ? now : status === "REOPENED" ? null : undefined,
      // Reopened tickets get a fresh deadline, so they can escalate again.
      ...(status === "REOPENED" && { dueAt: new Date(now.getTime() + RESPONSE_MS[ticket.priority]), level: 0 }),
    },
  });
  if (!count) throw new AppError("CONFLICT", "Someone else changed this ticket");
  for (const userId of new Set([ticket.raisedById, ticket.assigneeId])) {
    if (!userId || userId === actor.id) continue;
    await notify(userId, {
      kind: "TICKET_UPDATED",
      title: `Ticket ${status.replace("_", " ").toLowerCase()}`,
      body: ticket.description.slice(0, 120),
      dedupeKey: `ticket:${id}:${status}:${now.getTime()}:${userId}`,
      createdAt: now,
    });
  }
  await publish("ticket.updated", `ticket.updated:${id}:${status}:${now.getTime()}`, { ticketId: id, status, siteId: ticket.siteId });
  await audit({ actorId: actor.id, action: `TICKET_${status}`, target: id });
  return toPublicTicket(await find(actor, id));
}

export async function addComment(actor: AuthUser, id: string, body: string) {
  await find(actor, id);
  const parsed = commentSchema.parse({ body });
  await db.ticketComment.create({ data: { ticketId: id, authorId: actor.id, body: parsed.body } });
  return getTicket(actor, id);
}

export function listRoutes(actor: AuthUser) {
  requireAdmin(actor);
  return db.ticketRoute.findMany();
}

export async function setRoute(
  actor: AuthUser,
  input: { category: TicketCategory; siteId: string | null; assigneeId: string | null },
): Promise<void> {
  requireAdmin(actor);
  const { category, siteId, assigneeId } = input;
  if (assigneeId && !(await db.user.findFirst({ where: { id: assigneeId, active: true } }))) {
    throw new AppError("VALIDATION", "That person is not available");
  }
  if (siteId && !(await db.site.findUnique({ where: { id: siteId } }))) {
    throw new AppError("VALIDATION", "That site does not exist");
  }
  // The unique key does not catch two all-sites rows (siteId is null), so replace inside one transaction.
  await db.$transaction([
    db.ticketRoute.deleteMany({ where: { category, siteId } }),
    ...(assigneeId ? [db.ticketRoute.create({ data: { category, siteId, assigneeId } })] : []),
  ]);
  await audit({ actorId: actor.id, action: "TICKET_ROUTE_SET", target: category });
}
