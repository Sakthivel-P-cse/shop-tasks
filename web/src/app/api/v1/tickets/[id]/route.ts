import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { getTicket } from "@/server/tickets/service";

export const GET = route<{ id: string }>(async (req, { id }) => Response.json(await getTicket(await requireUser(req), id)));
