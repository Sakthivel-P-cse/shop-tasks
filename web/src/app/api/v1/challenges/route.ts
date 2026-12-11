import { challengeSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { createChallenge, listChallenges } from "@/server/ranking/challenge";

export const GET = route(async (req) => {
  await requireUser(req);
  return Response.json(await listChallenges());
});

export const POST = route(async (req) => {
  const user = await requireUser(req);
  return Response.json(await createChallenge(user, await parseBody(req, challengeSchema)), { status: 201 });
});
