import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { issueNonce } from "@/server/proof/nonce";

export const POST = route(async (req) => {
  const user = await requireUser(req);
  return Response.json({ nonce: await issueNonce(user.id, "CHECKIN", new Date()) });
});
