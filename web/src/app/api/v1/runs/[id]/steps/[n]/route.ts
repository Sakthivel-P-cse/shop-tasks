import { submitStepSchema } from "@shop/shared";
import { AppError } from "@/lib/errors";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { submitStep } from "@/server/proof/submit";

export const POST = route<{ id: string; n: string }>(async (req, { id, n }) => {
  const user = await requireUser(req);
  const index = Number(n);
  if (!Number.isInteger(index) || index < 0 || index > 9) throw new AppError("VALIDATION", "Step number is not valid");
  return Response.json(await submitStep(user, id, index, await parseBody(req, submitStepSchema), new Date()));
});
