import { userCreateSchema } from "@shop/shared";
import { generate } from "otplib";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { generateTempPassword } from "@/server/auth/password";
import { limitLogins } from "@/server/auth/rate-limit";
import { login, refresh } from "@/server/auth/sessions";
import { confirmTotp, startTotpSetup } from "@/server/auth/totp";
import { importUsers } from "@/server/import/service";
import { createUser, updateUser } from "@/server/users/service";
import { actor, at, makeOrg, request, resetDb, t0 } from "./helpers";

let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

const admin = () => actor(org.admin.user);
const staff = () => ({ phone: org.staffA.user.phone, password: org.staffA.password, client: "WEB" as const });
const codes = (r: PromiseSettledResult<unknown>[]) =>
  r.map((x) => (x.status === "fulfilled" ? "OK" : (x.reason as { code: string }).code));

it("a burst of wrong passwords gets only 5 guesses", async () => {
  const r = await Promise.allSettled(
    Array.from({ length: 15 }, () => login({ ...staff(), password: "nope-nope" }, t0)),
  );
  expect(codes(r).filter((c) => c === "INVALID_CREDENTIALS")).toHaveLength(5);
  await expect(login(staff(), at(60))).rejects.toMatchObject({ code: "ACCOUNT_LOCKED" });
});

async function enableTotp() {
  const { secret } = await startTotpSetup(org.admin.user.id);
  const epoch = Math.floor(at(-120).getTime() / 1000);
  await confirmTotp(org.admin.user.id, await generate({ secret, epoch }), at(-120));
  return secret;
}
const adminLogin = () => ({ phone: org.admin.user.phone, password: org.admin.password, client: "WEB" as const });

it("a burst of wrong two-step codes gets only 5 guesses", async () => {
  await enableTotp();
  const r = await Promise.allSettled(
    Array.from({ length: 15 }, () => login({ ...adminLogin(), totp: "000000" }, t0)),
  );
  expect(codes(r).filter((c) => c === "INVALID_TOTP")).toHaveLength(5);
});

it("being asked for the two-step code does not use up attempts", async () => {
  const secret = await enableTotp();
  for (let i = 0; i < 8; i++) await expect(login(adminLogin(), t0)).rejects.toMatchObject({ code: "TOTP_REQUIRED" });
  const totp = await generate({ secret, epoch: Math.floor(t0.getTime() / 1000) });
  await expect(login({ ...adminLogin(), totp }, t0)).resolves.toBeTruthy();
});

it("asking for the code on the last allowed attempt does not lock", async () => {
  const secret = await enableTotp();
  for (let i = 0; i < 4; i++) await expect(login({ ...adminLogin(), totp: "000000" }, t0)).rejects.toThrow();
  await expect(login(adminLogin(), t0)).rejects.toMatchObject({ code: "TOTP_REQUIRED" });
  const totp = await generate({ secret, epoch: Math.floor(t0.getTime() / 1000) });
  await expect(login({ ...adminLogin(), totp }, t0)).resolves.toBeTruthy();
});

it("flooding the rate limiter with new addresses does not unblock a blocked one", () => {
  const from = (ip: string) => request("POST", "/x", { headers: { "x-forwarded-for": ip } });
  const now = 1_000_000;
  for (let i = 0; i < 20; i++) limitLogins(from("9.9.9.9"), now);
  for (let i = 0; i < 10_050; i++) limitLogins(from(`flood-${i}`), now);
  expect(() => limitLogins(from("9.9.9.9"), now)).toThrow();
});

it("changing someone's phone number ends their sessions", async () => {
  const s = await login(staff(), t0);
  await updateUser(admin(), org.staffA.user.id, { phone: "+919876511111" });
  await expect(refresh(s.refreshToken!, at(60))).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
});

it("saving the same phone number keeps them logged in", async () => {
  const s = await login(staff(), t0);
  await updateUser(admin(), org.staffA.user.id, { phone: org.staffA.user.phone, name: "Renamed" });
  await expect(refresh(s.refreshToken!, at(60))).resolves.toBeTruthy();
});

it("temporary passwords hold only letters and digits", () => {
  for (let i = 0; i < 1000; i++) expect(generateTempPassword()).toMatch(/^[A-Za-z0-9]{12}$/);
});

it("editing two different people at once both succeed", async () => {
  for (let i = 0; i < 5; i++) {
    await expect(
      Promise.all([
        updateUser(admin(), org.staffA.user.id, { name: `A${i}` }),
        updateUser(admin(), org.staffB.user.id, { name: `B${i}` }),
      ]),
    ).resolves.toHaveLength(2);
  }
});

it("two admins removing each other: one is told why", async () => {
  const second = await createUser(admin(), userCreateSchema.parse({ name: "B", phone: "9123456781", role: "ADMIN" }));
  const r = await Promise.allSettled([
    updateUser(admin(), second.user.id, { active: false }),
    updateUser(admin(), org.admin.user.id, { active: false }),
  ]);
  expect(codes(r).sort()).toEqual(["LAST_ADMIN", "OK"]);
});

it("import reports the real line number, past blank lines and short rows", async () => {
  const csv = "name,phone,role,site,jobTitle\nOk,9876543210,STAFF,Shop A,\n\nBad,123,STAFF,Shop A,\nShort,9876500000";
  await expect(importUsers(admin(), csv)).rejects.toMatchObject({
    code: "VALIDATION",
    details: [expect.objectContaining({ row: 4 }), expect.objectContaining({ row: 5 })],
  });
});
