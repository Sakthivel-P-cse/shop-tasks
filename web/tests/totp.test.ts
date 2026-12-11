import { generate } from "otplib";
import { afterAll, beforeEach, expect, it } from "vitest";
import type { User } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireUser } from "@/server/auth/guard";
import { login } from "@/server/auth/sessions";
import { confirmTotp, startTotpSetup } from "@/server/auth/totp";
import { at, makeUser, request, resetDb, t0, tokenFor } from "./helpers";

let admin: User;
let password: string;
let token: string;

beforeEach(async () => {
  await resetDb();
  ({ user: admin, password } = await makeUser({ role: "ADMIN" }));
  token = await tokenFor(admin, password);
});
afterAll(() => db.$disconnect());

const web = () => ({ phone: admin.phone, password, client: "WEB" as const });
const codeAt = (secret: string, when: Date) => generate({ secret, epoch: Math.floor(when.getTime() / 1000) });

async function enable(): Promise<string> {
  const { secret } = await startTotpSetup(admin.id);
  await confirmTotp(admin.id, await codeAt(secret, at(-120)), at(-120));
  return secret;
}

it("admin without two-step is blocked until set up", async () => {
  const guard = () => requireUser(request("GET", "/api/v1/sites", { token }));
  await expect(guard()).rejects.toMatchObject({ code: "TOTP_SETUP_REQUIRED" });
  await enable();
  await expect(guard()).resolves.toMatchObject({ id: admin.id });
});

it("login then needs a code", async () => {
  await enable();
  await expect(login(web(), t0)).rejects.toMatchObject({ code: "TOTP_REQUIRED" });
  await expect(login({ ...web(), totp: "000000" }, t0)).rejects.toMatchObject({ code: "INVALID_TOTP" });
  await expect(login({ ...web(), totp: "abc" }, t0)).rejects.toMatchObject({ code: "INVALID_TOTP" });
});

it("a code cannot be used twice", async () => {
  const totp = await codeAt(await enable(), t0);
  await login({ ...web(), totp }, t0);
  await expect(login({ ...web(), totp }, t0)).rejects.toMatchObject({ code: "INVALID_TOTP" });
});

it("five wrong codes lock the account", async () => {
  await enable();
  for (let i = 0; i < 5; i++) await expect(login({ ...web(), totp: "000000" }, t0)).rejects.toThrow();
  await expect(login(web(), at(60))).rejects.toMatchObject({ code: "ACCOUNT_LOCKED" });
});

it("secret is not stored in plain text", async () => {
  const secret = await enable();
  expect((await db.user.findUniqueOrThrow({ where: { id: admin.id } })).totpSecretEnc).not.toContain(secret);
});

it("cannot be replaced once enabled", async () => {
  await enable();
  await expect(startTotpSetup(admin.id)).rejects.toMatchObject({ code: "CONFLICT" });
});
