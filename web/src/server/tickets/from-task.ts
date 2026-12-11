import { refuseIfTransferNeedsRun } from "@/server/transfers/service";
import { disputeSchema, problemSchema, type PublicTicket } from "@shop/shared";
import type { z } from "zod";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { OPEN_RUN_STATUSES } from "@/server/tasks/repo";
import { openTicket } from "./service";

async function ownRun(actor: AuthUser, runId: string) {
  const run = await db.taskRun.findFirst({
    where: { id: runId, assigneeId: actor.id, siteId: actor.siteId ?? "none" },
    include: { task: { select: { title: true } } },
  });
  if (!run) throw new AppError("NOT_FOUND", "Run not found");
  return run;
}

/** "I can't do this": the task is marked failed with a reason and a ticket is raised, together. */
export async function reportProblem(
  actor: AuthUser,
  runId: string,
  input: z.input<typeof problemSchema>,
  now: Date,
): Promise<PublicTicket> {
  const data = problemSchema.parse(input);
  const run = await ownRun(actor, runId);
  await refuseIfTransferNeedsRun(runId);
  return db.$transaction(async (tx) => {
    const { count } = await tx.taskRun.updateMany({
      where: { id: runId, assigneeId: actor.id, status: { in: OPEN_RUN_STATUSES } },
      data: { status: "FAILED", reason: data.description.slice(0, 500) },
    });
    if (!count) throw new AppError("CONFLICT", "This task is already finished");
    await audit({ actorId: actor.id, action: "RUN_FAILED", target: runId }, tx);
    return openTicket(tx, {
      ...data,
      description: `${run.task.title}: ${data.description}`,
      siteId: run.siteId,
      raisedById: actor.id,
      runId,
    }, now);
  });
}

export async function disputeRejection(actor: AuthUser, runId: string, text: string, now: Date): Promise<PublicTicket> {
  const { description } = disputeSchema.parse({ description: text });
  const run = await ownRun(actor, runId);
  // Only while it is still waiting to be redone; once sent again the rejection is history.
  if (!run.rejectedById || !OPEN_RUN_STATUSES.includes(run.status)) {
    throw new AppError("CONFLICT", "This task is not rejected");
  }
  return db.$transaction(async (tx) => {
    // Lock the run so two taps cannot open two disputes.
    await tx.$queryRaw`SELECT id FROM "TaskRun" WHERE id = ${runId} FOR NO KEY UPDATE`;
    const open = await tx.ticket.findFirst({
      where: { runId, category: "TASK_DISPUTE", status: { notIn: ["CLOSED", "RESOLVED"] } },
    });
    if (open) throw new AppError("CONFLICT", "There is already an open dispute for this task");
    return openTicket(tx, {
      category: "TASK_DISPUTE",
      priority: "MEDIUM",
      description: `${run.task.title}: ${description}`,
      siteId: run.siteId,
      raisedById: actor.id,
      runId,
    }, now, [run.rejectedById!]);
  });
}
