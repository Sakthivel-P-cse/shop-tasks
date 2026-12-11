import type { Evidence, PublicRun, SubmitProof } from "@shop/shared";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { isPrismaError } from "@/lib/prisma-errors";
import { audit } from "@/server/audit";
import { publish } from "@/server/integrations/webhooks";
import type { AuthUser } from "@/server/auth/guard";
import { storage } from "@/server/storage/storage";
import { OPEN_RUN_STATUSES, publicRunSelect, toPublicRun } from "@/server/tasks/repo";
import { checkers } from "./checkers";
import type { ProofContext, StoredProof } from "./checker";
import { type IntegrityVerifier, unconfiguredVerifier } from "./integrity";
import { consumeNonce } from "./nonce";

const notFound = () => new AppError("NOT_FOUND", "Run not found");
const runChanged = () => new AppError("CONFLICT", "This run is no longer available for that action");

export interface SubmitDeps {
  integrityRequired?: boolean;
  verifier?: IntegrityVerifier;
}

interface Failure {
  step: number;
  kind: string;
  reason: string;
}

const key = (step: number, kind: string) => `${step}:${kind}`;

/** Every proof the task asks for, and nothing else, must be present exactly once. */
function matchEvidence(steps: PublicRun["steps"], evidence: Evidence[]): Map<string, Evidence> {
  const wanted = new Set(steps.flatMap((s, i) => s.proofs.filter((p) => p !== "CHECK").map((p) => key(i, p))));
  const given = new Map<string, Evidence>();
  for (const e of evidence) {
    const k = key(e.step, e.kind);
    if (!wanted.has(k) || given.has(k)) throw new AppError("VALIDATION", `Unexpected proof: ${e.kind} for step ${e.step + 1}`);
    given.set(k, e);
  }
  const missing = [...wanted].filter((k) => !given.has(k));
  if (missing.length) throw new AppError("VALIDATION", `Missing proof: ${missing.map((m) => m.split(":")[1]).join(", ")}`);
  return given;
}

export async function submitProof(
  actor: AuthUser,
  runId: string,
  input: SubmitProof,
  now: Date,
  deps: SubmitDeps = {},
): Promise<PublicRun> {
  if (!actor.siteId) throw notFound();
  const run = await db.taskRun.findFirst({
    where: { id: runId, siteId: actor.siteId, assigneeId: actor.id },
    select: {
      id: true,
      siteId: true,
      status: true,
      steps: true,
      site: { select: { lat: true, lng: true, radiusM: true } },
      task: { select: { targetLat: true, targetLng: true } },
    },
  });
  if (!run) throw notFound();

  // A send we have already stored: answer again, change nothing.
  const earlier = await db.submission.findUnique({ where: { id: input.submissionId } });
  if (earlier) {
    if (earlier.userId !== actor.id || earlier.runId !== runId) throw notFound();
    return toPublicRun(await db.taskRun.findUniqueOrThrow({ where: { id: runId }, select: publicRunSelect }));
  }
  if (!OPEN_RUN_STATUSES.includes(run.status)) throw runChanged();

  const steps = run.steps as PublicRun["steps"];
  if (steps.some((s) => s.proofs.includes("OTP"))) {
    throw new AppError("VALIDATION", "This task needs delivery proof, which is not available yet");
  }
  const given = matchEvidence(steps, input.evidence);
  const needsNonce = [...given.values()].some((e) => checkers[e.kind]?.needsNonce);

  let integrity: "OK" | "UNSUPPORTED" | null = null;
  if (needsNonce) {
    if (!input.nonce || !(await consumeNonce(input.nonce, actor.id, runId, now))) {
      throw new AppError("FORBIDDEN", "The one-time code is missing, used or too old. Try again");
    }
    if (deps.integrityRequired ?? env.INTEGRITY_REQUIRED) integrity = await requireGenuineApp(input, deps.verifier);
  }

  const ctx: ProofContext = {
    actor,
    run,
    now,
    storage,
    isPhotoUsed: async (hash) => (await db.proof.findUnique({ where: { photoHash: hash } })) !== null,
  };
  const failures: Failure[] = [];
  const stored: { evidence: Evidence; record: StoredProof }[] = [];
  const seenHashes = new Set<string>();
  for (const e of given.values()) {
    const checker = checkers[e.kind];
    if (!checker) {
      failures.push({ step: e.step, kind: e.kind, reason: "This proof is not supported yet" });
      continue;
    }
    const result = await checker.check(e, ctx);
    if (!result.ok) failures.push({ step: e.step, kind: e.kind, reason: result.reason });
    else if (result.record.photoHash && seenHashes.has(result.record.photoHash)) {
      failures.push({ step: e.step, kind: e.kind, reason: "The same photo was sent twice" });
    } else {
      if (result.record.photoHash) seenHashes.add(result.record.photoHash);
      stored.push({ evidence: e, record: result.record });
    }
  }

  if (failures.length) {
    const where = [...given.values()].find((e) => e.location)?.location;
    await db.proofAttempt.createMany({
      data: failures.map((f) => ({
        runId,
        userId: actor.id,
        reason: `${f.kind}: ${f.reason}`,
        lat: where?.lat,
        lng: where?.lng,
        accuracyM: where?.accuracyM,
      })),
    });
    throw new AppError("VALIDATION", failures[0].reason, failures);
  }

  try {
    return await db.$transaction(async (tx) => {
      await tx.submission.create({ data: { id: input.submissionId, runId, userId: actor.id } });
      for (const { evidence, record } of stored) {
        await tx.proof.create({
          data: {
            runId,
            submissionId: input.submissionId,
            step: evidence.step,
            kind: evidence.kind,
            ...record,
            results: integrity === "UNSUPPORTED" ? { integrity } : {},
          },
        });
      }
      const { count } = await tx.taskRun.updateMany({
        where: { id: runId, assigneeId: actor.id, status: { in: OPEN_RUN_STATUSES } },
        data: { status: "SUBMITTED", submittedAt: now, reason: null, reviewedById: null, reviewedAt: null, escalatedAt: null },
      });
      if (count === 0) throw runChanged();
      await audit({ actorId: actor.id, action: "RUN_SUBMITTED", target: runId }, tx);
      await publish("task.submitted", `task.submitted:${input.submissionId}`, { runId, siteId: run.siteId }, tx);
      return toPublicRun(await tx.taskRun.findUniqueOrThrow({ where: { id: runId }, select: publicRunSelect }));
    });
  } catch (e) {
    if (isPrismaError(e, "P2002")) {
      // Same send arrived twice at once, or a photo was used meanwhile.
      const winner = await db.submission.findUnique({ where: { id: input.submissionId } });
      if (winner?.userId === actor.id && winner.runId === runId) {
        return toPublicRun(await db.taskRun.findUniqueOrThrow({ where: { id: runId }, select: publicRunSelect }));
      }
      throw new AppError("VALIDATION", "This photo was already used. Take a new one");
    }
    throw e;
  }
}

async function requireGenuineApp(
  input: SubmitProof,
  verifier: IntegrityVerifier = unconfiguredVerifier,
): Promise<"OK" | "UNSUPPORTED"> {
  const level = input.integrityToken ? await verifier.verify(input.integrityToken, input.nonce ?? "") : "FAILED";
  if (level === "FAILED") throw new AppError("FORBIDDEN", "This phone or app could not be verified");
  return level;
}
