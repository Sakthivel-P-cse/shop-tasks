import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { acceptRun } from "@/server/automation/accept";

export const POST = route<{ id: string }>(async (req, { id }) =>
  Response.json(await acceptRun(await requireUser(req), id, new Date())),
);
