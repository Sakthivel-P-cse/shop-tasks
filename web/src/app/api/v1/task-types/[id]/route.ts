import { taskTypeUpdateSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { updateTaskType } from "@/server/tasks/types.service";

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireUser(req, { roles: ["ADMIN"] });
  return Response.json(await updateTaskType(actor, id, await parseBody(req, taskTypeUpdateSchema)));
});
