import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { clearedCookieResponse } from "@/server/auth/respond";
import { logout } from "@/server/auth/sessions";

export const POST = route(async (req) => {
  const user = await requireUser(req, { allowIncomplete: true });
  await logout(user.sessionId);
  return clearedCookieResponse();
});
