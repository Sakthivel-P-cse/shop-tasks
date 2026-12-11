import { route } from "@/lib/http";
import { requireApiKey } from "@/server/integrations/api-keys";
import { listUsersForApi } from "@/server/integrations/ext";

export const GET = route(async (req) => {
  await requireApiKey(req, "users:read");
  return Response.json({ users: await listUsersForApi() });
});
