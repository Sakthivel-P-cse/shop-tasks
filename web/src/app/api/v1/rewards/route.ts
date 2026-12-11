import { rewardSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { createReward, listRewards } from "@/server/ranking/rewards";

export const GET = route(async (req) => Response.json(await listRewards(await requireUser(req))));

export const POST = route(async (req) => {
  const user = await requireUser(req);
  return Response.json(await createReward(user, await parseBody(req, rewardSchema)), { status: 201 });
});
