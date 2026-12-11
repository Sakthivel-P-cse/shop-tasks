import { problemSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { reportProblem } from "@/server/tickets/from-task";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req);
  return Response.json(await reportProblem(user, id, await parseBody(req, problemSchema), new Date()), { status: 201 });
});
