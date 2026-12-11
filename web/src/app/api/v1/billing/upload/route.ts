import { readText, route } from "@/lib/http";
import { csvConnector } from "@/server/billing/csv-connector";
import { importBills } from "@/server/billing/import";
import { requireUser } from "@/server/auth/guard";
import { MAX_BYTES } from "@/server/import/service";

export const POST = route(async (req) => {
  const user = await requireUser(req, { roles: ["ADMIN"] });
  return Response.json(await importBills(user, csvConnector.parse(await readText(req, MAX_BYTES))));
});
