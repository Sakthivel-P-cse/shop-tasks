import { AppError } from "@/lib/errors";
import { route } from "@/lib/http";
import { csvConnector } from "@/server/billing/csv-connector";
import { importBills } from "@/server/billing/import";
import { requireUser } from "@/server/auth/guard";
import { MAX_BYTES } from "@/server/import/service";

export const POST = route(async (req) => {
  const user = await requireUser(req, { roles: ["ADMIN"] });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) {
    throw new AppError("VALIDATION", "The file is larger than 1 MB");
  }
  return Response.json(await importBills(user, csvConnector.parse(await req.text()), new Date()));
});
