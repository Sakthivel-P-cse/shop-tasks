import { z } from "zod";

export const triggerRuleSchema = z.object({
  event: z.enum(["TRANSFER_DISPATCHED", "BILL_CREATED"]),
  siteId: z.uuid(),
  taskTypeId: z.uuid(),
  title: z.string().trim().min(1, "Title is required").max(120),
  dueInMinutes: z.number().int().min(1, "Enter at least 1 minute").max(7 * 24 * 60),
  active: z.boolean().optional(),
});
export type TriggerRuleInput = z.infer<typeof triggerRuleSchema>;

export interface PublicTriggerRule {
  id: string;
  event: string;
  siteId: string;
  siteName: string;
  taskTypeId: string;
  taskTypeName: string;
  title: string;
  dueInMinutes: number;
  active: boolean;
}

export const spotCheckSettingSchema = z.object({
  enabled: z.boolean(),
  perWeek: z.number().int().min(0).max(7),
  minutes: z.number().int().min(5).max(120),
});
export type SpotCheckSettingInput = z.infer<typeof spotCheckSettingSchema>;
