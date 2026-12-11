import { loginSchema } from "@shop/shared";
import { assertSameOrigin, parseBody, route } from "@/lib/http";
import { limitLogins } from "@/server/auth/rate-limit";
import { cookieResponse } from "@/server/auth/respond";
import { login } from "@/server/auth/sessions";

export const POST = route(async (req) => {
  limitLogins(req);
  const input = await parseBody(req, loginSchema);
  if (input.client === "WEB") assertSameOrigin(req);
  const tokens = await login(input, new Date());
  return input.client === "WEB" ? cookieResponse(tokens) : Response.json(tokens);
});
