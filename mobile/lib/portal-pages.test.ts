import { existsSync, readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { portalPages } from "./portal-pages";

const portal = new URL("../../web/src/app/(portal)/", import.meta.url);

it("the app can open every page the website has", () => {
  const onWeb = readdirSync(portal, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(new URL(`${e.name}/page.tsx`, portal)))
    .map((e) => e.name);
  expect(portalPages.map((p) => p.path).sort()).toEqual(onWeb.sort());
});

it("hides from managers the same pages the website does", () => {
  const nav = readFileSync(new URL("nav.tsx", portal), "utf8");
  const adminOnWeb = [...nav.matchAll(/\["\/([\w-]+)", "[^"]+", \w+, true\]/g)].map((m) => m[1]);
  expect(portalPages.filter((p) => "adminOnly" in p).map((p) => p.path).sort()).toEqual(adminOnWeb.sort());
});
