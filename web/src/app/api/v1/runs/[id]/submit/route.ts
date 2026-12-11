import { submitProofSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { submitProof } from "@/server/proof/submit";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req);
  return Response.json(await submitProof(user, id, await parseBody(req, submitProofSchema), new Date()));
});
