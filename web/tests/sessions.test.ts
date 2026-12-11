import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { login, logout, refresh } from "@/server/auth/sessions";
import { at, makeUser, resetDb, t0 } from "./helpers";

let phone = "";
let password = "";
let userId = "";

beforeEach(async () => {
  await resetDb();
  const m = await makeUser();
  phone = m.user.phone;
  userId = m.user.id;
  password = m.password;
});
afterAll(() => db.$disconnect());

const web = () => ({ phone, password, client: "WEB" as const });
const mobile = (deviceId: string) => ({ phone, password, client: "MOBILE" as const, deviceId });

it("logs in and returns both tokens", async () => {
  const r = await login(web(), t0);
  expect(r.accessToken).toBeTruthy();
  expect(r.refreshToken).toBeTruthy();
});

it("same error for wrong password, unknown phone and inactive user", async () => {
  const code = { code: "INVALID_CREDENTIALS" };
  await expect(login({ ...web(), password: "nope-nope" }, t0)).rejects.toMatchObject(code);
  await expect(login({ ...web(), phone: "+919000000000" }, t0)).rejects.toMatchObject(code);
  await db.user.update({ where: { id: userId }, data: { active: false } });
  await expect(login(web(), t0)).rejects.toMatchObject(code);
});

it("locks after 5 failures, unlocks after 15 minutes", async () => {
  for (let i = 0; i < 5; i++) await expect(login({ ...web(), password: "nope-nope" }, t0)).rejects.toThrow();
  await expect(login(web(), at(60))).rejects.toMatchObject({ code: "ACCOUNT_LOCKED" });
  await expect(login(web(), at(16 * 60))).resolves.toBeTruthy();
});

it("parallel wrong passwords still lock the account", async () => {
  await Promise.allSettled(Array.from({ length: 5 }, () => login({ ...web(), password: "nope-nope" }, t0)));
  await expect(login(web(), at(60))).rejects.toMatchObject({ code: "ACCOUNT_LOCKED" });
});

it("rotates the refresh token", async () => {
  const a = await login(web(), t0);
  const b = await refresh(a.refreshToken!, at(60));
  expect(b.refreshToken).toBeTruthy();
  expect(b.refreshToken).not.toBe(a.refreshToken);
});

it("two refreshes at once keep the user logged in", async () => {
  const a = await login(web(), t0);
  const both = await Promise.all([refresh(a.refreshToken!, at(60)), refresh(a.refreshToken!, at(60))]);
  const winners = both.filter((r) => r.refreshToken !== null);
  expect(winners).toHaveLength(1);
  await expect(refresh(winners[0].refreshToken!, at(120))).resolves.toBeTruthy();
});

it("replaying an old token after 10s ends every session", async () => {
  const a = await login(web(), t0);
  const other = await login(web(), t0);
  const b = await refresh(a.refreshToken!, at(60));
  await expect(refresh(a.refreshToken!, at(75))).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  await expect(refresh(b.refreshToken!, at(80))).rejects.toThrow();
  await expect(refresh(other.refreshToken!, at(80))).rejects.toThrow();
  expect(await db.auditLog.count({ where: { action: "REFRESH_REUSE" } })).toBe(1);
});

it("expires after 30 idle days", async () => {
  const a = await login(web(), t0);
  await expect(refresh(a.refreshToken!, at(31 * 86400))).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
});

it("rejects a malformed refresh token", async () => {
  await expect(refresh("garbage", t0)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
});

it("logout ends the session", async () => {
  const a = await login(web(), t0);
  await logout(a.sessionId);
  await expect(refresh(a.refreshToken!, at(60))).rejects.toThrow();
});

it("a new phone logs out the old phone but not the web", async () => {
  const w = await login(web(), t0);
  const p1 = await login(mobile("phone-1"), t0);
  await login(mobile("phone-2"), t0);
  await expect(refresh(p1.refreshToken!, at(60))).rejects.toThrow();
  await expect(refresh(w.refreshToken!, at(60))).resolves.toBeTruthy();
  expect(await db.auditLog.count({ where: { action: "DEVICE_REPLACED" } })).toBe(1);
});

it("mobile login needs a device id", async () => {
  await expect(login({ phone, password, client: "MOBILE" }, t0)).rejects.toMatchObject({ code: "VALIDATION" });
});
