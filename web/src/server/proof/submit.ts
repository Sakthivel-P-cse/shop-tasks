import type { Evidence, PublicRun, Step, SubmitProof, SubmitStep } from "@shop/shared";
import type { RunStatus } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { isPrismaError } from "@/lib/prisma-errors";
import { audit } from "@/server/audit";
import { publish } from "@/server/integrations/webhooks";
import type { AuthUser } from "@/server/auth/guard";
import { sendDeliveryOtp, settleDeliveryStep } from "@/server/delivery/otp";
import { type SmsSender } from "@/server/notify/sms";
import { onRunSubmitted } from "@/server/transfers/service";
import { storage } from "@/server/storage/storage";
import { OPEN_RUN_STATUSES, publicRunSelect, toPublicRun } from "@/server/tasks/repo";
import { checkers } from "./checkers";
import type { ProofContext, StoredProof } from "./checker";
import { type IntegrityVerifier, unconfiguredVerifier } from "./integrity";
import { consumeNonce } from "./nonce";
import { addFlags, suspicions } from "./suspicion";

const notFound = () => new AppError("NOT_FOUND", "Run not found");
const runChanged = () => new AppError("CONFLICT", "This run is no longer available for that action");

export interface SubmitDeps {
  integrityRequired?: boolean;
  verifier?: IntegrityVerifier;
  sms?: SmsSender;
}

interface Failure {
  step: number;
  kind: string;
  reason: string;
}

interface Checked {
  stored: { evidence: Evidence; record: StoredProof }[];
  integrity: "OK" | "UNSUPPORTED" | null;
}

type Credentials = { nonce?: string; integrityToken?: string };
type Loaded = Awaited<ReturnType<typeof loadRun>>;

const key = (step: number, kind: string) => `${step}:${kind}`;

async function loadRun(actor: AuthUser, runId: string) {
  if (!actor.siteId) throw notFound();
  const run = await db.taskRun.findFirst({
    where: { id: runId, siteId: actor.siteId, assigneeId: actor.id },
    select: {
      id: true,
      siteId: true,
      status: true,
      steps: true,
      stepsDone: true,
      site: { select: { lat: true, lng: true, radiusM: true } },
      task: { select: { targetLat: true, targetLng: true, expectedCode: true, cashDue: true, customerPhone: true } },
    },
  });
  if (!run) throw notFound();
  if (await db.transfer.findUnique({ where: { receiveRunId: runId }, select: { id: true } })) {
    throw new AppError("VALIDATION", "Count this stock on the transfers screen");
  }
  return { ...run, steps: run.steps as Step[] };
}

