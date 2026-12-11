import { normalizePhone } from "@shop/shared";
import { expect, it } from "vitest";
import { generateTempPassword, hashPassword, verifyPassword } from "@/server/auth/password";
import { hashToken, newRefreshToken, signAccess, verifyAccess } from "@/server/auth/tokens";

it.each(["+91 98765 43210", "098765-43210", "9876543210", "919876543210"])("normalises %s", (v) =>
  expect(normalizePhone(v)).toBe("+919876543210"),
);
it.each(["12345", "5876543210", "abc", ""])("rejects %s", (v) => expect(normalizePhone(v)).toBeNull());

it("verifies only the right password", async () => {
  const h = await hashPassword("correct-horse");
  expect(await verifyPassword(h, "correct-horse")).toBe(true);
  expect(await verifyPassword(h, "wrong")).toBe(false);
});

it("temp passwords are 12 characters and differ", () => {
  const a = generateTempPassword();
  expect(a).toHaveLength(12);
  expect(generateTempPassword()).not.toBe(a);
});

it("access token expires after 15 minutes", async () => {
  const t0 = new Date("2026-01-01T10:00:00Z");
  const t = await signAccess({ userId: "u", sessionId: "s" }, t0);
  expect(await verifyAccess(t, new Date("2026-01-01T10:14:00Z"))).toEqual({ userId: "u", sessionId: "s" });
  expect(await verifyAccess(t, new Date("2026-01-01T10:16:00Z"))).toBeNull();
});

it("rejects a tampered token", async () => {
  const t = await signAccess({ userId: "u", sessionId: "s" });
  expect(await verifyAccess(t.slice(0, -3) + "abc")).toBeNull();
});

it("refresh tokens carry the session id and hash stably", () => {
  const t = newRefreshToken("sid");
  expect(t.startsWith("sid.")).toBe(true);
  expect(hashToken(t)).toBe(hashToken(t));
  expect(hashToken(t)).not.toContain(t);
});
