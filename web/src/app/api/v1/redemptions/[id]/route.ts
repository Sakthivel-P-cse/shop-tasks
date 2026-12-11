import { redemptionDecisionSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { decideRedemption } from "@/server/ranking/rewards";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req);
  const { approve } = await parseBody(req, redemptionDecisionSchema);
  return Response.json(await decideRedemption(user, id, approve));
});
