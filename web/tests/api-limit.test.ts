import { createApiClient } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { GET as me } from "@/app/api/v1/me/route";
import { db } from "@/lib/db";
import { limitUser } from "@/server/auth/rate-limit";
import { makeOrg, request, resetDb, tokenFor } from "./helpers";

const read = new Request("http://localhost:3000/api/v1/runs");
const write = new Request("http://localhost:3000/api/v1/runs/1/submit", { method: "POST" });
const exportIt = new Request("http://localhost:3000/api/v1/export/users");
const times = (n: number, who: string, req: Request, now: number) => {
  for (let i = 0; i < n; i++) limitUser(who, req, now);
};

let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

it("allows a burst, then refuses, then lets the person back in as time passes", () => {
  times(60, "burst", write, 0);
  expect(() => limitUser("burst", write, 0)).toThrow(/Try again in 1 second/);
  expect(() => limitUser("burst", write, 1000)).not.toThrow();
});

it("counts each person alone, so a whole shop on one Wi-Fi is not blocked together", () => {
  times(60, "heavy-user", write, 0);
  expect(() => limitUser("coworker", write, 0)).not.toThrow();
});

it("lets 220 people each send an offline queue of 15 tasks at once", () => {
  for (let person = 0; person < 220; person++) times(45, `staff-${person}`, write, 0);
});

it("sending a lot does not stop someone reading their task list", () => {
  times(60, "writer", write, 0);
  expect(() => limitUser("writer", read, 0)).not.toThrow();
});

it("holds exports and imports to a few at a time", () => {
  times(5, "exporter", exportIt, 0);
  expect(() => limitUser("exporter", exportIt, 0)).toThrow();
  expect(() => limitUser("exporter", read, 0)).not.toThrow();
});

it("answers 429 with the seconds to wait", async () => {
  const token = await tokenFor(org.staffA.user, org.staffA.password);
  const call = () => me(request("GET", "/api/v1/me", { token }));
  let last = await call();
  for (let i = 0; i < 500 && last.status !== 429; i++) last = await call();
  expect(last.status).toBe(429);
  expect(Number(last.headers.get("retry-after"))).toBeGreaterThan(0);
});

it("the app waits and tries once more when told to wait a moment", async () => {
  const replies = [
    new Response(JSON.stringify({ error: { code: "RATE_LIMITED", message: "slow" } }), { status: 429, headers: { "retry-after": "1" } }),
    new Response(JSON.stringify({ ok: true })),
  ];
  const client = createApiClient({
    baseUrl: "", fetch: async () => replies.shift()!, getAccessToken: async () => null,
    refresh: async () => false, onSignedOut: () => {},
  });
  expect(await client.request("/x")).toEqual({ ok: true });
});

it("a manager watching 200 deliveries, refreshed every 30 seconds, is never blocked", () => {
  for (let refresh = 0; refresh < 20; refresh++) times(201, "watcher", read, refresh * 30_000);
});
