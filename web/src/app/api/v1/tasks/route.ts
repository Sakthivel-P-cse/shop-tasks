import { taskCreateSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { createTask, listTasks } from "@/server/tasks/tasks.service";

export const GET = route(async (req) => Response.json(await listTasks(await requireUser(req))));

export const POST = route(async (req) => {
  const actor = await requireUser(req, { roles: ["ADMIN", "MANAGER"] });
  return Response.json(await createTask(actor, await parseBody(req, taskCreateSchema), new Date()), { status: 201 });
});
