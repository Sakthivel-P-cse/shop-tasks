import { refuseIfTransferNeedsRun } from "@/server/transfers/service";
import { REMINDER_LEAD_MIN, runReasonSchema, type PublicRun } from "@shop/shared";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { isOnLeave } from "@/server/leave/service";
import { publish } from "@/server/integrations/webhooks";
import { storage } from "@/server/storage/storage";
import { lockAssignee, OPEN_RUN_STATUSES, publicRunSelect, toPublicRun } from "./repo";

const notFound = () => new AppError("NOT_FOUND", "Run not found");
const runChanged = () => new AppError("CONFLICT", "This run is no longer available for that action");

function ownOrOpen(actor: AuthUser): Prisma.TaskRunWhereInput {
  return { OR: [{ assigneeId: actor.id }, { assigneeId: null, status: { in: OPEN_RUN_STATUSES } }] };
}

/** The customer's phone is for the person doing the delivery, and for managers and admins. */
function forViewer(actor: AuthUser, run: PublicRun): PublicRun {
  if (actor.role !== "STAFF" || run.assigneeId === actor.id) return run;
  return { ...run, task: { ...run.task, customerPhone: null } };
}

async function listRuns(actor: AuthUser, where: Prisma.TaskRunWhereInput): Promise<PublicRun[]> {
  const runs = await db.taskRun.findMany({ where, select: publicRunSelect, orderBy: [{ dueAt: "asc" }, { id: "asc" }] });
  return runs.map((run) => forViewer(actor, toPublicRun(run)));
}

export async function myRuns(actor: AuthUser, date: string, now = new Date()): Promise<PublicRun[]> {
  if (!actor.siteId) return [];
  return listRuns(actor, {
    siteId: actor.siteId,
    OR: [
      { AND: [{ date }, ownOrOpen(actor)] },
      // Due soon although it belongs to tomorrow (a deadline just after midnight).
      { assigneeId: actor.id, status: { in: OPEN_RUN_STATUSES }, date: { gt: date }, dueAt: { lte: new Date(now.getTime() + REMINDER_LEAD_MIN * 60_000) } },
      // Work left over from an earlier day (including a rejected task) stays with its owner until done.
      { assigneeId: actor.id, status: { in: OPEN_RUN_STATUSES }, date: { lt: date } },
    ],
  });
}

export async function boardRuns(actor: AuthUser, date: string): Promise<PublicRun[]> {
  if (actor.role === "ADMIN") return listRuns(actor, { date });
  if (actor.role === "MANAGER" && actor.siteId) return listRuns(actor, { date, siteId: actor.siteId });
  throw new AppError("FORBIDDEN", "You are not allowed to see the task board");
}

export async function reviewRuns(actor: AuthUser): Promise<PublicRun[]> {
  const where: Prisma.TaskRunWhereInput = { status: "SUBMITTED", assigneeId: { not: null }, NOT: { assigneeId: actor.id } };
  if (actor.role === "ADMIN") return listRuns(actor, where);
  if (actor.role === "MANAGER" && actor.siteId) {
    return listRuns(actor, { ...where, siteId: actor.siteId, assignee: { role: "STAFF", siteId: actor.siteId } });
  }
  throw new AppError("FORBIDDEN", "You are not allowed to review tasks");
}

export async function getRun(actor: AuthUser, runId: string): Promise<PublicRun> {
  if (actor.role !== "ADMIN" && !actor.siteId) throw notFound();
  const run = await db.taskRun.findFirst({
    where: {
      id: runId,
      siteId: actor.role === "ADMIN" ? undefined : actor.siteId!,
      ...(actor.role === "STAFF" ? ownOrOpen(actor) : {}),
    },
    select: publicRunSelect,
  });
  if (!run) throw notFound();
  return forViewer(actor, toPublicRun(run));
}

