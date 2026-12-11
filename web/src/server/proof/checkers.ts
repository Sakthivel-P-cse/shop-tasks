import { createHash } from "node:crypto";
import type { ProofKind } from "@shop/shared";
import { isOwnedFileKey } from "@/server/storage/storage";
import type { CheckResult, ProofChecker } from "./checker";
import { checkLocation } from "./location";
import { otpChecker } from "./otp";
import { verifySiteQr } from "./site-qr";

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const fail = (reason: string): CheckResult => ({ ok: false, reason });

const isJpeg = (b: Buffer) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const isPng = (b: Buffer) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

const check: ProofChecker = { kind: "CHECK", needsNonce: false, check: async () => ({ ok: true, record: {} }) };

const photo: ProofChecker = {
  kind: "PHOTO",
  needsNonce: false,
  async check(e, ctx) {
    const key = e.photoKey;
    if (!key || !isOwnedFileKey(key, "proof", ctx.actor.id)) return fail("Take the photo again");
    let bytes: Buffer;
    try {
      bytes = await ctx.storage.read(key, MAX_PHOTO_BYTES);
    } catch {
      return fail("The photo did not upload. Try again");
    }
    if (!isJpeg(bytes) && !isPng(bytes)) return fail("The file is not a photo");
    const photoHash = createHash("sha256").update(bytes).digest("hex");
    if (await ctx.isPhotoUsed(photoHash)) return fail("This photo was already used. Take a new one");
    return { ok: true, record: { photoKey: key, photoHash } };
  },
};

const location: ProofChecker = {
  kind: "LOCATION",
  needsNonce: true,
  async check(e, { run, steps }) {
    if (!e.location) return fail("Location is missing");
    const { targetLat, targetLng } = run.task;
    const siteOnly = steps[e.step]?.target === "SITE";
    const target =
      !siteOnly && targetLat !== null && targetLng !== null
        ? { lat: targetLat, lng: targetLng, radiusM: run.site.radiusM }
        : run.site;
    const result = checkLocation(e.location, target);
    if (!result.ok) {
      return fail(
        {
          MOCKED: "Fake location detected",
          INACCURATE: "Location is not precise enough. Move near a window and try again",
          OUT_OF_RANGE: "You are not at the right place",
        }[result.reason],
      );
    }
    const { lat, lng, accuracyM } = e.location;
    return { ok: true, record: { lat, lng, accuracyM } };
  },
};

const qr: ProofChecker = {
  kind: "QR",
  // The shop's code changes every 30 seconds, so it cannot be replayed later.
  needsNonce: false,
  async check(e, { run, steps, now }) {
    if (!e.scanned) return fail("Scan the code again");
    if (run.task.expectedCode !== null) {
      return e.scanned === run.task.expectedCode ? { ok: true, record: { scanned: e.scanned } } : fail("That is not the item for this task");
    }
    // A barcode step (scan ANY) keeps whatever was read; a shop step needs the shop's code.
    const anyCode = steps[e.step]?.scan === "ANY";
    if (!anyCode && !verifySiteQr(run.siteId, e.scanned, now)) return fail("That code is not the shop code");
    return { ok: true, record: { scanned: e.scanned } };
  },
};

const number: ProofChecker = {
  kind: "NUMBER",
  needsNonce: false,
  async check(e) {
    if (e.number === undefined || !Number.isFinite(e.number)) return fail("Enter a number");
    return { ok: true, record: { number: e.number } };
  },
};

// OTP is only accepted one step at a time: the whole-run submit refuses tasks that have it.
export const checkers: Partial<Record<ProofKind, ProofChecker>> = {
  CHECK: check,
  PHOTO: photo,
  LOCATION: location,
  QR: qr,
  NUMBER: number,
  OTP: otpChecker,
};
