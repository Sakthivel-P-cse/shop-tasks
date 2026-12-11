import { z } from "zod";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { failRun } from "@/server/tasks/runs.service";

const schema = z.object({ reason: z.string() });

export const POST = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireUser(req);
  const { reason } = await parseBody(req, schema);
  return Response.json(await failRun(actor, id, reason));
});
