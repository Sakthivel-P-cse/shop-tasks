import { runReasonSchema } from "@shop/shared";
import { z } from "zod";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { excuseRun } from "@/server/tasks/review.service";

const schema = z.object({ reason: runReasonSchema });

export const POST = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireUser(req);
  const { reason } = await parseBody(req, schema);
  return Response.json(await excuseRun(actor, id, reason, new Date()));
});
