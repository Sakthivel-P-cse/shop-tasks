import { istDateTime } from "@shop/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { flagsFor, FLAG_SETTINGS, type FlagSettings } from "@/server/billing/flags";
import type { BillInput } from "@/server/billing/connector";
import { csvConnector } from "@/server/billing/csv-connector";
import { importBills, listBills, mapBillingUser, markReviewed } from "@/server/billing/import";
import { actor, makeOrg, makeUser, resetDb } from "./helpers";

const ist = (date: string, time: string) => istDateTime(date, time);
const settings: FlagSettings = FLAG_SETTINGS;

const base: BillInput = {
  row: 2,
  externalId: "B-1",
  site: "Shop A",
  billingUserId: "U-1",
  amount: 1000,
  discount: 0,
  type: "SALE",
  billedAt: ist("2026-01-01", "12:00"),
  paymentMode: "OTHER",
};

describe("flagsFor", () => {
  it("a normal sale has no flags", () => {
    expect(flagsFor(base, settings)).toEqual([]);
  });

  it("refunds, cancellations, high discounts and out-of-hours bills are flagged", () => {
    expect(flagsFor({ ...base, type: "REFUND" }, settings)).toContain("REFUND");
    expect(flagsFor({ ...base, type: "CANCELLED" }, settings)).toContain("CANCELLED");
    expect(flagsFor({ ...base, amount: 700, discount: 300 }, settings)).toContain("HIGH_DISCOUNT");
    expect(flagsFor({ ...base, amount: 800, discount: 200 }, settings)).not.toContain("HIGH_DISCOUNT");
    expect(flagsFor({ ...base, billedAt: ist("2026-01-01", "23:30") }, settings)).toContain("OUT_OF_HOURS");
    expect(flagsFor({ ...base, billedAt: ist("2026-01-01", "06:59") }, settings)).toContain("OUT_OF_HOURS");
    expect(flagsFor({ ...base, billedAt: ist("2026-01-01", "07:00") }, settings)).toEqual([]);
  });

  it("cash mismatch on a delivery is flagged only when an expected amount is given", () => {
    const delivery = { ...base, paymentMode: "CASH" as const, delivery: { phone: "+919876543210", address: "Door 1", lat: 13, lng: 80 } };
    expect(flagsFor(delivery, settings)).toEqual([]);
    expect(flagsFor(delivery, settings, 900)).toContain("CASH_MISMATCH");
    expect(flagsFor(delivery, settings, 1000)).not.toContain("CASH_MISMATCH");
  });
});

const head = "externalId,site,billingUserId,amount,discount,type,billedAt,paymentMode";
let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());
const admin = () => actor(org.admin.user);

