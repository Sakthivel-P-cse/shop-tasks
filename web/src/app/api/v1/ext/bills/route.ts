import { AppError } from "@/lib/errors";
import { route } from "@/lib/http";
import { csvConnector } from "@/server/billing/csv-connector";
import { importBills } from "@/server/billing/import";
import { MAX_BYTES } from "@/server/import/service";
import { requireApiKey } from "@/server/integrations/api-keys";

export const POST = route(async (req) => {
  const key = await requireApiKey(req, "bills:write");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) {
    throw new AppError("VALIDATION", "The file is larger than 1 MB");
  }
  return Response.json(await importBills({ apiKeyName: key.name }, csvConnector.parse(await req.text()), new Date()));
});
