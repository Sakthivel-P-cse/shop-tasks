import { afterAll, beforeEach, expect, it } from "vitest";
import { PATCH } from "@/app/api/v1/task-types/[id]/route";
import { GET, POST } from "@/app/api/v1/task-types/route";
import { db } from "@/lib/db";
import { makeOrg, request, resetDb, tokenFor } from "./helpers";

const path = "/api/v1/task-types";
const input = {
  name: "Unload truck",
  steps: [{ name: "Unload", proofs: ["CHECK"] }, { name: "Count boxes", proofs: ["NUMBER"] }],
  trackLocation: true,
};

let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

async function adminToken() {
  const { user, password } = org.admin;
  const token = await tokenFor(user, password);
  await db.user.update({ where: { id: user.id }, data: { totpEnabledAt: new Date() } });
  return token;
}

it("lets admins create and patch a type and managers read it", async () => {
  const token = await adminToken();
  const res = await POST(request("POST", path, { token, body: input }));
  expect(res.status).toBe(201);
  const { id } = await res.json();

  const update = await PATCH(request("PATCH", `${path}/${id}`, { token, body: { name: "Unload delivery" } }), {
    params: Promise.resolve({ id }),
  });
  expect(update.status).toBe(200);
  const manager = await tokenFor(org.managerA.user, org.managerA.password);
  const list = await GET(request("GET", path, { token: manager }));
  expect(await list.json()).toEqual([{ ...input, id, name: "Unload delivery", active: true }]);
});

it("rejects empty steps, duplicate proofs and duplicate type names", async () => {
  const token = await adminToken();
  for (const steps of [[], [{ name: "Unload", proofs: ["CHECK", "CHECK"] }]]) {
    const res = await POST(request("POST", path, { token, body: { ...input, steps } }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "VALIDATION" } });
  }
  expect((await POST(request("POST", path, { token, body: input }))).status).toBe(201);
  expect((await POST(request("POST", path, { token, body: input }))).status).toBe(409);
});

it("forbids manager writes and staff reads", async () => {
  const manager = await tokenFor(org.managerA.user, org.managerA.password);
  const staff = await tokenFor(org.staffA.user, org.staffA.password);
  expect((await POST(request("POST", path, { token: manager, body: input }))).status).toBe(403);
  expect((await GET(request("GET", path, { token: staff }))).status).toBe(403);
});
