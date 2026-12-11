import { z } from "zod";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { setRuleActive } from "@/server/automation/rules.service";

const body = z.object({ active: z.boolean() });

export const PATCH = route<{ id: string }>(async (req, { id }) =>
  Response.json(await setRuleActive(await requireUser(req), id, (await parseBody(req, body)).active)),
);
