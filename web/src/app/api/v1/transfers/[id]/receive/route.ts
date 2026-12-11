import { transferReceiveSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { receiveTransfer } from "@/server/transfers/service";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req, { roles: ["MANAGER", "STAFF"] });
  const body = await parseBody(req, transferReceiveSchema);
  return Response.json(await receiveTransfer(user, id, body.items, new Date()));
});
