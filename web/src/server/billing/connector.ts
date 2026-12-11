/** Money is in paise. A bill with delivery details creates a delivery when it is a new sale. */
export interface BillInput {
  /** Line number in the uploaded file, for error messages. */
  row: number;
  externalId: string;
  site: string;
  billingUserId: string;
  amount: number;
  discount: number;
  type: "SALE" | "CANCELLED" | "REFUND";
  billedAt: Date;
  paymentMode: "CASH" | "OTHER";
  delivery?: { phone: string; address: string; lat: number; lng: number };
}

/** One billing system = one class with this method. Nothing else changes. */
export interface BillingConnector {
  parse(input: string): BillInput[];
}
