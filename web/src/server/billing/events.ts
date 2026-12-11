import type { BillInput } from "./connector";

/**
 * Called for each new sale that has delivery details.
 * Phase 8 will emit BILL_CREATED here, and phase 7 will create the delivery task.
 */
export async function onBillCreated(_bill: BillInput): Promise<void> {
  // Nothing yet.
}
