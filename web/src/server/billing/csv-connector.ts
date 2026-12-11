import { istDateTime, normalizePhone } from "@shop/shared";
import { parse } from "csv-parse/sync";
import { AppError } from "@/lib/errors";
import type { BillingConnector, BillInput } from "./connector";

const REQUIRED = ["externalId", "site", "billingUserId", "amount", "type", "billedAt", "paymentMode"];
const DELIVERY = ["deliveryPhone", "deliveryAddress", "deliveryLat", "deliveryLng"];
const TYPES = ["SALE", "CANCELLED", "REFUND"] as const;
const PAYMENTS = ["CASH", "OTHER"] as const;

type Row = Record<string, string>;
interface RowError {
  row: number;
  message: string;
}

// Paise are stored as a 32-bit number, which allows about 2.1 crore rupees per bill.
const MAX_PAISE = 2_147_483_647;
const money = (v: string): number | undefined => {
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return undefined;
  const paise = Math.round(Number(v) * 100);
  return paise <= MAX_PAISE ? paise : undefined;
};

function toBill(row: number, r: Row): BillInput | string {
  const problems: string[] = [];
  const type = r.type?.toUpperCase();
  const paymentMode = r.paymentMode?.toUpperCase();
  const amount = money(r.amount ?? "");
  const discount = r.discount ? money(r.discount) : 0;
  const when = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(r.billedAt ?? "");
  const billedAt = when ? istDateTime(when[1], when[2]) : null;

  if (!r.externalId) problems.push("externalId is required");
  if (!TYPES.includes(type as (typeof TYPES)[number])) problems.push("type must be SALE, CANCELLED or REFUND");
  if (!PAYMENTS.includes(paymentMode as (typeof PAYMENTS)[number])) problems.push("paymentMode must be CASH or OTHER");
  if (amount === undefined) problems.push("amount must be rupees with at most 2 decimals");
  if (discount === undefined) problems.push("discount must be rupees with at most 2 decimals");
  if (!billedAt || Number.isNaN(billedAt.getTime())) problems.push("billedAt must be YYYY-MM-DD HH:MM (Indian time)");

  let delivery: BillInput["delivery"];
  if (DELIVERY.some((f) => r[f])) {
    const phone = normalizePhone(r.deliveryPhone ?? "");
    const lat = Number(r.deliveryLat);
    const lng = Number(r.deliveryLng);
    if (!r.deliveryAddress) problems.push("deliveryAddress is required with delivery");
    if (!phone) problems.push("deliveryPhone must be an Indian mobile number");
    if (!r.deliveryLat || !r.deliveryLng || !Number.isFinite(lat) || !Number.isFinite(lng)) problems.push("deliveryLat and deliveryLng are required with delivery");
    if (phone && r.deliveryAddress && r.deliveryLat && r.deliveryLng && Number.isFinite(lat) && Number.isFinite(lng)) {
      delivery = { phone, address: r.deliveryAddress, lat, lng };
    }
  }

  if (problems.length) return problems.join("; ");
  return {
    row,
    externalId: r.externalId,
    site: r.site,
    billingUserId: r.billingUserId,
    amount: amount as number,
    discount: discount as number,
    type: type as BillInput["type"],
    billedAt: billedAt as Date,
    paymentMode: paymentMode as BillInput["paymentMode"],
    ...(delivery && { delivery }),
  };
}

/** Reads a billing CSV. Any bad row stops the whole file, and every bad row is listed. */
export const csvConnector: BillingConnector = {
  parse(input) {
    let headers: string[] = [];
    let records: { row: number; r: Row }[];
    try {
      const parsed = parse(input, {
        columns: (h: string[]) => (headers = h.map((c) => c.trim())),
        bom: true,
        skip_empty_lines: true,
        trim: true,
        relax_column_count: true,
        info: true,
      }) as unknown as { record: Row; info: { lines: number } }[];
      records = parsed.map((p) => ({ row: p.info.lines, r: p.record }));
    } catch {
      throw new AppError("VALIDATION", "The file is not a valid CSV");
    }
    if (records.length === 0) throw new AppError("VALIDATION", "The file has no rows");
    if (records.length > 2000) throw new AppError("VALIDATION", "Upload at most 2000 bills at a time");
    const missing = REQUIRED.filter((c) => !headers.includes(c));
    if (missing.length) throw new AppError("VALIDATION", `Missing columns: ${missing.join(", ")}`);

    const errors: RowError[] = [];
    const bills: BillInput[] = [];
    for (const { row, r } of records) {
      const bill = toBill(row, r);
      if (typeof bill === "string") errors.push({ row, message: bill });
      else bills.push(bill);
    }
    const seen = new Set<string>();
    for (const bill of bills) {
      if (seen.has(bill.externalId)) errors.push({ row: bill.row, message: "This bill appears twice in the file" });
      seen.add(bill.externalId);
    }
    if (errors.length) throw new AppError("VALIDATION", "Nothing was imported. Fix these rows", errors.sort((a, b) => a.row - b.row));
    return bills;
  },
};
