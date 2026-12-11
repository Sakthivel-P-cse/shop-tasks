import type { Step } from "@shop/shared";
import sharp from "sharp";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { storage } from "@/server/storage/storage";
import type { StoredProof } from "./checker";
import { distanceM } from "./location";

// Signs of cheating. They never block a submit: they are shown to whoever reviews the task.

const MAX_SPEED_MS = 120 / 3.6;
const MIN_TRIP_M = 1000;
const MIN_DELIVERY_MS = 60_000;
const DARK_MEAN = 25;
const FLAT_STDEV = 5;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/** A covered lens or a black frame: very dark, or one flat colour. */
export async function isBlankPhoto(bytes: Buffer): Promise<boolean> {
  try {
    const { channels } = await sharp(bytes).stats();
    const colours = channels.slice(0, 3);
    const mean = colours.reduce((sum, c) => sum + c.mean, 0) / colours.length;
    return mean < DARK_MEAN || colours.every((c) => c.stdev < FLAT_STDEV);
  } catch {
    return false;
  }
}

async function impossibleTravel(userId: string, record: StoredProof, now: Date): Promise<string | null> {
  const { lat, lng, accuracyM } = record;
  if (lat == null || lng == null) return null;
  const last = await db.proof.findFirst({
    where: { lat: { not: null }, lng: { not: null }, createdAt: { lte: now }, submission: { userId } },
    orderBy: { createdAt: "desc" },
    select: { lat: true, lng: true, accuracyM: true, createdAt: true },
  });
  if (!last) return null;
  // Both readings are given the benefit of their own inaccuracy.
  const metres = distanceM({ lat, lng }, { lat: last.lat!, lng: last.lng! }) - (accuracyM ?? 0) - (last.accuracyM ?? 0);
  const seconds = Math.max(1, (now.getTime() - last.createdAt.getTime()) / 1000);
  if (metres < MIN_TRIP_M || metres / seconds <= MAX_SPEED_MS) return null;
  return `Impossible travel: ${(metres / 1000).toFixed(1)} km in ${Math.ceil(seconds / 60)} min`;
}

async function rushedDelivery(userId: string, run: { id: string; steps: Step[] }, step: number, now: Date): Promise<string | null> {
  if (step === 0 || !run.steps[step]?.proofs.includes("OTP")) return null;
  const before = await db.submission.findFirst({ where: { runId: run.id, userId }, orderBy: { createdAt: "desc" } });
  if (!before) return null;
  const ms = now.getTime() - before.createdAt.getTime();
  return ms < MIN_DELIVERY_MS ? `Delivered ${Math.round(ms / 1000)} seconds after pick-up` : null;
}

/** What looks wrong about this send. A check that breaks is skipped: honest work is never refused over a flag. */
export async function suspicions(
  userId: string,
  run: { id: string; steps: Step[] },
  step: number,
  proofs: StoredProof[],
  now: Date,
): Promise<string[]> {
  try {
    const found = [await rushedDelivery(userId, run, step, now)];
    for (const proof of proofs) {
      found.push(await impossibleTravel(userId, proof, now));
      if (proof.photoKey && (await isBlankPhoto(await storage.read(proof.photoKey, MAX_PHOTO_BYTES)))) {
        found.push("Photo is dark or blank");
      }
    }
    return [...new Set(found.filter((f): f is string => f !== null))];
  } catch {
    return [];
  }
}

/** Adds to a run's flags without wiping the ones already there. Call inside the transaction that holds the run. */
export async function addFlags(tx: Prisma.TransactionClient, runId: string, flags: string[]): Promise<void> {
  if (!flags.length) return;
  const { flagReason } = await tx.taskRun.findUniqueOrThrow({ where: { id: runId }, select: { flagReason: true } });
  await tx.taskRun.update({ where: { id: runId }, data: { flagReason: [flagReason, ...flags].filter(Boolean).join("; ") } });
}
