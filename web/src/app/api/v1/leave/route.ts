import { dateSchema } from "@shop/shared";
import { z } from "zod";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { listLeaves, requestLeave } from "@/server/leave/service";

const schema = z.object({ fromDate: dateSchema, toDate: dateSchema });

export const GET = route(async (req) => Response.json(await listLeaves(await requireUser(req))));

export const POST = route(async (req) => {
  const actor = await requireUser(req);
  const { fromDate, toDate } = await parseBody(req, schema);
  return Response.json(await requestLeave(actor, fromDate, toDate), { status: 201 });
});
