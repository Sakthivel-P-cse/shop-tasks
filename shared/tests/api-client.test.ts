import { beforeEach, expect, it, vi } from "vitest";
import { createApiClient } from "../src/api-client";

let refreshed = false;
const unauthenticated = () =>
  Response.json({ error: { code: "UNAUTHENTICATED", message: "x" } }, { status: 401 });
const fetchMock = vi.fn(async () => (refreshed ? Response.json({ ok: true }) : unauthenticated()));
const refresh = vi.fn(async () => (refreshed = true));
const onSignedOut = vi.fn();
const client = createApiClient({
  baseUrl: "http://x/api/v1",
  fetch: fetchMock,
  getAccessToken: async () => null,
  refresh,
  onSignedOut,
});

beforeEach(() => {
  refreshed = false;
  vi.clearAllMocks();
});

it("five expired requests cause exactly one refresh", async () => {
  await Promise.all(Array.from({ length: 5 }, () => client.request("/me")));
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("signs out when refresh fails", async () => {
  refresh.mockResolvedValueOnce(false);
  await expect(client.request("/me")).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  expect(onSignedOut).toHaveBeenCalled();
});

it("stays signed in when the network drops during refresh", async () => {
  refresh.mockRejectedValueOnce(new TypeError("offline"));
  await expect(client.request("/me")).rejects.toThrow("offline");
  expect(onSignedOut).not.toHaveBeenCalled();
});

it("does not refresh on a wrong password", async () => {
  fetchMock.mockResolvedValueOnce(
    Response.json({ error: { code: "INVALID_CREDENTIALS", message: "x" } }, { status: 401 }),
  );
  await expect(client.request("/auth/login")).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  expect(refresh).not.toHaveBeenCalled();
});

it("reports a non-JSON failure as an error", async () => {
  fetchMock.mockResolvedValueOnce(new Response("<html>bad gateway</html>", { status: 502 }));
  await expect(client.request("/me")).rejects.toMatchObject({ code: "INTERNAL", status: 502 });
});
