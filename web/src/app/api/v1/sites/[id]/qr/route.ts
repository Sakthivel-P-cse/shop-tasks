import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { siteQrCode } from "@/server/proof/site-qr";
import { getSite } from "@/server/sites/service";

/** The current shop code, for the screen kept at the site. Admin and manager only. */
export const GET = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req, { roles: ["ADMIN", "MANAGER"] });
  const site = await getSite(user, id);
  return Response.json({ code: siteQrCode(site.id, new Date()), expiresInSeconds: 30 - (Math.floor(Date.now() / 1000) % 30) });
});
