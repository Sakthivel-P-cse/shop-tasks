import { z } from "zod";
import { normalizePhone } from "./phone";

export const roleSchema = z.enum(["ADMIN", "MANAGER", "STAFF"]);
export type Role = z.infer<typeof roleSchema>;

export const passwordSchema = z.string().min(8, "Password needs at least 8 characters").max(200);

export const loginSchema = z.object({
  phone: z.string().min(1).max(30).transform((v) => normalizePhone(v) ?? v),
  password: z.string().min(1).max(200),
  client: z.enum(["WEB", "MOBILE"]),
  deviceId: z.string().min(1).max(100).optional(),
  totp: z.string().max(10).optional(),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1).max(200).optional(),
  deviceId: z.string().min(1).max(100).optional(),
});

export const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1).max(200), newPassword: passwordSchema })
  .refine((v) => v.currentPassword !== v.newPassword, {
    message: "The new password must be different",
    path: ["newPassword"],
  });

export const totpConfirmSchema = z.object({ code: z.string().min(1).max(10) });

export interface Me {
  id: string;
  name: string;
  phone: string;
  role: Role;
  siteId: string | null;
  mustChangePassword: boolean;
  totpRequired: boolean;
  consentRequired: boolean;
}

export const CONSENT_TEXT =
  "This app records your location only when you submit a task or check in, and during a delivery while tracking is shown on screen. Your employer uses it to confirm work was done at the right place.";

export const siteSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  kind: z.enum(["SHOP", "GODOWN"]),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radiusM: z.number().int().min(20).max(1000).default(100),
});
export type SiteInput = z.infer<typeof siteSchema>;

// radiusM has no default here, so an edit that omits it keeps the stored value.
export const siteUpdateSchema = siteSchema
  .extend({ radiusM: z.number().int().min(20).max(1000), active: z.boolean() })
  .partial();
export type SiteUpdate = z.infer<typeof siteUpdateSchema>;

export const userCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  phone: z.string().transform((v, ctx) => {
    const phone = normalizePhone(v);
    if (phone) return phone;
    ctx.addIssue({ code: "custom", message: "Not a valid Indian mobile number" });
    return z.NEVER;
  }),
  role: roleSchema,
  siteId: z.string().nullish(),
  jobTitle: z.string().trim().max(60).nullish(),
});
export type UserCreate = z.infer<typeof userCreateSchema>;

export const userUpdateSchema = userCreateSchema.extend({ active: z.boolean() }).partial();
export type UserUpdate = z.infer<typeof userUpdateSchema>;

export interface PublicUser {
  id: string;
  name: string;
  phone: string;
  role: Role;
  siteId: string | null;
  jobTitle: string | null;
  active: boolean;
}
