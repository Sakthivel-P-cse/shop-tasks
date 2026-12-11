import { z } from "zod";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { setTaskActive } from "@/server/tasks/tasks.service";

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req);
  const { active } = await parseBody(req, z.object({ active: z.boolean() }));
  return Response.json(await setTaskActive(user, id, active));
});
