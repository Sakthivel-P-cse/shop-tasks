import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { issueNonce } from "@/server/proof/nonce";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req);
  const run = await db.taskRun.findFirst({ where: { id, assigneeId: user.id }, select: { id: true } });
  if (!run) throw new AppError("NOT_FOUND", "Run not found");
  return Response.json({ nonce: await issueNonce(user.id, id, new Date()) });
});
