import { createHmac, randomInt } from "node:crypto";
import { addDays, istDate, istDateTime } from "@shop/shared";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { isPrismaError } from "@/lib/prisma-errors";
import { notifySiteManagers } from "@/server/notify/service";
import { type SmsSender, smsSender } from "@/server/notify/sms";
import { addFlags } from "@/server/proof/suspicion";
import { OPEN_RUN_STATUSES } from "@/server/tasks/repo";

export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_SENDS = 3;
const RESEND_GAP_MS = 60_000;

/** Keyed, so a copy of the table alone cannot be searched for the six digits. */
export const hashOtp = (runId: string, code: string): string =>
  createHmac("sha256", env.JWT_SECRET).update(`otp:${runId}:${code}`).digest("hex");

/** Sets a new code and counts the send, unless the send limit is reached or the last one is under 60 seconds old. */
async function claimSend(runId: string, expiresAt: Date, hash: string, now: Date): Promise<boolean> {
  const { count } = await db.deliveryOtp.updateMany({
    where: { runId, sends: { lt: OTP_MAX_SENDS }, sentAt: { lte: new Date(now.getTime() - RESEND_GAP_MS) } },
    data: { hash, expiresAt, sentAt: now, sends: { increment: 1 } },
  });
  if (count) return true;
  try {
    await db.deliveryOtp.create({ data: { runId, hash, expiresAt, sentAt: now, sends: 1 } });
    return true;
  } catch (e) {
    if (isPrismaError(e, "P2002")) return false;
    throw e;
  }
}

/** Sends the customer a new code. Called when pick-up completes, and by the resend button. */
export async function sendDeliveryOtp(runId: string, now: Date, sms: SmsSender = smsSender): Promise<void> {
  const run = await db.taskRun.findUniqueOrThrow({
    where: { id: runId },
    select: { task: { select: { customerPhone: true } } },
  });
  const phone = run.task.customerPhone;
  if (!phone) throw new AppError("VALIDATION", "This delivery has no customer phone");
  const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
  // Valid until the end of the day it is sent, so a delivery carried over can still be completed.
  const today = istDate(now);
  const endOfToday = istDateTime(today, "23:59");
  // In the day's last minute that moment has passed, so the code lasts through the next day.
  const expiresAt = endOfToday > now ? endOfToday : istDateTime(addDays(today, 1), "23:59");
  const claimed = await claimSend(runId, expiresAt, hashOtp(runId, code), now);
  if (!claimed) throw new AppError("CONFLICT", "Wait 60 seconds between codes, and send at most 3");
  await sms.send(phone, `Your delivery code is ${code}. Give it to the delivery person.`);
}

/** The assignee asks again while the drop step is waiting for the code. */
export async function resendDeliveryOtp(
  actor: { id: string; siteId: string | null },
  runId: string,
  now: Date,
  sms: SmsSender = smsSender,
): Promise<void> {
  const run = await db.taskRun.findFirst({
    where: { id: runId, assigneeId: actor.id, siteId: actor.siteId ?? "none", status: { in: OPEN_RUN_STATUSES } },
    select: { id: true, steps: true, stepsDone: true },
  });
  if (!run) throw new AppError("NOT_FOUND", "Run not found");
  const steps = run.steps as { proofs: string[] }[];
  if (!steps[run.stepsDone]?.proofs.includes("OTP")) throw new AppError("CONFLICT", "No code is needed for this step");
  await sendDeliveryOtp(run.id, now, sms);
}

/**
 * Inside the drop step's transaction: the code is spent, and cash that differs from the amount due
 * is flagged for managers. The cash is the NUMBER proof in the same step as the code.
 */
export async function settleDeliveryStep(
  tx: Prisma.TransactionClient,
  run: { id: string; siteId: string; cashDue: number | null },
  cashGiven: number | undefined,
  now: Date,
): Promise<void> {
  const { count } = await tx.deliveryOtp.updateMany({ where: { runId: run.id, usedAt: null }, data: { usedAt: now } });
  if (count === 0) throw new AppError("CONFLICT", "This code was already used");
  if (run.cashDue !== null && cashGiven !== undefined && cashGiven !== run.cashDue) {
    const reason = `Cash ${cashGiven} entered, ${run.cashDue} due`;
    await addFlags(tx, run.id, [reason]);
    const { task } = await tx.taskRun.findUniqueOrThrow({
      where: { id: run.id },
      select: { task: { select: { billExternalId: true } } },
    });
    // Show it in the billing audit too.
    if (task.billExternalId) {
      await tx.billRecord.updateMany({
        where: { externalId: task.billExternalId, NOT: { flags: { has: "CASH_MISMATCH" } } },
        data: { flags: { push: "CASH_MISMATCH" }, reviewedById: null },
      });
    }
    await notifySiteManagers(
      run.siteId,
      { kind: "CASH_MISMATCH", title: "Delivery cash does not match", body: reason, runId: run.id, dedupeKey: `cash:${run.id}` },
      tx,
    );
  }
}
