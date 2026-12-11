import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

const WINDOW_MS = 30_000;

const codeFor = (siteId: string, window: number): string =>
  createHmac("sha256", env.QR_SECRET).update(`${siteId}:${window}`).digest("base64url").slice(0, 16);

/** Shown on a screen at the site. It changes every 30 seconds, so a photo of it is useless later. */
export const siteQrCode = (siteId: string, now: Date): string => codeFor(siteId, Math.floor(now.getTime() / WINDOW_MS));

export function verifySiteQr(siteId: string, code: string, now: Date): boolean {
  const window = Math.floor(now.getTime() / WINDOW_MS);
  return [window, window - 1].some((w) => {
    const expected = Buffer.from(codeFor(siteId, w));
    const given = Buffer.from(code);
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
}
