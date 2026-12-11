import { describe, expect, it } from "vitest";
import { isPublicAddress, pinnedLookup, postSigned, resolveTarget } from "@/server/integrations/outbound";

describe("isPublicAddress", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::",
    "::1",
    "fe80::1",
    "fc00::1",
    "fd12:3456::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:8.8.8.8",
    "64:ff9b::808:808",
    "not-an-ip",
  ])("refuses %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(["8.8.8.8", "142.250.80.14", "2606:4700:4700::1111"])("allows %s", (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });
});

describe("resolveTarget", () => {
  it("refuses a name that resolves to a private address, even if one answer is public", async () => {
    const mixed = async () => [
      { address: "8.8.8.8", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ];
    await expect(resolveTarget("https://hooks.example.com/in", mixed)).rejects.toThrow("not public");
  });

  it("pins the first checked address and keeps the path and port", async () => {
    const target = await resolveTarget("https://hooks.example.com:8443/in?x=1", async () => [{ address: "8.8.8.8", family: 4 }]);
    expect(target).toEqual({ hostname: "hooks.example.com", address: "8.8.8.8", family: 4, port: 8443, path: "/in?x=1" });
  });

  it("refuses literal private addresses without a lookup", async () => {
    const noLookup = async (): Promise<never> => {
      throw new Error("lookup must not run");
    };
    await expect(resolveTarget("https://[::ffff:7f00:1]/in", noLookup)).rejects.toThrow("not public");
    await expect(resolveTarget("https://[::1]/in", noLookup)).rejects.toThrow("not public");
  });

  it("refuses http, credentials and a missing host", async () => {
    const lookup = async () => [{ address: "8.8.8.8", family: 4 }];
    await expect(resolveTarget("http://hooks.example.com/in", lookup)).rejects.toThrow("https");
    await expect(resolveTarget("https://user:pass@hooks.example.com/in", lookup)).rejects.toThrow("user name");
    await expect(resolveTarget("https://", lookup)).rejects.toThrow("full web address");
  });
});

describe("pinnedLookup", () => {
  it("answers with the checked address whatever name is asked for", async () => {
    const lookup = pinnedLookup("8.8.8.8", 4);
    const single = await new Promise((resolve) => lookup("hooks.example.com", { all: false }, (_err, address, family) => resolve([address, family])));
    expect(single).toEqual(["8.8.8.8", 4]);
    const all = await new Promise((resolve) => lookup("hooks.example.com", { all: true }, (_err, list) => resolve(list)));
    expect(all).toEqual([{ address: "8.8.8.8", family: 4 }]);
  });
});

it("refuses to post to localhost before connecting", async () => {
  await expect(postSigned("https://localhost/in", "{}", "sha256=x")).rejects.toThrow("not public");
});
