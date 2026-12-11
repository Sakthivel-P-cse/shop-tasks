import { supportLink } from "@shop/shared";
import { expect, it } from "vitest";

it("writes the email with the screen and role filled in, and escapes it", () => {
  const link = supportLink("dev@example.com", { from: "website", screen: "/board?x=1&y=2", role: "MANAGER" });
  expect(link.startsWith("mailto:dev@example.com?subject=")).toBe(true);
  const body = new URL(link).searchParams.get("body");
  expect(body).toContain("Screen: /board?x=1&y=2");
  expect(body).toContain("Role: MANAGER");
});
