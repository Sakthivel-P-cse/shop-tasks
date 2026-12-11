import { z } from "zod";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { decideLeave } from "@/server/leave/service";

const schema = z.object({ approve: z.boolean() });

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireUser(req);
  const { approve } = await parseBody(req, schema);
  return Response.json(await decideLeave(actor, id, approve));
});
