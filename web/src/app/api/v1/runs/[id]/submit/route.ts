import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { submitRun } from "@/server/tasks/runs.service";

export const POST = route<{ id: string }>(async (req, { id }) =>
  Response.json(await submitRun(await requireUser(req), id, new Date())),
);
