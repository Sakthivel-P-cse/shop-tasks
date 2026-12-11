import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { getRun } from "@/server/tasks/runs.service";

export const GET = route<{ id: string }>(async (req, { id }) =>
  Response.json(await getRun(await requireUser(req), id)),
);
