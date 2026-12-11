import { transferCreateSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { createTransfer, listTransfers } from "@/server/transfers/service";

export const GET = route(async (req) => Response.json(await listTransfers(await requireUser(req))));

export const POST = route(async (req) => {
  const user = await requireUser(req, { roles: ["MANAGER", "STAFF"] });
  const transfer = await createTransfer(user, await parseBody(req, transferCreateSchema), new Date());
  return Response.json({ id: transfer.id, dispatchRunId: transfer.dispatchRunId }, { status: 201 });
});
