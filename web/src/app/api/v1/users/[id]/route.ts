import { userUpdateSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { getUser, updateUser } from "@/server/users/service";

export const GET = route<{ id: string }>(async (req, { id }) =>
  Response.json(await getUser(await requireUser(req), id)),
);

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req);
  return Response.json(await updateUser(user, id, await parseBody(req, userUpdateSchema)));
});
