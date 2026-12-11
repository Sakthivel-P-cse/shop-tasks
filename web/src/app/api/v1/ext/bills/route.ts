import { readText, route } from "@/lib/http";
import { csvConnector } from "@/server/billing/csv-connector";
import { importBills } from "@/server/billing/import";
import { MAX_BYTES } from "@/server/import/service";
import { requireApiKey } from "@/server/integrations/api-keys";

export const POST = route(async (req) => {
  const key = await requireApiKey(req, "bills:write");
  return Response.json(await importBills({ apiKeyName: key.name }, csvConnector.parse(await readText(req, MAX_BYTES))));
});
