import { checkInSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { checkIn } from "@/server/shifts/service";

export const POST = route(async (req) => {
  const user = await requireUser(req);
  return Response.json(await checkIn(user, await parseBody(req, checkInSchema), new Date()));
});
