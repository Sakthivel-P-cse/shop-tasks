import { refuseIfReceiveRun } from "@/server/transfers/service";
import { runReasonSchema } from "@shop/shared";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import { publish } from "@/server/integrations/webhooks";
import type { AuthUser } from "@/server/auth/guard";
import { notify } from "@/server/notify/service";
import { lockAssignee, OPEN_RUN_STATUSES, publicRunSelect, toPublicRun } from "./repo";

const actions = {
  APPROVED: "RUN_APPROVED",
  PENDING: "RUN_REJECTED",
  EXCUSED: "RUN_EXCUSED",
} as const;

async function reviewRun(
  actor: AuthUser,
  runId: string,
  status: keyof typeof actions,
  now: Date,
  reason: string | null = null,
) {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "Only managers and admins can review runs");
  const parsed = runReasonSchema.nullable().safeParse(reason);
  if (!parsed.success || (status !== "APPROVED" && parsed.data === null)) {
    throw new AppError("VALIDATION", "Enter a reason up to 500 characters");
  }

  // Sending back or excusing a stock count would leave the transfer impossible to receive.
  if (status !== "APPROVED") await refuseIfReceiveRun(runId);

  return db.$transaction(async (tx) => {
    const run = await tx.taskRun.findUnique({ where: { id: runId }, select: publicRunSelect });
    const notFound = new AppError("NOT_FOUND", "Run not found");
    if (!run || (actor.role === "MANAGER" && run.siteId !== actor.siteId)) throw notFound;
    if (run.assigneeId === actor.id) throw new AppError("FORBIDDEN", "You cannot review your own run");
    // A run nobody holds (for example after leave) can still be excused by the site manager.
    if (actor.role === "MANAGER" && !(status === "EXCUSED" && !run.assigneeId)) {
      const assignee = run.assigneeId ? await lockAssignee(tx, run.assigneeId) : null;
      if (assignee?.role !== "STAFF" || assignee.siteId !== run.siteId) throw notFound;
    }

    const allowed = status === "EXCUSED" ? [...OPEN_RUN_STATUSES, "FAILED", "SUBMITTED"] : ["SUBMITTED"];
    if (!allowed.includes(run.status)) throw new AppError("CONFLICT", "This run cannot be reviewed in its current status");

    // A rejected delivery is done again from the start: a new code, a new count of attempts, no old cash flag.
    if (status === "PENDING") await tx.deliveryOtp.deleteMany({ where: { runId } });
    const [updated] = await tx.taskRun.updateManyAndReturn({
      where: { id: runId, siteId: run.siteId, assigneeId: run.assigneeId, status: run.status, submittedAt: run.submittedAt },
      data: {
        status,
        reviewedById: actor.id,
        reviewedAt: now,
        reason: parsed.data,
        ...(status === "PENDING" && {
          submittedAt: null,
          escalatedAt: null,
          stepsDone: 0,
          flagReason: null,
          rejectedById: actor.id,
          rejectedAt: now,
        }),
      },
      select: publicRunSelect,
    });
    if (!updated) throw new AppError("CONFLICT", "This run changed while it was being reviewed");

    if (status === "PENDING" && run.assigneeId) {
      await notify(run.assigneeId, {
        kind: actions.PENDING,
        title: "Task needs another submission",
        body: parsed.data ?? "Review the task and submit it again.",
        runId,
        dedupeKey: `run-rejected:${runId}:${run.submittedAt?.toISOString() ?? now.toISOString()}`,
      }, tx);
    }
    await audit({ actorId: actor.id, action: actions[status], target: runId }, tx);
    if (status === "APPROVED") {
      await publish("task.approved", `task.approved:${runId}:${run.submittedAt?.toISOString()}`, { runId, siteId: run.siteId }, tx);
    }
    return toPublicRun(updated);
  });
}

export async function approveRuns(
  actor: AuthUser,
  runIds: string[],
  now: Date,
): Promise<{ approved: string[]; skipped: { id: string; reason: string }[] }> {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "Only managers and admins can review runs");
  const ids = [...new Set(runIds)];
  const approved: string[] = [];
  const skipped: { id: string; reason: string }[] = [];
  for (const id of ids) {
    try {
      await reviewRun(actor, id, "APPROVED", now);
      approved.push(id);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      const scopeError = error.code === "FORBIDDEN" || error.code === "NOT_FOUND";
      if (error.code !== "CONFLICT" && !(ids.length > 1 && scopeError)) throw error;
      skipped.push({ id, reason: error.code });
    }
  }
  return { approved, skipped };
}

export function rejectRun(actor: AuthUser, runId: string, reason: string, now: Date) {
  return reviewRun(actor, runId, "PENDING", now, reason);
}

export function excuseRun(actor: AuthUser, runId: string, reason: string, now: Date) {
  return reviewRun(actor, runId, "EXCUSED", now, reason);
}
