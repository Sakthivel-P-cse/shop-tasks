import { existsSync, readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { isFromServer, portalPages } from "./portal-pages";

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

it("accepts messages from our server, as Android and iOS each report the sender", () => {
  const server = "http://192.168.1.5:3000";
  // Android gives only the origin; iOS gives the page's full address.
  expect(isFromServer(server, server)).toBe(true);
  expect(isFromServer(`${server}/board`, server)).toBe(true);
});

it("ignores messages from anywhere else", () => {
  const server = "http://192.168.1.5:3000";
  for (const other of ["http://192.168.1.5:30000", "http://192.168.1.5:3000.example.com/x", "https://example.com", ""]) {
    expect(isFromServer(other, server)).toBe(false);
  }
});
