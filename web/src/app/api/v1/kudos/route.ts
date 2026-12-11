import { kudosSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { giveKudos } from "@/server/ranking/kudos";

export const POST = route(async (req) => {
  const user = await requireUser(req);
  return Response.json(await giveKudos(user, await parseBody(req, kudosSchema), new Date()), { status: 201 });
});
