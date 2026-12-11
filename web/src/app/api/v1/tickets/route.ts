import { ticketCreateSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { listTickets, raiseTicket } from "@/server/tickets/service";

export const GET = route(async (req) => Response.json(await listTickets(await requireUser(req))));

export const POST = route(async (req) => {
  const user = await requireUser(req);
  return Response.json(await raiseTicket(user, await parseBody(req, ticketCreateSchema), new Date()), { status: 201 });
});
