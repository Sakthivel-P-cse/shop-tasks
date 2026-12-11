import { ApiError, createApiClient } from "@shop/shared";
import { inApp, tokenFromApp } from "./app-bridge";

export const api = createApiClient({
  baseUrl: "/api/v1",
  fetch: (url, init) => fetch(url, init),
  // Browsers authenticate with httpOnly cookies. Inside the phone app, the app supplies its token.
  getAccessToken: async () => (inApp() ? (window.shopToken ?? tokenFromApp()) : null),
  refresh: async () => {
    if (inApp()) return Boolean(await tokenFromApp()); // throws if the app has none, so we stay signed in
    const res = await fetch("/api/v1/auth/refresh", { method: "POST" });
    if (res.ok) return true;
    if (res.status === 401) return false;
    throw new ApiError("INTERNAL", "Could not reach the server", res.status);
  },
  onSignedOut: () => {
    // In the app, signing out is the app's job.
    if (!inApp() && window.location.pathname !== "/login") window.location.assign("/login");
  },
});

export const post = <T,>(path: string, body?: unknown, method = "POST") =>
  api.request<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : "Something went wrong");
