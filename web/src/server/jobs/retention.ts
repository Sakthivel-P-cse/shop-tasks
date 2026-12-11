import { addDays, istDate } from "@shop/shared";
import { db } from "@/lib/db";
import { storage } from "@/server/storage/storage";

const KEEP_DAYS = 90;
const POSITION_KEEP_DAYS = 7;

/** Deletes one stored file. A failure leaves the key in place, so the next run tries again. */
async function remove(key: string): Promise<boolean> {
  try {
    await storage.delete(key);
    return true;
  } catch {
    return false;
  }
}

/**
 * Proof photos go after 90 days; the record and the photo's fingerprint stay.
 * Voice notes and reference photos go only for finished one-off tasks, because a daily task keeps using its own.
 */
export async function deleteOldFiles(now: Date): Promise<void> {
  await db.position.deleteMany({ where: { at: { lt: new Date(now.getTime() - POSITION_KEEP_DAYS * 86_400_000) } } });
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 86_400_000);
  const proofs = await db.proof.findMany({
    where: { photoKey: { not: null }, createdAt: { lt: cutoff } },
    select: { id: true, photoKey: true },
    take: 500,
  });
  for (const { id, photoKey } of proofs) {
    if (photoKey && (await remove(photoKey))) await db.proof.update({ where: { id }, data: { photoKey: null } });
  }

  const oldDate = addDays(istDate(now), -KEEP_DAYS);
  const tasks = await db.task.findMany({
    where: { repeat: "ONCE", startDate: { lt: oldDate }, OR: [{ voiceNoteKey: { not: null } }, { referencePhotoKey: { not: null } }] },
    select: { id: true, voiceNoteKey: true, referencePhotoKey: true },
    take: 500,
  });
  for (const task of tasks) {
    const voice = task.voiceNoteKey ? await remove(task.voiceNoteKey) : false;
    const reference = task.referencePhotoKey ? await remove(task.referencePhotoKey) : false;
    await db.task.update({
      where: { id: task.id },
      data: { voiceNoteKey: voice ? null : undefined, referencePhotoKey: reference ? null : undefined },
    });
  }
}
