import { spotCheckSettingSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { saveSpotCheck } from "@/server/automation/spot-check";

export const PUT = route<{ siteId: string }>(async (req, { siteId }) => {
  const user = await requireUser(req);
  await saveSpotCheck(user, siteId, await parseBody(req, spotCheckSettingSchema));
  return Response.json({ ok: true });
});