export async function runFiles(actor: AuthUser, runId: string) {
  if (actor.role !== "ADMIN" && !actor.siteId) throw notFound();
  const run = await db.taskRun.findFirst({
    where: {
      id: runId,
      siteId: actor.role === "ADMIN" ? undefined : actor.siteId!,
      assigneeId: actor.role === "STAFF" ? actor.id : undefined,
    },
    select: { task: { select: { referencePhotoKey: true, voiceNoteKey: true } } },
  });
  if (!run) throw notFound();
  const { referencePhotoKey, voiceNoteKey } = run.task;
  const [referencePhotoUrl, voiceNoteUrl] = await Promise.all([
    referencePhotoKey ? storage.downloadUrl(referencePhotoKey) : null,
    voiceNoteKey ? storage.downloadUrl(voiceNoteKey) : null,
  ]);
  return { referencePhotoUrl, voiceNoteUrl };
}

export async function claimRun(actor: AuthUser, runId: string): Promise<PublicRun> {
  return db.$transaction(async (tx) => {
    const person = await lockAssignee(tx, actor.id);
    if (!person?.active || !person.siteId || person.siteId !== actor.siteId) throw notFound();
    const run = await tx.taskRun.findFirst({
      where: { id: runId, siteId: person.siteId },
      select: { date: true, assigneeId: true, status: true },
    });
    if (!run) throw notFound();
    if (run.assigneeId || !OPEN_RUN_STATUSES.includes(run.status)) throw runChanged();
    if (await isOnLeave(actor.id, run.date, tx)) {
      throw new AppError("CONFLICT", "You cannot claim a task while on leave");
    }
    const { count } = await tx.taskRun.updateMany({
      where: { id: runId, assigneeId: null, status: run.status },
      data: { assigneeId: actor.id, status: run.status === "OVERDUE" ? "OVERDUE" : "IN_PROGRESS" },
    });
    if (count === 0) throw runChanged();
    await audit({ actorId: actor.id, action: "RUN_CLAIMED", target: runId }, tx);
    return toPublicRun(await tx.taskRun.findUniqueOrThrow({ where: { id: runId }, select: publicRunSelect }));
  });
}

async function completeRun(
  actor: AuthUser,
  runId: string,
  result: { status: "SUBMITTED"; submittedAt: Date } | { status: "FAILED"; reason: string },
): Promise<PublicRun> {
  const { siteId } = actor;
  if (!siteId) throw notFound();
  if (result.status === "FAILED") await refuseIfTransferNeedsRun(runId);
  return db.$transaction(async (tx) => {
    const where = { id: runId, siteId, assigneeId: actor.id };
    const run = await tx.taskRun.findFirst({ where, select: { status: true, steps: true } });
    if (!run) throw notFound();
    if (!OPEN_RUN_STATUSES.includes(run.status)) throw runChanged();
    if (result.status === "SUBMITTED" && (run.steps as PublicRun["steps"]).some(({ proofs }) =>
      proofs.some((proof) => proof !== "CHECK"),
    )) {
      throw new AppError("VALIDATION", "This task needs Phase 3 proof support");
    }
    const { count } = await tx.taskRun.updateMany({
      where: { ...where, status: { in: OPEN_RUN_STATUSES } },
      data: result.status === "SUBMITTED"
        ? { ...result, reason: null, reviewedById: null, reviewedAt: null, escalatedAt: null }
        : result,
    });
    if (count === 0) throw runChanged();
    await audit({ actorId: actor.id, action: `RUN_${result.status}`, target: runId }, tx);
    if (result.status === "SUBMITTED") {
      await publish("task.submitted", `task.submitted:${runId}:${result.submittedAt.toISOString()}`, { runId, siteId }, tx);
    }
    return toPublicRun(await tx.taskRun.findUniqueOrThrow({ where: { id: runId }, select: publicRunSelect }));
  });
}

export function submitRun(actor: AuthUser, runId: string, now: Date): Promise<PublicRun> {
  return completeRun(actor, runId, { status: "SUBMITTED", submittedAt: now });
}

export async function failRun(actor: AuthUser, runId: string, reason: string): Promise<PublicRun> {
  const parsed = runReasonSchema.safeParse(reason);
  if (!parsed.success) throw new AppError("VALIDATION", "Enter a reason up to 500 characters");
  return completeRun(actor, runId, { status: "FAILED", reason: parsed.data });
}
