import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { nudge } from "@/server/tasks/nudge";

export const POST = route<{ id: string }>(async (req, { id }) => {
  await nudge(await requireUser(req), id, new Date());
  return Response.json({ ok: true });
});
