import { addDays, istDate, istDateTime, type Step } from "@shop/shared";
import type { TaskRepeat } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { requireAdmin } from "@/server/auth/require";
import { occursOn } from "./schedule";

/**
 * The first day the copy should run: the next one whose deadline is still ahead, so nothing is born overdue.
 * A monthly task waits for its own day of the month, so a short month does not move it.
 */
function firstDay(task: { repeat: TaskRepeat; startDate: string; deadlineTime: string }, now: Date): string {
  const today = istDate(now);
  let day = istDateTime(today, task.deadlineTime) > now ? today : addDays(today, 1);
  if (task.startDate > day) return task.startDate;
  const sameDayOfMonth = () => task.repeat !== "MONTHLY" || day.slice(8) === task.startDate.slice(8);
  while (!occursOn(task, day) || !sameDayOfMonth()) day = addDays(day, 1);
  return day;
}

/**
 * Gives a branch the repeating tasks of another, such as its opening checklist.
 * A task whose title the branch already has is skipped, and so are deliveries.
 */
export async function copyTasks(actor: AuthUser, fromSiteId: string, toSiteId: string, now: Date): Promise<{ copied: number }> {
  requireAdmin(actor);
  if (fromSiteId === toSiteId) throw new AppError("VALIDATION", "Choose two different sites");
  return db.$transaction(async (tx) => {
    // Locks the receiving site, so two copies at once cannot both add the same task.
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Site" WHERE id = ${toSiteId} AND active FOR UPDATE`;
    if (!locked.length) throw new AppError("NOT_FOUND", "Site not found");
    const have = new Set(
      (await tx.task.findMany({ where: { siteId: toSiteId, active: true }, select: { title: true } })).map((t) => t.title),
    );
    const source = await tx.task.findMany({
      where: { siteId: fromSiteId, active: true, repeat: { not: "ONCE" }, createdById: { not: null } },
      select: {
        taskTypeId: true, title: true, details: true, deadlineTime: true, repeat: true, startDate: true,
        referencePhotoKey: true, voiceNoteKey: true, expectedCode: true, assignMode: true, taskType: { select: { steps: true } },
      },
    });
    // People and places belong to the old branch, so they are not copied.
    const { count } = await tx.task.createMany({
      data: source
        .filter((t) => !have.has(t.title))
        // A delivery needs a customer phone, which belongs to the old branch's customer.
        .flatMap(({ taskType, ...t }) => (taskType.steps as Step[]).some((s) => s.proofs.includes("OTP")) ? [] : [{ ...t, startDate: firstDay(t, now), siteId: toSiteId, createdById: actor.id }]),
    });
    await audit({ actorId: actor.id, action: "TASKS_COPIED", target: toSiteId }, tx);
    return { copied: count };
  });
}
