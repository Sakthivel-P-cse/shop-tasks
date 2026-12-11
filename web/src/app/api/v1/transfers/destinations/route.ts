import { route } from "@/lib/http";
import { db } from "@/lib/db";
import { requireUser } from "@/server/auth/guard";

/** Other active sites, by name only: the places stock can be sent to. */
export const GET = route(async (req) => {
  const user = await requireUser(req);
  const sites = await db.site.findMany({
    where: { active: true, NOT: { id: user.siteId ?? "none" } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return Response.json(sites);
});
