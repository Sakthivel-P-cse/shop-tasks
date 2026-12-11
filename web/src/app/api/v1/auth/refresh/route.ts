import { refreshSchema } from "@shop/shared";
import { AppError } from "@/lib/errors";
import { assertSameOrigin, getCookie, route } from "@/lib/http";
import { cookieResponse } from "@/server/auth/respond";
import { refresh } from "@/server/auth/sessions";

export const POST = route(async (req) => {
  const fromCookie = getCookie(req, "refresh");
  if (fromCookie) {
    assertSameOrigin(req);
    return cookieResponse(await refresh(fromCookie, new Date()));
  }
  const body: unknown = await req.json().catch(() => ({}));
  const { refreshToken, deviceId } = refreshSchema.parse(body);
  if (!refreshToken) throw new AppError("UNAUTHENTICATED", "Please log in again");
  return Response.json(await refresh(refreshToken, new Date(), deviceId));
});
