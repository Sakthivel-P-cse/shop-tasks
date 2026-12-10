import { beforeEach, expect, it, vi } from "vitest";
import { refreshSession, signIn } from "./auth";

const store = vi.hoisted(() => new Map<string, string>());
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => store.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void store.set(k, v),
  deleteItemAsync: async (k: string) => void store.delete(k),
}));
let ids = 0;
vi.mock("expo-crypto", () => ({ randomUUID: () => `device-${++ids}` }));

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => {
  store.clear();
  fetchMock.mockReset();
});

it("keeps the old refresh token when the server sends null", async () => {
  store.set("refreshToken", "r1");
  fetchMock.mockResolvedValue(Response.json({ accessToken: "a2", refreshToken: null }));
  expect(await refreshSession()).toBe(true);
  expect(store.get("refreshToken")).toBe("r1");
  expect(store.get("accessToken")).toBe("a2");
});

it("stays signed in when the network is down", async () => {
  store.set("refreshToken", "r1");
  fetchMock.mockRejectedValue(new TypeError("Network request failed"));
  await expect(refreshSession()).rejects.toThrow();
  expect(store.get("refreshToken")).toBe("r1");
});

it("stays signed in when the server has an error", async () => {
  store.set("refreshToken", "r1");
  fetchMock.mockResolvedValue(new Response("oops", { status: 500 }));
  await expect(refreshSession()).rejects.toThrow();
  expect(store.get("refreshToken")).toBe("r1");
});

it("clears tokens when the server says unauthenticated", async () => {
  store.set("refreshToken", "r1");
  fetchMock.mockResolvedValue(Response.json({ error: { code: "UNAUTHENTICATED", message: "x" } }, { status: 401 }));
  expect(await refreshSession()).toBe(false);
  expect(store.has("refreshToken")).toBe(false);
});

it("sends the same deviceId on every login", async () => {
  fetchMock.mockImplementation(async () => Response.json({ accessToken: "a", refreshToken: "r" }));
  await signIn("9876543210", "password1");
  await signIn("9876543210", "password1");
  const sent = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body as string).deviceId);
  expect(sent[0]).toBeTruthy();
  expect(sent[1]).toBe(sent[0]);
  expect(store.get("refreshToken")).toBe("r");
});
