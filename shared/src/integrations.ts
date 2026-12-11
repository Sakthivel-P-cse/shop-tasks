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
