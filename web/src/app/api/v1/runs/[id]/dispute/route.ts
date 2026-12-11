import { disputeSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { disputeRejection } from "@/server/tickets/from-task";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req);
  const { description } = await parseBody(req, disputeSchema);
  return Response.json(await disputeRejection(user, id, description, new Date()), { status: 201 });
});
