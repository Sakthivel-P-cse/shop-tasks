import { userCreateSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { createUser, listUsers } from "@/server/users/service";

export const GET = route(async (req) => Response.json(await listUsers(await requireUser(req))));

export const POST = route(async (req) => {
  const user = await requireUser(req);
  return Response.json(await createUser(user, await parseBody(req, userCreateSchema)), { status: 201 });
});
