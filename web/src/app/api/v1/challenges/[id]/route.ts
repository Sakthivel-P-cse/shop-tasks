import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { challengeStandings } from "@/server/ranking/challenge";

export const GET = route<{ id: string }>(async (req, { id }) => {
  await requireUser(req);
  return Response.json(await challengeStandings(id));
});
