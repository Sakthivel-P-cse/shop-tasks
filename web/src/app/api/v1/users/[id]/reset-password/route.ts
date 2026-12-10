import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { resetPassword } from "@/server/users/service";

export const POST = route<{ id: string }>(async (req, { id }) =>
  Response.json(await resetPassword(await requireUser(req), id)),
);
