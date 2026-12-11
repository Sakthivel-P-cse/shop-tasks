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

// Response shapes of the /api/v1/ext routes. They document the API, and the document is generated from them.
const isoTime = z.iso.datetime();

export const extRunSchema = z.object({
  id: z.uuid(),
  date: z.string(),
  status: z.enum(["PENDING", "IN_PROGRESS", "SUBMITTED", "APPROVED", "FAILED", "OVERDUE", "EXCUSED"]),
  dueAt: isoTime,
  submittedAt: isoTime.nullable(),
  reviewedAt: isoTime.nullable(),
  task: z.object({ title: z.string() }),
  site: z.object({ name: z.string() }),
  assignee: z.object({ name: z.string() }).nullable(),
});
export const extRunsResponseSchema = z.object({ runs: z.array(extRunSchema) });

export const extUserSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  role: z.enum(["ADMIN", "MANAGER", "STAFF"]),
  active: z.boolean(),
  billingUserId: z.string().nullable(),
  site: z.object({ name: z.string() }).nullable(),
});
export const extUsersResponseSchema = z.object({ users: z.array(extUserSchema) });

/** What a bill upload returns. The request is text/csv, described in the document. */
export const billImportResultSchema = z.object({
  created: z.number().int(),
  updated: z.number().int(),
  unmapped: z.array(z.string()),
});
