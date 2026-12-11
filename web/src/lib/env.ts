import { z } from "zod";

export const env = z
  .object({
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32),
    TOTP_ENC_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/),
    APP_ORIGIN: z.url(),
  })
  .parse(process.env);
