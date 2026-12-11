import { forceOutSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { forceCheckOut } from "@/server/shifts/service";

export const POST = route<{ userId: string }>(async (req, { userId }) => {
  const user = await requireUser(req);
  const { reason } = await parseBody(req, forceOutSchema);
  return Response.json(await forceCheckOut(user, userId, reason, new Date()));
});
