import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { markReviewed } from "@/server/billing/import";

export const POST = route<{ id: string }>(async (req, { id }) => {
  await markReviewed(await requireUser(req, { roles: ["ADMIN"] }), id, new Date());
  return Response.json({ ok: true });
});
