import { ticketRouteSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { listRoutes, setRoute } from "@/server/tickets/service";

export const GET = route(async (req) => Response.json(await listRoutes(await requireUser(req))));

export const POST = route(async (req) => {
  const user = await requireUser(req);
  await setRoute(user, await parseBody(req, ticketRouteSchema));
  return Response.json({ ok: true });
});
