import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { requireAdmin } from "@/server/auth/require";

/**
 * Gives a branch the repeating tasks of another, such as its opening checklist.
 * A task whose title the branch already has is skipped.
 */
export async function copyTasks(actor: AuthUser, fromSiteId: string, toSiteId: string): Promise<{ copied: number }> {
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
        referencePhotoKey: true, voiceNoteKey: true, expectedCode: true, assignMode: true,
      },
    });
    // People and places belong to the old branch, so they are not copied.
    const { count } = await tx.task.createMany({
      data: source.filter((t) => !have.has(t.title)).map((t) => ({ ...t, siteId: toSiteId, createdById: actor.id })),
    });
    await audit({ actorId: actor.id, action: "TASKS_COPIED", target: toSiteId }, tx);
    return { copied: count };
  });
}
