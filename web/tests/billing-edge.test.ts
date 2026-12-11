import { parse } from "csv-parse/sync";
import { istDate, istDateTime } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { GET as exportGet } from "@/app/api/v1/export/[list]/route";
import { POST as billsUpload } from "@/app/api/v1/billing/upload/route";
import { db } from "@/lib/db";
import { csvConnector } from "@/server/billing/csv-connector";
import { importBills } from "@/server/billing/import";
import { createTask } from "@/server/tasks/tasks.service";
import { raiseTicket } from "@/server/tickets/service";
import { actor, makeOrg, makeUser, request, resetDb, t0, tokenFor } from "./helpers";

let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

const today = istDate(new Date());
const admin = () => actor(org.admin.user);
const head = "externalId,site,billingUserId,amount,discount,type,billedAt,paymentMode";
const ctx = (list: string) => ({ params: Promise.resolve({ list }) });
const exportUrl = (list: string, from: string, to: string) => `/api/v1/export/${list}?from=${from}&to=${to}`;

async function adminToken() {
  const token = await tokenFor(org.admin.user, org.admin.password);
  await db.user.update({ where: { id: org.admin.user.id }, data: { totpEnabledAt: new Date() } });
  return token;
}

/** Users are filtered by creation day (real clock); runs, tickets, shifts and bills use the fixed test clock t0. */
const windowFor = (list: string): [string, string] => (list === "users" ? [today, today] : ["2026-01-01", "2026-01-01"]);

function billUpload(token: string, body: string): Request {
  return new Request("http://localhost:3000/api/v1/billing/upload", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "text/csv" },
    body,
  });
}

async function exportAs(token: string, list: string): Promise<string> {
  const [from, to] = windowFor(list);
  const res = await exportGet(request("GET", exportUrl(list, from, to), { token }), ctx(list));
  expect(res.status).toBe(200);
  return res.text();
}

/** Every cell that a spreadsheet would read as a formula must start with a quote. */
function unsafeCells(csv: string): string[] {
  const rows = parse(csv, { bom: true, skip_empty_lines: true }) as string[][];
  return rows.flat().filter((cell) => /^[=+\-@\t\r]/.test(cell));
}

// Manager scope and secrets

it("a manager's users export has no staff from another site and no password hash", async () => {
  const other = await makeUser({ siteId: org.siteB.id });
  await db.user.update({ where: { id: other.user.id }, data: { name: "Other Site Person", totpSecretEnc: "enc-secret", totpEnabledAt: new Date() } });
  const token = await tokenFor(org.managerA.user, org.managerA.password);
  const csv = await exportAs(token, "users");
  expect(csv).toContain(org.staffA.user.name);
  expect(csv).not.toContain("Other Site Person");
  expect(csv).not.toContain("$argon2");
  expect(csv).not.toContain("enc-secret");
});

it("a manager's shifts and runs export holds their own site only", async () => {
  await db.shift.create({ data: { userId: org.staffA.user.id, siteId: org.siteA.id, date: "2026-01-01", checkInAt: t0, reason: "A-SHIFT" } });
  await db.shift.create({ data: { userId: org.staffB.user.id, siteId: org.siteB.id, date: "2026-01-01", checkInAt: t0, reason: "B-SHIFT" } });
  const token = await tokenFor(org.managerA.user, org.managerA.password);
  const csv = await exportAs(token, "shifts");
  expect(csv).toContain("A-SHIFT");
  expect(csv).not.toContain("B-SHIFT");
});

it("a manager's tickets export holds no other site's ticket", async () => {
  await raiseTicket(actor(org.staffB.user), { category: "EQUIPMENT", priority: "LOW", description: "B-TICKET" }, t0);
  const token = await tokenFor(org.managerA.user, org.managerA.password);
  const csv = await exportAs(token, "tickets");
  expect(csv).not.toContain("B-TICKET");
});

it("a manager's runs export holds no other site's task title", async () => {
  const taskType = await db.taskType.create({ data: { name: "QA sweep", steps: [{ name: "Sweep", proofs: ["CHECK"] }] } });
  for (const [who, title] of [
    [org.staffA, "A-TASK"],
    [org.staffB, "B-TASK"],
  ] as const) {
    await createTask(
      admin(),
      {
        taskTypeId: taskType.id,
        siteId: who.user.siteId!,
        assigneeId: who.user.id,
        title,
        details: "",
        deadlineTime: "23:00",
        repeat: "ONCE",
        startToday: true,
      },
      t0,
    );
  }
  const token = await tokenFor(org.managerA.user, org.managerA.password);
  const csv = await exportAs(token, "runs");
  expect(csv).toContain("A-TASK");
  expect(csv).not.toContain("B-TASK");
});

// Formula injection in every list (admin sees everything)

it("no exported cell in any list starts with = + - @ unquoted", async () => {
  await db.user.update({ where: { id: org.staffA.user.id }, data: { name: "=1+1" } });
  await db.shift.create({ data: { userId: org.staffA.user.id, siteId: org.siteA.id, date: "2026-01-01", checkInAt: t0, reason: "@SUM(1)" } });
  await raiseTicket(actor(org.staffA.user), { category: "EQUIPMENT", priority: "LOW", description: "=cmd|' /C calc'!A0" }, t0);
  const taskType = await db.taskType.create({ data: { name: "QA formula", steps: [{ name: "Sweep", proofs: ["CHECK"] }] } });
  await createTask(
    admin(),
    {
      taskTypeId: taskType.id,
      siteId: org.siteA.id,
      assigneeId: org.staffA.user.id,
      title: "-2+3 task",
      details: "",
      deadlineTime: "23:00",
      repeat: "ONCE",
      startToday: true,
    },
    t0,
  );
  await importBills(admin(), csvConnector.parse([head, "=B-1,Shop A,@U-1,10.00,0,SALE,2026-01-01 12:00,CASH"].join("\n")));
  const token = await adminToken();
  for (const list of ["users", "runs", "tickets", "shifts", "bills"]) {
    const csv = await exportAs(token, list);
    expect(unsafeCells(csv), `list ${list}`).toEqual([]);
  }
});

