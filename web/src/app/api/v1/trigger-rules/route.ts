import { triggerRuleSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { createRule, listRules } from "@/server/automation/rules.service";

export const GET = route(async (req) => Response.json(await listRules(await requireUser(req))));

export const POST = route(async (req) => {
  const user = await requireUser(req);
  return Response.json(await createRule(user, await parseBody(req, triggerRuleSchema)), { status: 201 });
});
