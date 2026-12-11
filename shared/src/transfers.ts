import { z } from "zod";

export const transferCreateSchema = z.object({
  toSiteId: z.uuid(),
  items: z
    .array(
      z.object({
        code: z.string().trim().min(1, "Code is required").max(64),
        name: z.string().trim().min(1, "Name is required").max(120),
        sent: z.number().int("Use whole numbers").min(1).max(100_000),
      }),
    )
    .min(1, "Add at least one item")
    .max(200)
    .refine((items) => new Set(items.map((i) => i.code)).size === items.length, "Each code can be listed once"),
});
export type TransferCreate = z.infer<typeof transferCreateSchema>;

export const transferReceiveSchema = z.object({
  items: z
    .array(z.object({ code: z.string().min(1).max(64), received: z.number().int().min(0).max(100_000) }))
    .min(1)
    .max(200),
});
export type TransferReceive = z.infer<typeof transferReceiveSchema>;

export interface TransferView {
  id: string;
  fromSite: string;
  toSite: string;
  status: "PENDING" | "DISPATCHED" | "RECEIVED" | "MISMATCH" | "CANCELLED";
  canCancel: boolean;
  createdAt: string;
  /** Left out for the receiving shop, which counts blind. */
  items: { code: string; name: string; sent?: number; received: number | null }[];
}
