import { userCreateSchema } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { login, refresh } from "@/server/auth/sessions";
import { createUser, getUser, listUsers, resetPassword, updateUser } from "@/server/users/service";
import { actor, at, makeOrg, resetDb, t0 } from "./helpers";

let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

const admin = () => actor(org.admin.user);
const staffInput = (phone: string) =>
  userCreateSchema.parse({ name: "New", phone, role: "STAFF", siteId: org.siteA.id });
const staffLogin = () => login({ phone: org.staffA.user.phone, password: org.staffA.password, client: "WEB" }, t0);

it("manager cannot see another site's staff", async () => {
  const m = actor(org.managerA.user);
  expect((await listUsers(m)).every((u) => u.siteId === org.siteA.id)).toBe(true);
  await expect(getUser(m, org.staffB.user.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
});

it("staff cannot list or read users", async () => {
  await expect(listUsers(actor(org.staffA.user))).rejects.toMatchObject({ code: "FORBIDDEN" });
});

it("only admin writes", async () => {
  const m = actor(org.managerA.user);
  await expect(createUser(m, staffInput("9876500001"))).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(updateUser(m, org.staffA.user.id, { active: false })).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(resetPassword(m, org.staffA.user.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
});

it("never returns secrets", async () => {
  expect(Object.keys(await getUser(admin(), org.staffA.user.id)).sort()).toEqual(
    ["active", "id", "jobTitle", "name", "phone", "role", "siteId"],
  );
});

it("a created user can log in with the temporary password", async () => {
  const r = await createUser(admin(), staffInput("9876500002"));
  await expect(
    login({ phone: r.user.phone, password: r.tempPassword, client: "WEB" }, t0),
  ).resolves.toBeTruthy();
});

it("same phone in another format conflicts", async () => {
  await createUser(admin(), staffInput("9876500003"));
  await expect(createUser(admin(), staffInput("+91 98765 00003"))).rejects.toMatchObject({ code: "CONFLICT" });
});

it("manager and staff need a site", async () => {
  await expect(
    createUser(admin(), userCreateSchema.parse({ name: "X", phone: "9876500004", role: "STAFF" })),
  ).rejects.toMatchObject({ code: "VALIDATION" });
});

it("admin can create another admin, who has no site", async () => {
  const r = await createUser(
    admin(),
    userCreateSchema.parse({ name: "Second", phone: "9123456780", role: "ADMIN", siteId: org.siteA.id }),
  );
  expect(r.user).toMatchObject({ role: "ADMIN", siteId: null });
});

it("last admin cannot be deactivated or demoted", async () => {
  await expect(updateUser(admin(), org.admin.user.id, { active: false })).rejects.toMatchObject({ code: "LAST_ADMIN" });
  await expect(
    updateUser(admin(), org.admin.user.id, { role: "STAFF", siteId: org.siteA.id }),
  ).rejects.toMatchObject({ code: "LAST_ADMIN" });
});

it("two admins deactivating each other at once leaves one", async () => {
  const second = await createUser(admin(), userCreateSchema.parse({ name: "B", phone: "9123456781", role: "ADMIN" }));
  await Promise.allSettled([
    updateUser(admin(), second.user.id, { active: false }),
    updateUser(admin(), org.admin.user.id, { active: false }),
  ]);
  expect(await db.user.count({ where: { role: "ADMIN", active: true } })).toBeGreaterThanOrEqual(1);
});

it("deactivating ends sessions", async () => {
  const s = await staffLogin();
  await updateUser(admin(), org.staffA.user.id, { active: false });
  await expect(refresh(s.refreshToken!, at(60))).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
});

it("password reset ends sessions and forces a change", async () => {
  const s = await staffLogin();
  await resetPassword(admin(), org.staffA.user.id);
  await expect(refresh(s.refreshToken!, at(60))).rejects.toThrow();
  expect((await db.user.findUniqueOrThrow({ where: { id: org.staffA.user.id } })).mustChangePassword).toBe(true);
});
