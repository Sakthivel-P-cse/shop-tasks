import { siteUpdateSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { getSite, updateSite } from "@/server/sites/service";

export const GET = route<{ id: string }>(async (req, { id }) =>
  Response.json(await getSite(await requireUser(req), id)),
);

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req);
  return Response.json(await updateSite(user, id, await parseBody(req, siteUpdateSchema)));
});
