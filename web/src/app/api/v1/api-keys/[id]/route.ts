import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { revokeApiKey } from "@/server/integrations/api-keys";

export const DELETE = route<{ id: string }>(async (req, { id }) => {
  await revokeApiKey(await requireUser(req, { roles: ["ADMIN"] }), id, new Date());
  return Response.json({ ok: true });
});
