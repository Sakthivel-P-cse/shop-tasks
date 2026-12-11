import { z } from "zod";
import { route } from "@/lib/http";
import { requireApiKey } from "@/server/integrations/api-keys";
import { listRunsForApi } from "@/server/integrations/ext";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date as YYYY-MM-DD").optional();

export const GET = route(async (req) => {
  await requireApiKey(req, "tasks:read");
  const date = dateSchema.parse(new URL(req.url).searchParams.get("date") ?? undefined);
  return Response.json({ runs: await listRunsForApi(date) });
});
