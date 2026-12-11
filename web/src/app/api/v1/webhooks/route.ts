import { webhookCreateSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { createWebhook, listWebhooks } from "@/server/integrations/webhooks";

export const GET = route(async (req) => Response.json(await listWebhooks(await requireUser(req, { roles: ["ADMIN"] }))));

export const POST = route(async (req) => {
  const user = await requireUser(req, { roles: ["ADMIN"] });
  return Response.json(await createWebhook(user, await parseBody(req, webhookCreateSchema)), { status: 201 });
});
