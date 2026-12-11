import { commentSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { addComment } from "@/server/tickets/service";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req);
  const { body } = await parseBody(req, commentSchema);
  return Response.json(await addComment(user, id, body));
});
