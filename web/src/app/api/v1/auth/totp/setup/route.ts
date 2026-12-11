import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { startTotpSetup } from "@/server/auth/totp";

export const POST = route(async (req) => {
  const user = await requireUser(req, { allowIncomplete: true, roles: ["ADMIN"] });
  return Response.json(await startTotpSetup(user.id));
});
