import { ApiError, createApiClient } from "@shop/shared";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";

const BASE = `${process.env.EXPO_PUBLIC_API_URL}/api/v1`;

let signedOutListener: () => void = () => {};
export function onSignedOut(listener: () => void): void {
  signedOutListener = listener;
}

async function clearTokens(): Promise<void> {
  await SecureStore.deleteItemAsync("accessToken");
  await SecureStore.deleteItemAsync("refreshToken");
}

async function deviceId(): Promise<string> {
  const saved = await SecureStore.getItemAsync("deviceId");
  if (saved) return saved;
  const created = Crypto.randomUUID();
  await SecureStore.setItemAsync("deviceId", created);
  return created;
}

interface Tokens {
  accessToken: string;
  refreshToken: string | null;
}

async function save(tokens: Tokens): Promise<void> {
  await SecureStore.setItemAsync("accessToken", tokens.accessToken);
  if (tokens.refreshToken) await SecureStore.setItemAsync("refreshToken", tokens.refreshToken);
}

/** False means the session is over. Throws if the server could not be reached, so we stay signed in. */
export async function refreshSession(): Promise<boolean> {
  const refreshToken = await SecureStore.getItemAsync("refreshToken");
  if (!refreshToken) return false;
  const res = await fetch(`${BASE}/auth/refresh`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refreshToken, deviceId: await deviceId() }),
  });
  if (res.status === 401) {
    await clearTokens();
    return false;
  }
  if (!res.ok) throw new ApiError("INTERNAL", "Could not reach the server", res.status);
  await save((await res.json()) as Tokens);
  return true;
}

export const accessToken = (): Promise<string | null> => SecureStore.getItemAsync("accessToken");

export const api = createApiClient({
  baseUrl: BASE,
  fetch: (url, init) => fetch(url, init as RequestInit),
  getAccessToken: accessToken,
  refresh: refreshSession,
  onSignedOut: () => signedOutListener(),
});

export async function signIn(phone: string, password: string, totp?: string): Promise<void> {
  const res = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phone, password, totp, client: "MOBILE", deviceId: await deviceId() }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
    throw new ApiError(body.error?.code ?? "INTERNAL", body.error?.message ?? "Could not log in", res.status);
  }
  await save((await res.json()) as Tokens);
}

export async function signOut(): Promise<void> {
  try {
    await api.request("/auth/logout", { method: "POST" });
  } catch {
    // Offline: still forget the tokens on this phone.
  } finally {
    await clearTokens();
  }
}