describe("bill import", () => {
  it("the same file twice creates no duplicates", async () => {
    const csv = [head, "B-1,Shop A,U-1,10.00,0,SALE,2026-01-01 12:00,CASH"].join("\n");
    await importBills(admin(), csvConnector.parse(csv));
    const again = await importBills(admin(), csvConnector.parse(csv));
    expect(again.created).toBe(0);
    expect(await db.billRecord.count()).toBe(1);
  });

  it("one bad format row stops the file and every bad row is listed", () => {
    const csv = [
      head,
      "B-1,Shop A,U-1,10.00,0,SALE,2026-01-01 12:00,CASH",
      "B-2,Shop A,U-1,10.00,0,SOLD,2026-01-01 12:00,CASH",
      "B-3,Shop A,U-1,10.005,0,SALE,2026-01-01 12:00,CASH",
    ].join("\n");
    expect(() => csvConnector.parse(csv)).toThrowError(
      expect.objectContaining({ code: "VALIDATION", details: [expect.objectContaining({ row: 3 }), expect.objectContaining({ row: 4 })] }),
    );
  });

  it("a bill naming an unknown site imports nothing", async () => {
    const csv = [head, "B-1,Shop A,U-1,10.00,0,SALE,2026-01-01 12:00,CASH", "B-2,Nowhere,U-1,10.00,0,SALE,2026-01-01 12:00,CASH"].join("\n");
    await expect(importBills(admin(), csvConnector.parse(csv))).rejects.toMatchObject({
      code: "VALIDATION",
      details: [expect.objectContaining({ row: 3 })],
    });
    expect(await db.billRecord.count()).toBe(0);
  });

  it("an unknown billing user is imported with no user and listed for mapping", async () => {
    const csv = [head, "B-1,Shop A,U-9,10.00,0,SALE,2026-01-01 12:00,OTHER"].join("\n");
    const result = await importBills(admin(), csvConnector.parse(csv));
    expect(result.unmapped).toEqual(["U-9"]);
    const bill = await db.billRecord.findUniqueOrThrow({ where: { externalId: "B-1" } });
    expect(bill.userId).toBeNull();
    expect(bill.billingUserId).toBe("U-9");
  });

  it("mapping a billing user links the bills already imported", async () => {
    const csv = [head, "B-1,Shop A,U-9,10.00,0,SALE,2026-01-01 12:00,OTHER"].join("\n");
    await importBills(admin(), csvConnector.parse(csv));
    await mapBillingUser(admin(), "U-9", org.staffA.user.id);
    const bill = await db.billRecord.findUniqueOrThrow({ where: { externalId: "B-1" } });
    expect(bill.userId).toBe(org.staffA.user.id);
  });

  it("a changed type updates the record; a changed amount alone changes nothing", async () => {
    await importBills(admin(), csvConnector.parse([head, "B-1,Shop A,U-1,10.00,0,SALE,2026-01-01 12:00,CASH"].join("\n")));
    await importBills(admin(), csvConnector.parse([head, "B-1,Shop A,U-1,99.00,0,SALE,2026-01-01 12:00,CASH"].join("\n")));
    expect((await db.billRecord.findUniqueOrThrow({ where: { externalId: "B-1" } })).amountPaise).toBe(1000);

    const cancelled = await importBills(
      admin(),
      csvConnector.parse([head, "B-1,Shop A,U-1,10.00,0,CANCELLED,2026-01-01 12:00,CASH"].join("\n")),
    );
    expect(cancelled.updated).toBe(1);
    const bill = await db.billRecord.findUniqueOrThrow({ where: { externalId: "B-1" } });
    expect(bill.type).toBe("CANCELLED");
    expect(bill.flags).toContain("CANCELLED");
  });

  it("a refund in an uploaded file shows up flagged in the audit list", async () => {
    await importBills(admin(), csvConnector.parse([head, "R-1,Shop A,U-1,50.00,0,REFUND,2026-01-01 12:00,CASH"].join("\n")));
    const [row] = await listBills(admin());
    expect(row.flags).toContain("REFUND");
  });

  it("bills from an API key are audited with the key's name", async () => {
    await importBills({ apiKeyName: "Till sync" }, csvConnector.parse([head, "K-1,Shop A,U-1,10.00,0,SALE,2026-01-01 12:00,CASH"].join("\n")));
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "BILLS_IMPORTED" } });
    expect(log.target).toContain("Till sync");
    expect(log.actorId).toBeNull();
  });

  it("only an admin can import or review", async () => {
    const csv = [head, "B-1,Shop A,U-1,10.00,0,SALE,2026-01-01 12:00,CASH"].join("\n");
    await expect(importBills(actor(org.managerA.user), csvConnector.parse(csv))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await importBills(admin(), csvConnector.parse(csv));
    const bill = await db.billRecord.findUniqueOrThrow({ where: { externalId: "B-1" } });
    await expect(markReviewed(actor(org.staffA.user), bill.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await markReviewed(admin(), bill.id);
    expect((await db.billRecord.findUniqueOrThrow({ where: { id: bill.id } })).reviewedById).toBe(org.admin.user.id);
  });
});

describe("csv connector", () => {
  it("reads money in paise and a delivery only when every delivery field is there", () => {
    const [bill] = csvConnector.parse(
      [head + ",deliveryPhone,deliveryAddress,deliveryLat,deliveryLng", "D-1,Shop A,U-1,12.3,1,SALE,2026-01-01 12:00,CASH,9876543210,Door 1,13.08,80.27"].join("\n"),
    );
    expect(bill.amount).toBe(1230);
    expect(bill.discount).toBe(100);
    expect(bill.delivery).toEqual({ phone: "+919876543210", address: "Door 1", lat: 13.08, lng: 80.27 });
    expect(bill.billedAt).toEqual(ist("2026-01-01", "12:00"));
  });

  it("a partial delivery is a row error", () => {
    expect(() =>
      csvConnector.parse([head + ",deliveryPhone,deliveryAddress,deliveryLat,deliveryLng", "D-2,Shop A,U-1,10,0,SALE,2026-01-01 12:00,CASH,9876543210,,,"].join("\n")),
    ).toThrow(expect.objectContaining({ code: "VALIDATION" }));
  });

  it("an empty file is rejected", () => {
    expect(() => csvConnector.parse("")).toThrow();
  });

  it("a user who is not admin cannot see the bills list", async () => {
    await expect(listBills(actor(org.staffA.user))).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

it("a second user with the same billing id cannot be mapped", async () => {
  const other = await makeUser({ siteId: org.siteB.id });
  await mapBillingUser(admin(), "U-5", org.staffA.user.id);
  await expect(mapBillingUser(admin(), "U-5", other.user.id)).rejects.toMatchObject({ code: "CONFLICT" });
});

it("a cancelled bill closes its open delivery task", async () => {
  const type = await db.taskType.create({ data: { name: "Deliver", steps: [{ name: "Drop", proofs: ["CHECK"] }] } });
  await db.triggerRule.create({
    data: { event: "BILL_CREATED", siteId: org.siteA.id, taskTypeId: type.id, title: "Deliver", dueInMinutes: 60 },
  });
  const sale: BillInput = { ...base, delivery: { phone: "+919876543210", address: "Door 1", lat: 13, lng: 80 } };
  await importBills(admin(), [sale]);
  const run = await db.taskRun.findFirstOrThrow({ where: { task: { billExternalId: "B-1" } } });

  await importBills(admin(), [{ ...base, type: "CANCELLED" }]);

  expect(await db.taskRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: "EXCUSED", reason: "Bill cancelled" });
});
