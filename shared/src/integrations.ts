import { z } from "zod";

export const apiKeyScopes = ["tasks:read", "users:read", "bills:write"] as const;
export const apiKeyScopeSchema = z.enum(apiKeyScopes);
export type ApiKeyScope = z.infer<typeof apiKeyScopeSchema>;

export const apiKeyCreateSchema = z.object({
  name: z.string().trim().min(1, "Name the key").max(80),
  scopes: z.array(apiKeyScopeSchema).min(1, "Choose at least one scope"),
});
export type ApiKeyCreate = z.input<typeof apiKeyCreateSchema>;

export interface PublicApiKey {
  id: string;
  name: string;
  prefix: string;
  scopes: ApiKeyScope[];
  createdAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
}

export const webhookEvents = ["task.submitted", "task.approved", "delivery.updated", "ticket.updated"] as const;
export const webhookEventSchema = z.enum(webhookEvents);
export type WebhookEvent = z.infer<typeof webhookEventSchema>;

export const webhookCreateSchema = z.object({
  url: z.string().trim().min(1, "Enter the address").max(500),
  events: z.array(webhookEventSchema).min(1, "Choose at least one event"),
});
export type WebhookCreate = z.input<typeof webhookCreateSchema>;

export const billingMapSchema = z.object({
  billingUserId: z.string().trim().min(1, "Enter the billing ID").max(64),
  userId: z.uuid(),
});
export type BillingMap = z.input<typeof billingMapSchema>;
