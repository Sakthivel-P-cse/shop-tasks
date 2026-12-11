import { afterAll, beforeEach, expect, it } from "vitest";
import { GET as exportGet } from "@/app/api/v1/export/[list]/route";
import { istDate } from "@shop/shared";
import { db } from "@/lib/db";
import { createTask } from "@/server/tasks/tasks.service";
import { raiseTicket } from "@/server/tickets/service";
import { actor, makeOrg, request, resetDb, t0, tokenFor } from "./helpers";

let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

async function adminToken() {
  const token = await tokenFor(org.admin.user, org.admin.password);
  await db.user.update({ where: { id: org.admin.user.id }, data: { totpEnabledAt: new Date() } });
  return token;
}

// Users are filtered by when they were created, so use today.
const today = istDate(new Date());

const ctx = (list: string) => ({ params: Promise.resolve({ list }) });
const exportUrl = (list: string, from: string, to: string) => `/api/v1/export/${list}?from=${from}&to=${to}`;

async function runAt(siteUser: typeof org.staffA) {
  const taskType = await db.taskType.create({ data: { name: `Sweep ${siteUser.user.siteId}`, steps: [{ name: "Sweep", proofs: ["CHECK"] }] } });
  await createTask(
    actor(org.admin.user),
    {
      taskTypeId: taskType.id,
      siteId: siteUser.user.siteId!,
      assigneeId: siteUser.user.id,
      title: `Sweep for ${siteUser.user.siteId}`,
      details: "",
      deadlineTime: "23:00",
      repeat: "ONCE",
      startToday: true,
    },
    t0,
  );
}

it("a manager's export holds their own site only", async () => {
  await runAt(org.staffA);
  await runAt(org.staffB);
  const token = await tokenFor(org.managerA.user, org.managerA.password);
  const res = await exportGet(request("GET", exportUrl("runs", "2026-01-01", "2026-01-01"), { token }), ctx("runs"));
  expect(res.status).toBe(200);
  const csv = await res.text();
  expect(csv).toContain("Shop A");
  expect(csv).not.toContain("Shop B");
});

it("a manager export leaves out HR tickets from the site", async () => {
  await raiseTicket(actor(org.staffA.user), { category: "HR", priority: "LOW", description: "Salary question" }, t0);
  await raiseTicket(actor(org.staffA.user), { category: "EQUIPMENT", priority: "LOW", description: "Fan is loud" }, t0);
  const token = await tokenFor(org.managerA.user, org.managerA.password);
  const csv = await (await exportGet(request("GET", exportUrl("tickets", "2026-01-01", "2026-01-01"), { token }), ctx("tickets"))).text();
  expect(csv).toContain("Fan is loud");
  expect(csv).not.toContain("Salary question");
});

it("a name starting with = is not run as a formula", async () => {
  await db.user.update({ where: { id: org.staffA.user.id }, data: { name: "=1+1" } });
  const token = await adminToken();
  const csv = await (await exportGet(request("GET", exportUrl("users", today, today), { token }), ctx("users"))).text();
  expect(csv).toContain("'=1+1");
  expect(csv).not.toMatch(/(^|,)=1\+1/m);
});

it("the users export has no password or two-step fields", async () => {
  const token = await adminToken();
  const csv = await (await exportGet(request("GET", exportUrl("users", today, today), { token }), ctx("users"))).text();
  const header = csv.replace(/^﻿/, "").split("\n")[0];
  expect(header).not.toMatch(/password|totp|session/i);
});

it("staff cannot export and only admins export bills", async () => {
  const staff = await tokenFor(org.staffA.user, org.staffA.password);
  expect((await exportGet(request("GET", exportUrl("runs", "2026-01-01", "2026-01-01"), { token: staff }), ctx("runs"))).status).toBe(403);
  const manager = await tokenFor(org.managerA.user, org.managerA.password);
  expect((await exportGet(request("GET", exportUrl("bills", "2026-01-01", "2026-01-01"), { token: manager }), ctx("bills"))).status).toBe(403);
});

it("a range longer than 92 days is refused", async () => {
  const token = await adminToken();
  expect((await exportGet(request("GET", exportUrl("users", "2026-01-01", "2026-04-02"), { token }), ctx("users"))).status).toBe(200);
  const res = await exportGet(request("GET", exportUrl("users", "2026-01-01", "2026-04-03"), { token }), ctx("users"));
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ error: { code: "VALIDATION" } });
});

it("more than 10,000 rows is refused and says to narrow the dates", async () => {
  const token = await adminToken();
  await db.billRecord.createMany({
    data: Array.from({ length: 10_001 }, (_, i) => ({
      externalId: `CAP-${i}`,
      siteId: org.siteA.id,
      billingUserId: "U-cap",
      amountPaise: 100,
      discountPaise: 0,
      type: "SALE" as const,
      billedAt: t0,
      flags: [],
    })),
  });
  const res = await exportGet(request("GET", exportUrl("bills", "2026-01-01", "2026-01-01"), { token }), ctx("bills"));
  expect(res.status).toBe(400);
  expect(JSON.stringify(await res.json())).toContain("10,000");
});
