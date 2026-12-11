import type { BillInput } from "./connector";

export interface FlagSettings {
  /** A discount above this share of the gross amount is flagged. */
  maxDiscountPercent: number;
  /** Shop hours in Indian time: from this hour, up to but not including the end hour. */
  openFromHour: number;
  openUntilHour: number;
}

export const FLAG_SETTINGS: FlagSettings = { maxDiscountPercent: 20, openFromHour: 7, openUntilHour: 23 };

const IST_OFFSET_MS = 330 * 60_000;

function inShopHours(at: Date, s: FlagSettings): boolean {
  const ist = new Date(at.getTime() + IST_OFFSET_MS);
  const hour = ist.getUTCHours() + ist.getUTCMinutes() / 60;
  return hour >= s.openFromHour && hour < s.openUntilHour;
}

/**
 * expectedCashPaise comes from the delivery task (phase 7). Until it is wired, pass nothing and no cash check runs.
 */
export function flagsFor(bill: BillInput, s: FlagSettings, expectedCashPaise?: number): string[] {
  const flags: string[] = [];
  if (bill.type === "CANCELLED") flags.push("CANCELLED");
  if (bill.type === "REFUND") flags.push("REFUND");
  const gross = bill.amount + bill.discount;
  // Integers only: discount * 100 > gross * percent, so no float rounding.
  if (gross > 0 && bill.discount * 100 > gross * s.maxDiscountPercent) flags.push("HIGH_DISCOUNT");
  if (!inShopHours(bill.billedAt, s)) flags.push("OUT_OF_HOURS");
  if (bill.delivery && bill.paymentMode === "CASH" && expectedCashPaise !== undefined && expectedCashPaise !== bill.amount) {
    flags.push("CASH_MISMATCH");
  }
  return flags;
}
