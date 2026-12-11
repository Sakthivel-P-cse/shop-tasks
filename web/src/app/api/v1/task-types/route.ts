import { taskTypeSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { createTaskType, listTaskTypes } from "@/server/tasks/types.service";

export const GET = route(async (req) => Response.json(await listTaskTypes(await requireUser(req))));

export const POST = route(async (req) => {
  const actor = await requireUser(req, { roles: ["ADMIN"] });
  return Response.json(await createTaskType(actor, await parseBody(req, taskTypeSchema)), { status: 201 });
});
