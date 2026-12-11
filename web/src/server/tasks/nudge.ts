import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { notify } from "@/server/notify/service";
import { OPEN_RUN_STATUSES } from "./repo";

const GAP_MS = 5 * 60 * 1000;

/** A manager pokes the person doing an unfinished task. */
export async function nudge(actor: AuthUser, runId: string, now: Date): Promise<void> {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "You are not allowed to do this");
  await db.$transaction(async (tx) => {
    // Lock the run so two taps at once cannot both get through.
    await tx.$queryRaw`SELECT id FROM "TaskRun" WHERE id = ${runId} FOR NO KEY UPDATE`;
    const run = await tx.taskRun.findFirst({
      where: { id: runId, siteId: actor.role === "ADMIN" ? undefined : (actor.siteId ?? "none") },
      include: { task: { select: { title: true } } },
    });
    if (!run) throw new AppError("NOT_FOUND", "Run not found");
    if (!run.assigneeId || !OPEN_RUN_STATUSES.includes(run.status)) {
      throw new AppError("CONFLICT", "There is nobody to remind about this task");
    }
    const recent = await tx.notification.findFirst({
      where: { runId, kind: "NUDGE", createdAt: { gt: new Date(now.getTime() - GAP_MS) } },
      select: { id: true },
    });
    if (recent) throw new AppError("RATE_LIMITED", "Already reminded. Wait 5 minutes");
    await notify(run.assigneeId, {
      kind: "NUDGE",
      title: "Reminder from your manager",
      body: `Please finish: ${run.task.title}`,
      runId,
      dedupeKey: `nudge:${runId}:${now.getTime()}`,
      createdAt: now,
    }, tx);
    await audit({ actorId: actor.id, action: "RUN_NUDGED", target: runId }, tx);
  });
}
