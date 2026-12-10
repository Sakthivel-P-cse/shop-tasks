import { totpConfirmSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { confirmTotp } from "@/server/auth/totp";

export const POST = route(async (req) => {
  const user = await requireUser(req, { allowIncomplete: true, roles: ["ADMIN"] });
  const { code } = await parseBody(req, totpConfirmSchema);
  await confirmTotp(user.id, code, new Date());
  return Response.json({ ok: true });
});