/** Every proof the given steps ask for must be present exactly once; nothing else may be sent. */
function matchEvidence(steps: Step[], evidence: Evidence[], indexes: number[]): Map<string, Evidence> {
  const wanted = new Set(indexes.flatMap((i) => (steps[i]?.proofs ?? []).filter((p) => p !== "CHECK").map((p) => key(i, p))));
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

/** A send we have already stored is answered again, and changes nothing. */
async function earlierSend(actor: AuthUser, runId: string, submissionId: string): Promise<PublicRun | null> {
  const earlier = await db.submission.findUnique({ where: { id: submissionId } });
  if (!earlier) return null;
  if (earlier.userId !== actor.id || earlier.runId !== runId) throw notFound();
  return currentRun(runId);
}

async function currentRun(runId: string): Promise<PublicRun> {
  return toPublicRun(await db.taskRun.findUniqueOrThrow({ where: { id: runId }, select: publicRunSelect }));
}

/** Runs every checker on the given proofs. Stores nothing; a failure is recorded and refused. */
async function checkProofs(
  actor: AuthUser,
  run: Loaded,
  given: Evidence[],
  credentials: Credentials,
  now: Date,
  deps: SubmitDeps,
): Promise<Checked> {
  let integrity: Checked["integrity"] = null;
  if (given.some((e) => checkers[e.kind]?.needsNonce)) {
    if (!credentials.nonce || !(await consumeNonce(credentials.nonce, actor.id, run.id, now))) {
      throw new AppError("FORBIDDEN", "The one-time code is missing, used or too old. Try again");
    }
    if (deps.integrityRequired ?? env.INTEGRITY_REQUIRED) integrity = await requireGenuineApp(credentials, deps.verifier);
  }

  const ctx: ProofContext = {
    actor,
    run,
    steps: run.steps,
    now,
    storage,
    isPhotoUsed: async (hash) => (await db.proof.findUnique({ where: { photoHash: hash } })) !== null,
  };
  const failures: Failure[] = [];
  const stored: Checked["stored"] = [];
  const seenHashes = new Set<string>();
  // The customer's code goes last, and only if nothing else failed: a bad photo or location is not a guess at the code.
  const ordered = [...given].sort((a, b) => Number(a.kind === "OTP") - Number(b.kind === "OTP"));
  for (const e of ordered) {
    if (e.kind === "OTP" && failures.length) continue;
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
    const where = given.find((e) => e.location)?.location;
    await db.proofAttempt.createMany({
      data: failures.map((f) => ({
        runId: run.id,
        userId: actor.id,
        reason: `${f.kind}: ${f.reason}`,
        lat: where?.lat,
        lng: where?.lng,
        accuracyM: where?.accuracyM,
      })),
    });
    throw new AppError("VALIDATION", failures[0].reason, failures);
  }
  return { stored, integrity };
}

/**
 * Stores one send and moves the run from `from` finished steps to `to`.
 * The compare-and-swap on stepsDone means two sends for the same step cannot both be stored.
 */
async function storeSend(
  actor: AuthUser,
  run: Loaded,
  submissionId: string,
  checked: Checked,
  now: Date,
  from: number,
  to: number,
): Promise<PublicRun> {
  const finished = to === run.steps.length;
  const midway: RunStatus = run.status === "PENDING" ? "IN_PROGRESS" : run.status;
  const flags = await suspicions(actor.id, run, from, checked.stored.map((s) => s.record), now);
  try {
    return await db.$transaction(async (tx) => {
      await tx.submission.create({ data: { id: submissionId, runId: run.id, userId: actor.id, createdAt: now } });
      for (const { evidence, record } of checked.stored) {
        await tx.proof.create({
          data: {
            runId: run.id,
            submissionId,
            step: evidence.step,
            kind: evidence.kind,
            ...record,
            createdAt: now,
            results: checked.integrity === "UNSUPPORTED" ? { integrity: checked.integrity } : {},
          },
        });
      }
      const { count } = await tx.taskRun.updateMany({
        where: { id: run.id, assigneeId: actor.id, status: run.status, stepsDone: from },
        data: finished
          ? { status: "SUBMITTED", stepsDone: to, submittedAt: now, reason: null, reviewedById: null, reviewedAt: null, escalatedAt: null }
          : { status: midway, stepsDone: to },
      });
      if (count === 0) throw runChanged();
      await addFlags(tx, run.id, flags);
      // Doing a step is accepting the task.
      await tx.taskRun.updateMany({ where: { id: run.id, assigneeId: actor.id, acceptedAt: null }, data: { acceptedAt: now } });
      if (finished) await onRunSubmitted(tx, run.id, now);
      if (run.steps[from]?.proofs.includes("OTP")) {
        const cash = checked.stored.find((s) => s.evidence.kind === "NUMBER" && s.evidence.step === from)?.evidence.number;
        await settleDeliveryStep(tx, { id: run.id, siteId: run.siteId, cashDue: run.task.cashDue }, cash, now);
      }
      await audit({ actorId: actor.id, action: finished ? "RUN_SUBMITTED" : "STEP_SUBMITTED", target: run.id }, tx);
      if (finished) await publish("task.submitted", `task.submitted:${submissionId}`, { runId: run.id, siteId: run.siteId }, tx);
      if (run.steps.some((s) => s.proofs.includes("OTP"))) {
        const status = finished ? "SUBMITTED" : "IN_PROGRESS";
        await publish("delivery.updated", `delivery.updated:${submissionId}`, { runId: run.id, siteId: run.siteId, status }, tx);
      }
      return toPublicRun(await tx.taskRun.findUniqueOrThrow({ where: { id: run.id }, select: publicRunSelect }));
    });
  } catch (e) {
    if (isPrismaError(e, "P2002")) {
      // Same send arrived twice at once, or a photo was used meanwhile.
      const winner = await db.submission.findUnique({ where: { id: submissionId } });
      if (winner?.userId === actor.id && winner.runId === run.id) return currentRun(run.id);
      throw new AppError("VALIDATION", "This photo was already used. Take a new one");
    }
    throw e;
  }
}

/** Whole task in one send. Not allowed once any step has been done one at a time. */
export async function submitProof(
  actor: AuthUser,
  runId: string,
  input: SubmitProof,
  now: Date,
  deps: SubmitDeps = {},
): Promise<PublicRun> {
  const run = await loadRun(actor, runId);
  const earlier = await earlierSend(actor, runId, input.submissionId);
  if (earlier) return earlier;
  if (!OPEN_RUN_STATUSES.includes(run.status)) throw runChanged();
  if (run.stepsDone > 0) throw new AppError("CONFLICT", "This task is being done step by step. Submit the next step");
  if (run.steps.some((s) => s.proofs.includes("OTP"))) {
    throw new AppError("VALIDATION", "Submit this task step by step");
  }
  const indexes = run.steps.map((_, i) => i);
  const given = matchEvidence(run.steps, input.evidence, indexes);
  const checked = await checkProofs(actor, run, [...given.values()], input, now, deps);
  return storeSend(actor, run, input.submissionId, checked, now, 0, run.steps.length);
}

/** One step in order. The last step submits the run. */
export async function submitStep(
  actor: AuthUser,
  runId: string,
  index: number,
  input: SubmitStep,
  now: Date,
  deps: SubmitDeps = {},
): Promise<PublicRun> {
  const run = await loadRun(actor, runId);
  const earlier = await earlierSend(actor, runId, input.submissionId);
  if (earlier) return earlier;
  if (!OPEN_RUN_STATUSES.includes(run.status)) throw runChanged();
  if (!run.steps[index]) throw new AppError("VALIDATION", "This task has no such step");
  if (index !== run.stepsDone) {
    throw new AppError("CONFLICT", index < run.stepsDone ? "This step is already done" : `Finish step ${run.stepsDone + 1} first`);
  }
  if (run.steps[index + 1]?.proofs.includes("OTP") && !run.task.customerPhone) {
    // Checked before anything is saved, so the step is not done with no way to send the code.
    throw new AppError("VALIDATION", "This delivery has no customer phone");
  }
  const evidence = input.evidence.map((e) => ({ ...e, step: index }));
  const given = matchEvidence(run.steps, evidence, [index]);
  const checked = await checkProofs(actor, run, [...given.values()], input, now, deps);
  const stored = await storeSend(actor, run, input.submissionId, checked, now, index, index + 1);
  // The customer's code goes out as soon as the step before it is done.
  if (run.steps[index + 1]?.proofs.includes("OTP")) await sendDeliveryOtp(runId, now, deps.sms);
  return stored;
}

export async function requireGenuineApp(credentials: Credentials, verifier: IntegrityVerifier = unconfiguredVerifier): Promise<"OK" | "UNSUPPORTED"> {
  const level = credentials.integrityToken ? await verifier.verify(credentials.integrityToken, credentials.nonce ?? "") : "FAILED";
  if (level === "FAILED") throw new AppError("FORBIDDEN", "This phone or app could not be verified");
  return level;
}
