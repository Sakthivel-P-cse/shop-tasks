import { createHmac } from "node:crypto";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { request } from "node:https";
import { promises as dns, type LookupAddress } from "node:dns";
import { AppError } from "@/lib/errors";

const TIMEOUT_MS = 10_000;

// Addresses a server must never be asked to call: loopback, private, link-local, shared, reserved and mapped forms.
// Two lists: in one list, the IPv4-mapped rule would also match plain IPv4 addresses.
const blockedV4 = new BlockList();
const blockedV6 = new BlockList();
const IPV4_BLOCKED: [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
];
const IPV6_BLOCKED: [string, number][] = [
  ["::", 128],
  ["::1", 128],
  // Older and tunnelling forms that can also carry an internal IPv4 address.
  ["::", 96],
  ["::ffff:0:0:0", 96],
  ["64:ff9b:1::", 48],
  ["2001::", 32],
  // Every IPv4-mapped form, so 127.0.0.1 cannot hide as ::ffff:7f00:1.
  ["::ffff:0:0", 96],
  // NAT64 and 6to4 can carry a private IPv4 address inside.
  ["64:ff9b::", 96],
  ["2002::", 16],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
];
for (const [net, prefix] of IPV4_BLOCKED) blockedV4.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of IPV6_BLOCKED) blockedV6.addSubnet(net, prefix, "ipv6");

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return false;
  return family === 6 ? !blockedV6.check(address, "ipv6") : !blockedV4.check(address, "ipv4");
}

/** Checks a webhook address when it is saved. Only literal IPs can be judged without DNS. */
export function parseWebhookUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError("VALIDATION", "Enter a full web address");
  }
  if (url.protocol !== "https:") throw new AppError("VALIDATION", "Webhooks must use https://");
  if (url.username || url.password) throw new AppError("VALIDATION", "Remove the user name and password from the address");
  if (!url.hostname) throw new AppError("VALIDATION", "Enter a full web address");
  const literal = url.hostname.replace(/^\[(.*)\]$/, "$1");
  if (isIP(literal) && !isPublicAddress(literal)) throw new AppError("VALIDATION", "That address is not public");
  return url;
}

export type Lookup = (hostname: string) => Promise<LookupAddress[]>;
const systemLookup: Lookup = (hostname) => dns.lookup(hostname, { all: true, verbatim: true });

export interface Target {
  hostname: string;
  address: string;
  family: number;
  port: number;
  path: string;
}

/**
 * Resolves the name once, refuses if any answer is not public, and returns the one address to connect to.
 * The connection is pinned to that address (see pinnedLookup), so a second DNS answer cannot change it.
 */
export async function resolveTarget(raw: string, lookup: Lookup = systemLookup): Promise<Target> {
  const url = parseWebhookUrl(raw);
  const hostname = url.hostname.replace(/^\[(.*)\]$/, "$1");
  const found = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : await lookup(hostname);
  if (found.length === 0 || found.some((a) => !isPublicAddress(a.address))) {
    throw new Error("Webhook address is not public");
  }
  const [first] = found;
  return {
    hostname,
    address: first.address,
    family: first.family,
    port: url.port ? Number(url.port) : 443,
    path: `${url.pathname}${url.search}`,
  };
}

/** Answers a connection's DNS question with the address we already checked. Handles both lookup shapes Node uses. */
export function pinnedLookup(address: string, family: number): LookupFunction {
  return (_hostname, options, callback) => {
    if (options.all) callback(null, [{ address, family }]);
    else callback(null, address, family);
  };
}

/** Sends one signed POST. Resolves to the HTTP status. Redirects are not followed; a 3xx is the caller's failure. */
export type Sender = (url: string, body: string, signature: string) => Promise<number>;

export const postSigned: Sender = async (raw, body, signature) => {
  const target = await resolveTarget(raw);
  return new Promise<number>((resolve, reject) => {
    const req = request(
      {
        host: target.hostname,
        port: target.port,
        path: target.path,
        method: "POST",
        lookup: pinnedLookup(target.address, target.family),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
          "x-signature": signature,
        },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on("error", reject);
    req.end(body);
  });
};

export function signBody(secret: string, body: string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}
