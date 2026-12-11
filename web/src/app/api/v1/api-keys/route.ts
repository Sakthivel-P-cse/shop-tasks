import { apiKeyCreateSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { createApiKey, listApiKeys } from "@/server/integrations/api-keys";

export const GET = route(async (req) => Response.json(await listApiKeys(await requireUser(req, { roles: ["ADMIN"] }))));

export const POST = route(async (req) => {
  const user = await requireUser(req, { roles: ["ADMIN"] });
  const { name, scopes } = await parseBody(req, apiKeyCreateSchema);
  return Response.json(await createApiKey(user, name, scopes), { status: 201 });
});
