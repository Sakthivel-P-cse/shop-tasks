import { siteSchema } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { GET as siteGET } from "@/app/api/v1/sites/[id]/route";
import { db } from "@/lib/db";
import { createSite, getSite, listSites, updateSite } from "@/server/sites/service";
import { actor, makeOrg, request, resetDb, tokenFor } from "./helpers";

let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

const input = siteSchema.parse({ name: "Godown 1", kind: "GODOWN", lat: 13, lng: 80 });

it("manager sees only their own site", async () => {
  const m = actor(org.managerA.user);
  expect((await listSites(m)).map((s) => s.id)).toEqual([org.siteA.id]);
  await expect(getSite(m, org.siteB.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
});

it("staff can read their own site but not list", async () => {
  const s = actor(org.staffA.user);
  expect((await getSite(s, org.siteA.id)).id).toBe(org.siteA.id);
  await expect(getSite(s, org.siteB.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(listSites(s)).rejects.toMatchObject({ code: "FORBIDDEN" });
});

it("only admin creates and edits sites", async () => {
  await expect(createSite(actor(org.managerA.user), input)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(updateSite(actor(org.managerA.user), org.siteA.id, { radiusM: 500 })).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  expect((await createSite(actor(org.admin.user), input)).radiusM).toBe(100);
});

it("editing one field leaves the others alone", async () => {
  const admin = actor(org.admin.user);
  const site = await createSite(admin, { ...input, radiusM: 250 });
  expect((await updateSite(admin, site.id, { name: "Renamed" })).radiusM).toBe(250);
});

it("duplicate name conflicts", async () => {
  const admin = actor(org.admin.user);
  await createSite(admin, input);
  await expect(createSite(admin, input)).rejects.toMatchObject({ code: "CONFLICT" });
});

it("API: manager gets 404 for another site", async () => {
  const token = await tokenFor(org.managerA.user, org.managerA.password);
  const res = await siteGET(request("GET", `/api/v1/sites/${org.siteB.id}`, { token }), {
    params: Promise.resolve({ id: org.siteB.id }),
  });
  expect(res.status).toBe(404);
});
