import { z } from "zod";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { reassignRun } from "@/server/leave/service";

const schema = z.object({ userId: z.string().min(1) });

export const POST = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireUser(req);
  const { userId } = await parseBody(req, schema);
  return Response.json(await reassignRun(actor, id, userId));
});
