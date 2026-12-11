import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { claimRun } from "@/server/tasks/runs.service";

export const POST = route<{ id: string }>(async (req, { id }) =>
  Response.json(await claimRun(await requireUser(req), id)),
);
