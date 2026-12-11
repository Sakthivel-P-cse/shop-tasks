import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildOpenApi } from "../scripts/openapi";

const EXT_DIR = fileURLToPath(new URL("../src/app/api/v1/ext", import.meta.url));
const DOC_FILE = fileURLToPath(new URL("../../docs/api.json", import.meta.url));

/** Every ext route file, as the URL path it serves. */
function extRoutes(dir: string, prefix = "/api/v1/ext"): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return extRoutes(path, `${prefix}/${entry.name}`);
    return entry.name === "route.ts" ? [prefix] : [];
  });
}

describe("API document", () => {
  it("every ext route appears in the document", () => {
    expect(Object.keys(buildOpenApi().paths).sort()).toEqual(extRoutes(EXT_DIR).sort());
  });

  it("the committed docs/api.json is up to date", () => {
    expect(JSON.parse(readFileSync(DOC_FILE, "utf8"))).toEqual(JSON.parse(JSON.stringify(buildOpenApi())));
  });
});
