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

export const refreshSchema = z.object({ refreshToken: z.string().min(1).max(200).optional() });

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
