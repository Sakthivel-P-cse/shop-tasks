import { rewardActiveSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { setRewardActive } from "@/server/ranking/rewards";

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req);
  const { active } = await parseBody(req, rewardActiveSchema);
  return Response.json(await setRewardActive(user, id, active));
});
