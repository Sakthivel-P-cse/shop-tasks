import { rankingQuerySchema } from "@shop/shared";
import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { rankingsFor } from "@/server/ranking/rankings";

export const GET = route(async (req) => {
  await requireUser(req);
  const query = rankingQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  return Response.json(await rankingsFor(query, new Date()));
});
