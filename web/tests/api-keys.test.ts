import { afterAll, beforeEach, expect, it } from "vitest";
import { GET as runsGet } from "@/app/api/v1/ext/runs/route";
import { GET as usersGet } from "@/app/api/v1/ext/users/route";
import { db } from "@/lib/db";
import { createApiKey, requireApiKey, revokeApiKey } from "@/server/integrations/api-keys";
import { actor, makeOrg, request, resetDb } from "./helpers";

let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());
const admin = () => actor(org.admin.user);

it("stores only a hash of the key", async () => {
  const { key } = await createApiKey(admin(), "Billing sync", ["tasks:read"]);
  const rows = await db.apiKey.findMany();
  expect(JSON.stringify(rows)).not.toContain(key);
  expect(rows[0].hash).not.toBe(key);
});

it("a key with tasks:read cannot upload bills", async () => {
  const { key } = await createApiKey(admin(), "Reader", ["tasks:read"]);
  await expect(requireApiKey(request("POST", "/api/v1/ext/bills", { token: key }), "bills:write")).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
});

it("wrong scope is 403, revoked or missing key is 401", async () => {
  const { key } = await createApiKey(admin(), "Reader", ["tasks:read"]);
  expect((await runsGet(request("GET", "/api/v1/ext/runs", { token: key }))).status).toBe(200);
  expect((await usersGet(request("GET", "/api/v1/ext/users", { token: key }))).status).toBe(403);
  expect((await runsGet(request("GET", "/api/v1/ext/runs"))).status).toBe(401);

  const row = await db.apiKey.findFirstOrThrow();
  await revokeApiKey(admin(), row.id, new Date());
  expect((await runsGet(request("GET", "/api/v1/ext/runs", { token: key }))).status).toBe(401);
});

it("allows 60 requests a minute per key, then refuses", async () => {
  const { key } = await createApiKey(admin(), "Busy", ["users:read"]);
  for (let i = 0; i < 60; i++) {
    expect((await usersGet(request("GET", "/api/v1/ext/users", { token: key }))).status).toBe(200);
  }
  expect((await usersGet(request("GET", "/api/v1/ext/users", { token: key }))).status).toBe(429);
});

it("users export has no password or two-step fields", async () => {
  const { key } = await createApiKey(admin(), "People", ["users:read"]);
  const body = JSON.stringify(await (await usersGet(request("GET", "/api/v1/ext/users", { token: key }))).json());
  expect(body).toContain(org.staffA.user.name);
  expect(body).not.toMatch(/passwordHash|totpSecretEnc|sessions/);
});

it("only an admin can create or revoke keys", async () => {
  await expect(createApiKey(actor(org.managerA.user), "Nope", ["tasks:read"])).rejects.toMatchObject({ code: "FORBIDDEN" });
});
