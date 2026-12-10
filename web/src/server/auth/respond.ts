import { NextResponse } from "next/server";
import type { Tokens } from "./sessions";
import { ACCESS_TTL_SECONDS } from "./tokens";

const base = { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production" } as const;
const REFRESH_PATH = "/api/v1/auth";

/** Browsers get cookies, never the tokens themselves. */
export function cookieResponse(tokens: Tokens): NextResponse {
  const res = NextResponse.json({ ok: true });
  res.cookies.set("access", tokens.accessToken, { ...base, path: "/", maxAge: ACCESS_TTL_SECONDS });
  // null: another tab already got the new refresh token, so leave the cookie alone.
  if (tokens.refreshToken) {
    res.cookies.set("refresh", tokens.refreshToken, { ...base, path: REFRESH_PATH, maxAge: 30 * 24 * 60 * 60 });
  }
  return res;
}

export function clearedCookieResponse(): NextResponse {
  const res = NextResponse.json({ ok: true });
  res.cookies.set("access", "", { ...base, path: "/", maxAge: 0 });
  res.cookies.set("refresh", "", { ...base, path: REFRESH_PATH, maxAge: 0 });
  return res;
}
