import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  billImportResultSchema,
  extRunsResponseSchema,
  extUsersResponseSchema,
} from "@shop/shared";

const json = (schema: z.ZodType) => ({ "application/json": { schema: z.toJSONSchema(schema) } });
const error = (description: string) => ({
  description,
  content: { "application/json": { schema: { type: "object", properties: { error: { type: "object" } } } } },
});
const denied = { "401": error("Missing, unknown or revoked key"), "403": error("The key lacks this scope"), "429": error("More than 60 requests a minute") };

/** The external API. Add each new /api/v1/ext route here; a test fails when one is missing. */
export function buildOpenApi() {
  return {
    openapi: "3.1.0",
    info: {
      title: "Shop Tasks API",
      version: "1.0.0",
      description: "Read tasks and people, and upload bills. Authenticate with an API key from the admin page: Authorization: Bearer <key>.",
    },
    components: {
      securitySchemes: { apiKey: { type: "http", scheme: "bearer" } },
    },
    paths: {
      "/api/v1/ext/runs": {
        get: {
          summary: "Task runs for one day",
          description: "Needs tasks:read. Defaults to today in Indian time.",
          security: [{ apiKey: [] }],
          parameters: [
            { name: "date", in: "query", required: false, schema: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } },
          ],
          responses: { "200": { description: "The runs", content: json(extRunsResponseSchema) }, ...denied },
        },
      },
      "/api/v1/ext/users": {
        get: {
          summary: "People",
          description: "Needs users:read. Passwords and two-step secrets are never included.",
          security: [{ apiKey: [] }],
          responses: { "200": { description: "The people", content: json(extUsersResponseSchema) }, ...denied },
        },
      },
      "/api/v1/ext/bills": {
        post: {
          summary: "Upload bills",
          description:
            "Needs bills:write. Send a CSV (text/csv). Columns: externalId, site, billingUserId, amount (rupees), discount (rupees, optional), type (SALE, CANCELLED or REFUND), billedAt (YYYY-MM-DD HH:MM, Indian time), paymentMode (CASH or OTHER), and optionally deliveryPhone, deliveryAddress, deliveryLat, deliveryLng. One bad row imports nothing. Re-sending a bill changes nothing unless its type changed.",
          security: [{ apiKey: [] }],
          requestBody: { required: true, content: { "text/csv": { schema: { type: "string" } } } },
          responses: {
            "200": { description: "What was imported", content: json(billImportResultSchema) },
            "400": error("A row is invalid; the response lists the rows"),
            ...denied,
          },
        },
      },
    },
  };
}

if (process.argv[1]?.endsWith("openapi.ts")) {
  const out = fileURLToPath(new URL("../../docs/api.json", import.meta.url));
  await writeFile(out, `${JSON.stringify(buildOpenApi(), null, 2)}\n`);
}
