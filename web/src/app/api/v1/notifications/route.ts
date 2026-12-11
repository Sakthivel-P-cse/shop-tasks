import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { listNotifications } from "@/server/notify/service";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  return Response.json(await listNotifications(user.id), { headers: { "cache-control": "no-store" } });
});
