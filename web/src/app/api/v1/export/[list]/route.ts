import { z } from "zod";
import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { EXPORT_LISTS, exportList } from "@/server/integrations/export";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use dates as YYYY-MM-DD");

export const GET = route<{ list: string }>(async (req, { list }) => {
  const user = await requireUser(req, { roles: ["ADMIN", "MANAGER"] });
  const name = z.enum(EXPORT_LISTS).parse(list);
  const params = new URL(req.url).searchParams;
  const from = dateSchema.parse(params.get("from"));
  const to = dateSchema.parse(params.get("to"));
  const csv = await exportList(user, name, from, to);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${name}-${from}-to-${to}.csv"`,
    },
  });
});
