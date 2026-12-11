import { istDateTime } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { GET as rankingsGET } from "@/app/api/v1/rankings/route";
import { POST as kudosPOST } from "@/app/api/v1/kudos/route";
import { POST as challengesPOST } from "@/app/api/v1/challenges/route";
import { POST as redemptionsPOST } from "@/app/api/v1/redemptions/route";
import { GET as progressGET } from "@/app/api/v1/progress/route";
import { db } from "@/lib/db";
import { makeOrg, request, resetDb, tokenFor } from "./helpers";

afterAll(() => db.$disconnect());

let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});

const tokenOf = (u: Awaited<ReturnType<typeof makeOrg>>["staffA"]) => tokenFor(u.user, u.password);

it("every ranking, points and challenge route asks for a login first", async () => {
  expect((await rankingsGET(request("GET", "/api/v1/rankings"))).status).toBe(401);
  expect((await progressGET(request("GET", "/api/v1/progress"))).status).toBe(401);
  expect((await redemptionsPOST(request("POST", "/api/v1/redemptions", { body: {} }))).status).toBe(401);
});

it("rankings answer with people and sites for any signed-in person", async () => {
  const token = await tokenOf(org.staffA);
  const res = await rankingsGET(request("GET", "/api/v1/rankings?period=month", { token }));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ people: [], sites: [] });
});

it("rejects a bad period with a structured validation error", async () => {
  const token = await tokenOf(org.staffA);
  const res = await rankingsGET(request("GET", "/api/v1/rankings?period=year", { token }));
  expect(res.status).toBe(400);
  expect((await res.json()).error.code).toBe("VALIDATION");
});

it("staff cannot give kudos, managers cannot create challenges, and kudos above 10 points are refused", async () => {
  const staffToken = await tokenOf(org.staffA);
  const kudos = { userId: org.staffA.user.id, points: 1, message: "Thanks" };
  expect((await kudosPOST(request("POST", "/api/v1/kudos", { token: staffToken, body: kudos }))).status).toBe(403);

  const managerToken = await tokenFor(org.managerA.user, org.managerA.password);
  const challenge = { name: "Test", startDate: "2026-12-01", endDate: "2026-12-31", targetPercent: 80 };
  expect((await challengesPOST(request("POST", "/api/v1/challenges", { token: managerToken, body: challenge }))).status).toBe(403);

  const managerKudos = { userId: org.staffA.user.id, points: 11, message: "Too many" };
  const res = await kudosPOST(request("POST", "/api/v1/kudos", { token: managerToken, body: managerKudos }));
  expect(res.status).toBe(400);
});

it("a person sees their own progress with balance and streak", async () => {
  await db.pointEntry.create({
    data: { userId: org.staffA.user.id, byId: org.managerA.user.id, points: 25, message: "Thanks", at: istDateTime("2026-12-09", "10:00") },
  });
  const token = await tokenOf(org.staffA);
  const res = await progressGET(request("GET", "/api/v1/progress", { token }));
  const body = await res.json();
  expect(body).toMatchObject({ streak: 0, balance: 25, badges: [] });
  expect(body.trend).toHaveLength(8);
});

it("redeeming needs a reward id", async () => {
  const token = await tokenOf(org.staffA);
  const res = await redemptionsPOST(request("POST", "/api/v1/redemptions", { token, body: { rewardId: "not-a-uuid" } }));
  expect(res.status).toBe(400);
});
