import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { deactivateWebhook } from "@/server/integrations/webhooks";

export const DELETE = route<{ id: string }>(async (req, { id }) => {
  await deactivateWebhook(await requireUser(req, { roles: ["ADMIN"] }), id);
  return Response.json({ ok: true });
});
