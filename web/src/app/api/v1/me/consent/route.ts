import { route } from "@/lib/http";
import { giveConsent } from "@/server/auth/account";
import { requireUser } from "@/server/auth/guard";

export const POST = route(async (req) => {
  await giveConsent(await requireUser(req, { allowIncomplete: true }), new Date());
  return Response.json({ ok: true });
});
