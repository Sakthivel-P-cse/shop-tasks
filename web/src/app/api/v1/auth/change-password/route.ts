import { changePasswordSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { changePassword } from "@/server/auth/account";
import { requireUser } from "@/server/auth/guard";

export const POST = route(async (req) => {
  const user = await requireUser(req, { allowIncomplete: true });
  const input = await parseBody(req, changePasswordSchema);
  await changePassword(user, input.currentPassword, input.newPassword, new Date());
  return Response.json({ ok: true });
});
