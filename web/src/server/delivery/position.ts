import type { Position } from "@shop/shared";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { AuthUser } from "@/server/auth/guard";

/** Stores one point. Only the assignee, while the run is in progress, for a task type that tracks location. */
export async function postPosition(actor: AuthUser, runId: string, point: Position, now: Date): Promise<void> {
  const run = actor.siteId
    ? await db.taskRun.findFirst({
        where: { id: runId, siteId: actor.siteId, assigneeId: actor.id },
        select: { status: true, task: { select: { taskType: { select: { trackLocation: true } } } } },
      })
    : null;
  if (!run) throw new AppError("NOT_FOUND", "Run not found");
  if (!run.task.taskType.trackLocation) throw new AppError("VALIDATION", "This task does not track location");
  if (run.status !== "IN_PROGRESS") throw new AppError("CONFLICT", "Location is shared only while the delivery is in progress");
  await db.position.create({ data: { runId, ...point, at: now } });
}

/** The latest point, for managers of the run's site and admins. */
export async function latestPosition(actor: AuthUser, runId: string) {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "You are not allowed to see live positions");
  const run = await db.taskRun.findFirst({
    where: { id: runId, ...(actor.role === "ADMIN" ? {} : { siteId: actor.siteId ?? "none" }) },
    select: { id: true },
  });
  if (!run) throw new AppError("NOT_FOUND", "Run not found");
  return db.position.findFirst({
    where: { runId },
    orderBy: { at: "desc" },
    select: { lat: true, lng: true, accuracyM: true, at: true },
  });
}
