import { AppError } from "@/lib/errors";
import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { importTasks, MAX_BYTES } from "@/server/import/service";

export const POST = route(async (req) => {
  const user = await requireUser(req, { roles: ["ADMIN"] });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) {
    throw new AppError("VALIDATION", "The file is larger than 1 MB");
  }
  return Response.json(await importTasks(user, await req.text(), new Date()));
});
