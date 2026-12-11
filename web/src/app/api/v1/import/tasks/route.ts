import { readText, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { importTasks, MAX_BYTES } from "@/server/import/service";

export const POST = route(async (req) => {
  const user = await requireUser(req, { roles: ["ADMIN"] });
  return Response.json(await importTasks(user, await readText(req, MAX_BYTES), new Date()));
});
