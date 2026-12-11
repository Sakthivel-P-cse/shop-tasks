import { istDateTime } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { POST as importTasksPOST } from "@/app/api/v1/import/tasks/route";
import { db } from "@/lib/db";
import { csvConnector } from "@/server/billing/csv-connector";
import { importBills } from "@/server/billing/import";
import { sendDeliveryOtp } from "@/server/delivery/otp";
import { isPublicAddress } from "@/server/integrations/outbound";
import { issueNonce } from "@/server/proof/nonce";
import { checkIn } from "@/server/shifts/service";
import { createTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, resetDb, tokenFor } from "./helpers";

let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

const admin = () => actor(org.admin.user);
const head = "externalId,site,billingUserId,amount,type,billedAt,paymentMode,deliveryPhone,deliveryAddress,deliveryLat,deliveryLng";
const bill = (id: string, type = "SALE") => `${id},Shop A,u1,250,${type},2026-01-02 10:00,CASH,9876543210,Main Road,13.09,80.28`;

async function deliveryRule() {
  const type = await createTaskType(admin(), { name: "Delivery", steps: [{ name: "Drop", proofs: ["LOCATION", "OTP"] }] });
  await db.triggerRule.create({
    data: { event: "BILL_CREATED", siteId: org.siteA.id, taskTypeId: type.id, title: "Deliver", dueInMinutes: 60 },
  });
}

it("a delivery carried to the next day gets a code that still works", async () => {
  await deliveryRule();
  await importBills(admin(), csvConnector.parse(`${head}\n${bill("B1")}`));
  const run = await db.taskRun.findFirstOrThrow();
  await db.taskRun.update({ where: { id: run.id }, data: { date: "2026-01-02" } });
  const nextDay = istDateTime("2026-01-03", "10:30");
  await sendDeliveryOtp(run.id, nextDay, { send: async () => {} });
  expect((await db.deliveryOtp.findUniqueOrThrow({ where: { runId: run.id } })).expiresAt.getTime()).toBeGreaterThan(nextDay.getTime());
});

it("a large bill file still imports", async () => {
  await deliveryRule();
  const rows = Array.from({ length: 1500 }, (_, i) => bill(`L${i}`));
  expect((await importBills(admin(), csvConnector.parse([head, ...rows].join("\n")))).created).toBe(1500);
}, 120_000);

it("a bill file with too many rows is refused with a reason", () => {
  const rows = Array.from({ length: 2001 }, (_, i) => bill(`L${i}`));
  expect(() => csvConnector.parse([head, ...rows].join("\n"))).toThrow(/2000/);
});

it("a refund does not erase a cash mismatch", async () => {
  await importBills(admin(), csvConnector.parse(`${head}\n${bill("B1")}`));
  await db.billRecord.updateMany({ data: { flags: ["CASH_MISMATCH"] } });
  await importBills(admin(), csvConnector.parse(`${head}\n${bill("B1", "REFUND")}`));
  expect((await db.billRecord.findFirstOrThrow()).flags.sort()).toEqual(["CASH_MISMATCH", "REFUND"]);
});

it("check-in verifies the app when that is switched on", async () => {
  const user = org.staffA.user.id;
  const now = new Date();
  const location = { lat: 13.0827, lng: 80.2707, accuracyM: 5, mocked: false };
  const go = async (integrityToken?: string) =>
    checkIn(actor(org.staffA.user), { nonce: await issueNonce(user, "CHECKIN", now), location, integrityToken }, now, {
      integrityRequired: true,
      verifier: { verify: async (t) => (t === "good" ? "OK" : "FAILED") },
    });
  await expect(go()).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(go("bad")).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(go("good")).resolves.toBeTruthy();
});

it("task import is capped by bytes even without a length header", async () => {
  const token = await tokenFor(org.admin.user, org.admin.password);
  await db.user.update({ where: { id: org.admin.user.id }, data: { totpEnabledAt: new Date() } });
  const big = new Blob(["x".repeat(1_100_000)]).stream();
  const res = await importTasksPOST(
    new Request("http://localhost:3000/x", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: big, duplex: "half" } as RequestInit),
  );
  expect((await res.json()).error.message).toContain("1 MB");
});

it.each(["::127.0.0.1", "::ffff:0:127.0.0.1", "64:ff9b:1::1", "2001::1"])("refuses the internal address form %s", (ip) => {
  expect(isPublicAddress(ip)).toBe(false);
});
