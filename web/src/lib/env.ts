import { z } from "zod";

export const env = z
  .object({
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32),
    TOTP_ENC_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/),
    APP_ORIGIN: z.url(),
    CRON_SECRET: z.string().min(32),
    DAILY_SUMMARY_AT: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default("23:30"),
    QR_SECRET: z.string().min(32),
    INTEGRITY_REQUIRED: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
    TELEGRAM_BOT_TOKEN: z.string().optional(),
    TELEGRAM_CHAT_ID: z.string().optional(),
    S3_ENDPOINT: z.url(),
    S3_PUBLIC_ENDPOINT: z.url().optional(),
    S3_BUCKET: z.string().min(1),
    S3_ACCESS_KEY: z.string().min(3),
    S3_SECRET_KEY: z.string().min(8),
    S3_REGION: z.string().min(1),
  })
  .parse(process.env);
