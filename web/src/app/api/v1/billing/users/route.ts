import { billingMapSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { mapBillingUser } from "@/server/billing/import";

export const POST = route(async (req) => {
  const user = await requireUser(req, { roles: ["ADMIN"] });
  const { billingUserId, userId } = await parseBody(req, billingMapSchema);
  await mapBillingUser(user, billingUserId, userId);
  return Response.json({ ok: true });
});
