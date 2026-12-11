import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { cancelTransfer } from "@/server/transfers/service";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req, { roles: ["ADMIN", "MANAGER"] });
  return Response.json(await cancelTransfer(user, id));
});
