import { z } from "zod";
import { db } from "@/lib/db";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";

const schema = z.object({ token: z.string().regex(/^Expo(nent)?PushToken\[[^\]]+\]$/, "Not a push token") });

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const { token } = await parseBody(req, schema);
  // One phone, one owner: whoever used this phone before stops receiving on it.
  await db.$transaction([
    db.device.updateMany({ where: { pushToken: token, userId: { not: user.id } }, data: { pushToken: null } }),
    db.device.updateMany({ where: { userId: user.id }, data: { pushToken: token } }),
  ]);
  return Response.json({ ok: true });
});
