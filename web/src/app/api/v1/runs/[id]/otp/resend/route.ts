import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { resendDeliveryOtp } from "@/server/delivery/otp";
import { getRun } from "@/server/tasks/runs.service";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req);
  await resendDeliveryOtp(user, id, new Date());
  return Response.json(await getRun(user, id));
});
