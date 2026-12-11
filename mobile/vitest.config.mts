import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["lib/**/*.test.ts"], env: { EXPO_PUBLIC_API_URL: "http://server" } },
});
