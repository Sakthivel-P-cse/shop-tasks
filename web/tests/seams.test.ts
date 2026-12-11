import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { settleDeliveryStep } from "@/server/delivery/otp";
import { csvConnector } from "@/server/billing/csv-connector";
import { importBills } from "@/server/billing/import";
import { createTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, resetDb } from "./helpers";

let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
  const type = await createTaskType(actor(org.admin.user), {
    name: "Delivery",
    steps: [
      { name: "Pick up", proofs: ["LOCATION"] },
      { name: "Drop", proofs: ["LOCATION", "OTP"] },
    ],
  });
  await db.triggerRule.create({
    data: { event: "BILL_CREATED", siteId: org.siteA.id, taskTypeId: type.id, title: "Deliver order", dueInMinutes: 60 },
  });
});
afterAll(() => db.$disconnect());

const head = "externalId,site,billingUserId,amount,type,billedAt,paymentMode,deliveryPhone,deliveryAddress,deliveryLat,deliveryLng";
const row = "B1,Shop A,u1,250.50,SALE,2026-01-02 10:00,CASH,9876543210,12 Main Road,13.09,80.28";

it("an imported delivery bill makes one delivery task with the customer's details", async () => {
  const bills = csvConnector.parse(`${head}\n${row}`);
  await importBills(actor(org.admin.user), bills);
  await importBills(actor(org.admin.user), bills);
  expect(await db.task.findMany()).toMatchObject([
    { title: "Deliver order", customerPhone: "+919876543210", address: "12 Main Road", cashDue: 250.5, targetLat: 13.09, billExternalId: "B1" },
  ]);
});

it("a bill without delivery details makes no task", async () => {
  await importBills(actor(org.admin.user), csvConnector.parse(`${head}\nB2,Shop A,u1,90,SALE,2026-01-02 10:00,CASH,,,,`));
  expect(await db.task.count()).toBe(0);
});

it("collecting the wrong cash flags the bill", async () => {
  await importBills(actor(org.admin.user), csvConnector.parse(`${head}\n${row}`));
  const run = await db.taskRun.findFirstOrThrow({ include: { task: true } });
  const now = new Date();
  await db.deliveryOtp.create({ data: { runId: run.id, hash: "x", expiresAt: now, sentAt: now } });
  await db.$transaction((tx) => settleDeliveryStep(tx, { id: run.id, siteId: run.siteId, cashDue: run.task.cashDue }, 200, now));
  expect((await db.billRecord.findFirstOrThrow()).flags).toContain("CASH_MISMATCH");
});
