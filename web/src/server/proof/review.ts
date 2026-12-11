import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { AuthUser } from "@/server/auth/guard";
import { storage } from "@/server/storage/storage";

export async function reviewProofs(actor: AuthUser, runId: string) {
  const run = await db.taskRun.findFirst({
    where: { id: runId, siteId: actor.role === "ADMIN" ? undefined : (actor.siteId ?? "none") },
    select: { id: true },
  });
  if (!run) throw new AppError("NOT_FOUND", "Run not found");

  const [all, attempts] = await Promise.all([
    db.proof.findMany({ where: { runId }, orderBy: { createdAt: "asc" } }),
    db.proofAttempt.findMany({ where: { runId }, orderBy: { at: "asc" }, select: { id: true, reason: true, at: true, lat: true, lng: true, accuracyM: true } }),
  ]);
  // The newest proof for each step and kind: steps are sent one by one, and a redo replaces the old one.
  // Older rows stay stored, so a rejected photo cannot be sent again.
  const latest = new Map(all.map((p) => [`${p.step}:${p.kind}`, p]));
  const proofs = [...latest.values()].sort((a, b) => a.step - b.step || a.createdAt.getTime() - b.createdAt.getTime());
  return {
    proofs: await Promise.all(
      proofs.map(async (p) => ({
        id: p.id,
        step: p.step,
        kind: p.kind,
        createdAt: p.createdAt,
        photoUrl: p.photoKey ? await storage.downloadUrl(p.photoKey) : null,
        lat: p.lat,
        lng: p.lng,
        accuracyM: p.accuracyM,
        number: p.number,
        flagged: (p.results as { integrity?: string }).integrity === "UNSUPPORTED",
      })),
    ),
    attempts,
  };
}
