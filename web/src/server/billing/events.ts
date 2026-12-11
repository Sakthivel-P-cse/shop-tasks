import type { Prisma } from "@/generated/prisma/client";
import { emit } from "@/server/automation/triggers";
import type { BillInput } from "./connector";

/** A new sale with delivery details makes the delivery task, if the site has a rule for it. */
export async function onBillCreated(bill: BillInput, siteId: string, tx: Prisma.TransactionClient, now = new Date()): Promise<void> {
  if (!bill.delivery) return;
  await emit(
    "BILL_CREATED",
    {
      key: bill.externalId,
      siteId,
      details: `Bill ${bill.externalId}: ${bill.delivery.address}`,
      delivery: bill.delivery,
      cashDue: bill.paymentMode === "CASH" ? bill.amount / 100 : undefined,
      billExternalId: bill.externalId,
    },
    now,
    tx,
  );
}
