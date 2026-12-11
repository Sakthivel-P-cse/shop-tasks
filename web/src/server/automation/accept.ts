import type { PublicRun } from "@shop/shared";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { getRun } from "@/server/tasks/runs.service";

/** The person holding an automatic task says they will do it. Once accepted it never moves on its own. */
export async function acceptRun(actor: AuthUser, runId: string, now: Date): Promise<PublicRun> {
  const { count } = await db.taskRun.updateMany({
    where: { id: runId, assigneeId: actor.id, acceptedAt: null },
    data: { acceptedAt: now },
  });
  if (count) await audit({ actorId: actor.id, action: "RUN_ACCEPTED", target: runId });
  else if (!(await db.taskRun.findFirst({ where: { id: runId, assigneeId: actor.id }, select: { id: true } }))) {
    throw new AppError("NOT_FOUND", "Run not found");
  }
  return getRun(actor, runId);
}
