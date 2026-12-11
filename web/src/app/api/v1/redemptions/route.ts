import { redeemSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { listRedemptions, redeem } from "@/server/ranking/rewards";

export const GET = route(async (req) => Response.json(await listRedemptions(await requireUser(req))));

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const { rewardId } = await parseBody(req, redeemSchema);
  return Response.json(await redeem(user, rewardId), { status: 201 });
});
