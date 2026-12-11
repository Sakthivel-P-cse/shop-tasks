import { ticketStatusSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { setStatus } from "@/server/tickets/service";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req);
  const { status } = await parseBody(req, ticketStatusSchema);
  return Response.json(await setStatus(user, id, status, new Date()));
});
