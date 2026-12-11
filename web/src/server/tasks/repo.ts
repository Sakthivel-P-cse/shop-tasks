import type { PublicRun } from "@shop/shared";
import type { Prisma, RunStatus } from "@/generated/prisma/client";

export const OPEN_RUN_STATUSES: RunStatus[] = ["PENDING", "IN_PROGRESS", "OVERDUE"];

export async function lockAssignee(tx: Prisma.TransactionClient, userId: string) {
  // Serialize assignment changes while allowing foreign-key checks on the user.
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
  return tx.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, role: true, siteId: true, active: true },
  });
}

export const publicRunSelect = {
  id: true,
  taskId: true,
  date: true,
  siteId: true,
  assigneeId: true,
  steps: true,
  stepsDone: true,
  flagReason: true,
  acceptedAt: true,
  dueAt: true,
  status: true,
  submittedAt: true,
  reviewedAt: true,
  reason: true,
  site: { select: { id: true, name: true } },
  assignee: { select: { id: true, name: true, phone: true, siteId: true } },
  task: {
    select: {
      id: true,
      title: true,
      details: true,
      referencePhotoKey: true,
      voiceNoteKey: true,
      address: true,
      cashDue: true,
      customerPhone: true,
      assignMode: true,
      createdById: true,
    },
  },
} satisfies Prisma.TaskRunSelect;

export function toPublicRun(run: Prisma.TaskRunGetPayload<{ select: typeof publicRunSelect }>): PublicRun {
  const { referencePhotoKey, voiceNoteKey, assignMode, createdById, ...task } = run.task;
  const { assignee, acceptedAt, ...rest } = run;
  return {
    ...rest,
    steps: run.steps as PublicRun["steps"],
    dueAt: run.dueAt.toISOString(),
    submittedAt: run.submittedAt?.toISOString() ?? null,
    reviewedAt: run.reviewedAt?.toISOString() ?? null,
    needsAccept: assignMode === "AUTO" && run.assigneeId !== null && acceptedAt === null,
    assignee: assignee?.siteId === run.siteId ? { id: assignee.id, name: assignee.name, phone: assignee.phone } : null,
    task: {
      ...task,
      hasReferencePhoto: referencePhotoKey !== null,
      hasVoiceNote: voiceNoteKey !== null,
      automatic: createdById === null,
    },
  };
}
