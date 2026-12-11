import { dateSchema, istDate } from "@shop/shared";
import { z } from "zod";
import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { boardRuns, myRuns, reviewRuns } from "@/server/tasks/runs.service";

const querySchema = z.object({
  date: dateSchema.optional(),
  view: z.enum(["board", "review"]).optional(),
});

export const GET = route(async (req) => {
  const actor = await requireUser(req);
  const { view, date = istDate(new Date()) } = querySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  if (view === "review") return Response.json(await reviewRuns(actor));
  return Response.json(await (view === "board" ? boardRuns(actor, date) : myRuns(actor, date)));
});
