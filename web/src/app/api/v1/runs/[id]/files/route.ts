import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { runFiles } from "@/server/tasks/runs.service";

export const GET = route<{ id: string }>(async (req, { id }) => Response.json(
  await runFiles(await requireUser(req), id),
  { headers: { "Cache-Control": "private, no-store" } },
));
