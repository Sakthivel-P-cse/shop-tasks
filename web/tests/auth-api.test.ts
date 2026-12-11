import { afterAll, beforeEach, expect, it } from "vitest";
import type { User } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireUser } from "@/server/auth/guard";
import { POST as loginPOST } from "@/app/api/v1/auth/login/route";
import { POST as logoutPOST } from "@/app/api/v1/auth/logout/route";
import { POST as refreshPOST } from "@/app/api/v1/auth/refresh/route";
import { POST as changePasswordPOST } from "@/app/api/v1/auth/change-password/route";
import { GET as meGET } from "@/app/api/v1/me/route";
import { POST as consentPOST } from "@/app/api/v1/me/consent/route";
import { makeUser, request, resetDb, tokenFor } from "./helpers";

const origin = "http://localhost:3000";
let u: User;
let password: string;

beforeEach(async () => {
  await resetDb();
  ({ user: u, password } = await makeUser());
});
afterAll(() => db.$disconnect());

const webLogin = () =>
  request("POST", "/api/v1/auth/login", { body: { phone: u.phone, password, client: "WEB" }, headers: { origin } });

it("web login sets httpOnly cookies and hides tokens", async () => {
  const res = await loginPOST(webLogin());
  expect(res.status).toBe(200);
  expect(res.headers.getSetCookie().join()).toMatch(/refresh=.*HttpOnly.*SameSite=strict/i);
  expect(await res.json()).not.toHaveProperty("accessToken");
});

it("mobile login returns tokens, with the phone typed any way", async () => {
  const typed = `0${u.phone.slice(3)}`;
  const res = await loginPOST(
    request("POST", "/api/v1/auth/login", { body: { phone: typed, password, client: "MOBILE", deviceId: "d1" } }),
  );
  expect(await res.json()).toHaveProperty("refreshToken");
});

it("rejects a web login from another origin", async () => {
  const res = await loginPOST(
    request("POST", "/api/v1/auth/login", {
      body: { phone: u.phone, password, client: "WEB" },
      headers: { origin: "https://evil.example" },
    }),
  );
  expect(res.status).toBe(403);
});

it("rejects a cookie POST from another origin", async () => {
  const token = await tokenFor(u, password);
  const res = await logoutPOST(
    request("POST", "/api/v1/auth/logout", { headers: { cookie: `access=${token}`, origin: "https://evil.example" } }),
  );
  expect(res.status).toBe(403);
});

it("a deactivated user's token stops working at once", async () => {
  const token = await tokenFor(u, password);
  await db.user.update({ where: { id: u.id }, data: { active: false } });
  expect((await meGET(request("GET", "/api/v1/me", { token }))).status).toBe(401);
});

it("logout makes the access token useless", async () => {
  const token = await tokenFor(u, password);
  await logoutPOST(request("POST", "/api/v1/auth/logout", { token }));
  expect((await meGET(request("GET", "/api/v1/me", { token }))).status).toBe(401);
});

it("blocks until password is changed and consent given", async () => {
  const fresh = await makeUser({ mustChangePassword: true, consented: false });
  const token = await tokenFor(fresh.user, fresh.password);
  const guard = () => requireUser(request("GET", "/api/v1/sites", { token }));
  await expect(guard()).rejects.toMatchObject({ code: "PASSWORD_CHANGE_REQUIRED" });
  const res = await changePasswordPOST(
    request("POST", "/api/v1/auth/change-password", {
      token,
      body: { currentPassword: fresh.password, newPassword: "new-password-1" },
    }),
  );
  expect(res.status).toBe(200);
  await expect(guard()).rejects.toMatchObject({ code: "CONSENT_REQUIRED" });
  await consentPOST(request("POST", "/api/v1/me/consent", { token }));
  await expect(guard()).resolves.toMatchObject({ id: fresh.user.id });
});

it("changing the password ends other sessions", async () => {
  const mine = await tokenFor(u, password);
  const other = await tokenFor(u, password);
  await changePasswordPOST(
    request("POST", "/api/v1/auth/change-password", {
      token: mine,
      body: { currentPassword: password, newPassword: "new-password-1" },
    }),
  );
  expect((await meGET(request("GET", "/api/v1/me", { token: mine }))).status).toBe(200);
  expect((await meGET(request("GET", "/api/v1/me", { token: other }))).status).toBe(401);
});

it("role restriction is enforced", async () => {
  const token = await tokenFor(u, password);
  await expect(requireUser(request("GET", "/x", { token }), { roles: ["ADMIN"] })).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
});

it("bad input returns the error shape", async () => {
  const res = await loginPOST(request("POST", "/api/v1/auth/login", { body: {} }));
  expect(res.status).toBe(400);
  expect((await res.json()).error.code).toBe("VALIDATION");
});

it("two web tabs refreshing together stay logged in", async () => {
  const first = await loginPOST(webLogin());
  const cookie = first.headers.getSetCookie().find((c) => c.startsWith("refresh="))!.split(";")[0];
  const call = () => refreshPOST(request("POST", "/api/v1/auth/refresh", { headers: { cookie, origin } }));
  const both = await Promise.all([call(), call()]);
  expect(both.map((r) => r.status)).toEqual([200, 200]);
  const set = both.flatMap((r) => r.headers.getSetCookie()).filter((c) => c.startsWith("refresh="));
  expect(set).toHaveLength(1);
  expect(set[0]).not.toMatch(/^refresh=;/);
});

it("21st login in a minute from one IP is rate limited, even with a spoofed header", async () => {
  const call = (i: number) =>
    loginPOST(request("POST", "/api/v1/auth/login", { body: {}, headers: { "x-forwarded-for": `1.2.3.${i}, 10.0.0.9` } }));
  for (let i = 0; i < 20; i++) expect((await call(i)).status).not.toBe(429);
  expect((await call(20)).status).toBe(429);
});
