import "dotenv/config";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Another checkout can point TEST_DATABASE_URL at its own database so test runs do not clash.
const testDatabase = process.env.TEST_DATABASE_URL ?? "postgresql://shop:shop@localhost:5433/shoptasks_test";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    globalSetup: "./tests/global-setup.ts",
    testTimeout: 20000,
    env: {
      DATABASE_URL: testDatabase,
      JWT_SECRET: "test-secret-test-secret-test-secret",
      TOTP_ENC_KEY: "1111111111111111111111111111111111111111111111111111111111111111",
      APP_ORIGIN: "http://localhost:3000",
      QR_SECRET: "test-qr-secret-at-least-32-characters!",
      CRON_SECRET: "test-cron-secret-at-least-32-characters",
      S3_ENDPOINT: "http://localhost:9000",
      S3_BUCKET: "shop-tasks-private",
      S3_ACCESS_KEY: "shopfiles",
      S3_SECRET_KEY: "shopfiles-local-only",
      S3_REGION: "us-east-1",
    },
  },
});
