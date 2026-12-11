import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { OTP_MAX_ATTEMPTS, hashOtp } from "@/server/delivery/otp";
import type { CheckResult, ProofChecker } from "./checker";

const fail = (reason: string): CheckResult => ({ ok: false, reason });

/** The customer's six digits. A guess is counted before it is compared, so the sixth one never gets a look. */
export const otpChecker: ProofChecker = {
  kind: "OTP",
  needsNonce: false,
  async check(e, { run, now }) {
    if (!e.code) return fail("Enter the 6-digit code");
    const { count } = await db.deliveryOtp.updateMany({
      where: { runId: run.id, attempts: { lt: OTP_MAX_ATTEMPTS }, usedAt: null, expiresAt: { gt: now } },
      data: { attempts: { increment: 1 } },
    });
    if (count === 0) {
      const row = await db.deliveryOtp.findUnique({ where: { runId: run.id } });
      if (!row) return fail("The code has not been sent yet");
      if (row.usedAt) return fail("This code was already used");
      if (row.expiresAt <= now) return fail("The code has expired. Ask for a new one");
      return fail("Too many wrong codes. Mark this delivery as failed");
    }
    const row = await db.deliveryOtp.findUniqueOrThrow({ where: { runId: run.id } });
    const expected = Buffer.from(row.hash);
    const given = Buffer.from(hashOtp(run.id, e.code));
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return fail("Wrong code");
    return { ok: true, record: {} };
  },
};
