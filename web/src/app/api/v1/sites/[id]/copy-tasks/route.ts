import { z } from "zod";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { copyTasks } from "@/server/tasks/copy";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req);
  const { fromSiteId } = await parseBody(req, z.object({ fromSiteId: z.uuid() }));
  return Response.json(await copyTasks(user, fromSiteId, id, new Date()));
});
