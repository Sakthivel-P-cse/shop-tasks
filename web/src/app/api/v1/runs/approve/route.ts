import { z } from "zod";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { approveRuns } from "@/server/tasks/review.service";

const schema = z.object({ runIds: z.array(z.string().min(1)).min(1) });

export const POST = route(async (req) => {
  const actor = await requireUser(req);
  const { runIds } = await parseBody(req, schema);
  return Response.json(await approveRuns(actor, runIds, new Date()));
});
