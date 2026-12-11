import { siteSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { createSite, listSites } from "@/server/sites/service";

export const GET = route(async (req) => Response.json(await listSites(await requireUser(req))));

export const POST = route(async (req) => {
  const user = await requireUser(req);
  return Response.json(await createSite(user, await parseBody(req, siteSchema)), { status: 201 });
});