// Billing: duplicates, changed type, money

it("the same bill file uploaded twice at the same time creates one record each", async () => {
  for (let i = 0; i < 5; i++) {
    const csv = [head, `QA-${i},Shop A,U-1,10.00,0,SALE,2026-01-01 12:00,CASH`].join("\n");
    const [a, b] = await Promise.all([importBills(admin(), csvConnector.parse(csv)), importBills(admin(), csvConnector.parse(csv))]);
    expect(a.created + b.created, `round ${i}`).toBe(1);
    expect(await db.billRecord.count({ where: { externalId: `QA-${i}` } })).toBe(1);
  }
});

it("a SALE later sent as CANCELLED becomes CANCELLED and flagged, with no second record", async () => {
  await importBills(admin(), csvConnector.parse([head, "QA-S,Shop A,U-1,10.00,0,SALE,2026-01-01 12:00,CASH"].join("\n")));
  const again = await importBills(admin(), csvConnector.parse([head, "QA-S,Shop A,U-1,10.00,0,CANCELLED,2026-01-01 12:00,CASH"].join("\n")));
  expect(again).toMatchObject({ created: 0, updated: 1 });
  const rows = await db.billRecord.findMany({ where: { externalId: "QA-S" } });
  expect(rows).toHaveLength(1);
  expect(rows[0].type).toBe("CANCELLED");
  expect(rows[0].flags).toContain("CANCELLED");
});

it.each(["-5", "10.001", "1,000", "1e3", "abc", "5.", "+5", " ", "0x10"])("bad money value %j is a row error", (amount) => {
  const line = `QA-M,Shop A,U-1,"${amount}",0,SALE,2026-01-01 12:00,CASH`;
  expect(() => csvConnector.parse([head, line].join("\n"))).toThrowError(expect.objectContaining({ code: "VALIDATION" }));
});

it.each(["-5", "1,000"])("bad discount value %j is a row error", (discount) => {
  const line = `QA-D,Shop A,U-1,10.00,"${discount}",SALE,2026-01-01 12:00,CASH`;
  expect(() => csvConnector.parse([head, line].join("\n"))).toThrowError(expect.objectContaining({ code: "VALIDATION" }));
});

it.each(["99999999999", "21474836.48", "1" + "0".repeat(400)])("a huge amount %s is refused as a row error, not a crash", async (amount) => {
  const token = await adminToken();
  const csv = [head, `QA-H,Shop A,U-1,${amount},0,SALE,2026-01-01 12:00,CASH`].join("\n");
  const res = await billsUpload(billUpload(token, csv));
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ error: { code: "VALIDATION" } });
  expect(await db.billRecord.count()).toBe(0);
});

it("a SALE and a CANCELLED for the same new bill, sent at once, never loses the cancellation", async () => {
  const lost: string[] = [];
  for (let i = 0; i < 5; i++) {
    const sale = [head, `QA-R${i},Shop A,U-1,10.00,0,SALE,2026-01-01 12:00,CASH`].join("\n");
    const cancel = [head, `QA-R${i},Shop A,U-1,10.00,0,CANCELLED,2026-01-01 12:00,CASH`].join("\n");
    const outcomes = await Promise.allSettled([importBills(admin(), csvConnector.parse(sale)), importBills(admin(), csvConnector.parse(cancel))]);
    const row = await db.billRecord.findUniqueOrThrow({ where: { externalId: `QA-R${i}` } });
    const cancelFailed = outcomes[1].status === "rejected";
    const cancelReported = outcomes[1].status === "fulfilled" && (outcomes[1].value.created + outcomes[1].value.updated) > 0;
    if (row.type !== "CANCELLED" && !cancelFailed && !cancelReported) lost.push(`round ${i}: stored ${row.type}`);
  }
  expect(lost).toEqual([]);
});

it("a bill file over 1 MB is refused even when sent without a content-length header", async () => {
  const token = await adminToken();
  const rows = [head];
  for (let i = 0; i < 1000; i++) rows.push(`QA-${"x".repeat(1000)}${i},Shop A,U-1,10.00,0,SALE,2026-01-01 12:00,CASH`);
  const body = new TextEncoder().encode(rows.join("\n"));
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(body);
      controller.close();
    },
  });
  const req = new Request("http://localhost:3000/api/v1/billing/upload", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "text/csv" },
    body: stream,
    duplex: "half",
  } as RequestInit & { duplex: "half" });
  const res = await billsUpload(req);
  expect(res.status).toBe(400);
  expect(await db.billRecord.count()).toBe(0);
});

it("an oversize declared content-length is refused", async () => {
  const token = await adminToken();
  const req = new Request("http://localhost:3000/api/v1/billing/upload", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "text/csv", "content-length": "2000000" },
    body: [head, `QA-L,Shop A,U-1,10.00,0,SALE,2026-01-01 12:00,CASH`].join("\n"),
  });
  expect((await billsUpload(req)).status).toBe(400);
});

it("the bill time is read as Indian time", () => {
  expect(istDateTime("2026-01-01", "12:00").toISOString()).toBe("2026-01-01T06:30:00.000Z");
});
