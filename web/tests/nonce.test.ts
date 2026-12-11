import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { consumeNonce, issueNonce } from "@/server/proof/nonce";
import { siteQrCode, verifySiteQr } from "@/server/proof/site-qr";
import { at, makeOrg, resetDb, t0 } from "./helpers";

let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());
const user = () => org.staffA.user.id;

it("a code works once", async () => {
  const n = await issueNonce(user(), "CHECKIN", t0);
  expect(await consumeNonce(n, user(), "CHECKIN", at(10))).toBe(true);
  expect(await consumeNonce(n, user(), "CHECKIN", at(11))).toBe(false);
});
it("two uses at the same moment: only one wins", async () => {
  const n = await issueNonce(user(), "CHECKIN", t0);
  const r = await Promise.all([consumeNonce(n, user(), "CHECKIN", at(5)), consumeNonce(n, user(), "CHECKIN", at(5))]);
  expect(r.filter(Boolean)).toHaveLength(1);
});
it("a code expires after 2 minutes", async () => {
  const n = await issueNonce(user(), "CHECKIN", t0);
  expect(await consumeNonce(n, user(), "CHECKIN", at(121))).toBe(false);
});
it("a code belongs to one person and one purpose", async () => {
  const n = await issueNonce(user(), "run-1", t0);
  expect(await consumeNonce(n, org.staffB.user.id, "run-1", at(5))).toBe(false);
  expect(await consumeNonce(n, user(), "run-2", at(5))).toBe(false);
  expect(await consumeNonce(n, user(), "run-1", at(5))).toBe(true);
});
it("an invented code is refused", async () => {
  expect(await consumeNonce("made-up", user(), "CHECKIN", t0)).toBe(false);
});
it("codes are not stored in plain text", async () => {
  const n = await issueNonce(user(), "CHECKIN", t0);
  expect((await db.proofNonce.findFirstOrThrow()).hash).not.toContain(n);
});

it("the shop code changes every 30 seconds and the last one still works", () => {
  const code = siteQrCode(org.siteA.id, t0);
  expect(verifySiteQr(org.siteA.id, code, at(10))).toBe(true);
  expect(verifySiteQr(org.siteA.id, code, at(45))).toBe(true);
  expect(verifySiteQr(org.siteA.id, code, at(61))).toBe(false);
});
it("a shop code does not work at another site", () => {
  expect(verifySiteQr(org.siteB.id, siteQrCode(org.siteA.id, t0), t0)).toBe(false);
});
