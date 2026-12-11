import { AppError } from "@/lib/errors";

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20;
// ponytail: per-process counter, use a shared store when running more than one server
const hits = new Map<string, number[]>();

export function limitLogins(req: Request, now = Date.now()): void {
  // Rightmost entry is the one our own proxy added; earlier ones come from the client.
  const ip = req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "unknown";
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    throw new AppError("RATE_LIMITED", "Too many attempts. Wait a minute");
  }
  recent.push(now);
  // Drop only addresses that have gone quiet, never the ones currently being counted.
  if (hits.size > 10_000) {
    for (const [key, times] of hits) if (now - times[times.length - 1] >= WINDOW_MS) hits.delete(key);
  }
  hits.set(ip, recent);
}

// Per signed-in person, never per address: a whole shop shares one. The burst covers opening the app or
// sending a queue saved offline. Reads are generous because the Deliveries page asks for every active
// delivery's position every 30 seconds.
// Scheduled jobs that assign tasks in bulk do not come through here.
const LIMITS = {
  read: { burst: 300, perSecond: 8 },
  write: { burst: 60, perSecond: 1 },
  /** Exports and imports, which are slow for the whole server. */
  bulk: { burst: 5, perSecond: 1 / 12 },
};
const BULK_PATH = /^\/api\/v1\/(export|import|billing\/upload)(\/|$)/;
const IDLE_MS = 5 * 60_000;
// ponytail: counted in this process; move to Redis if the web app ever runs as more than one server
const buckets = new Map<string, { tokens: number; at: number }>();

/** A token bucket per person and kind of request. */
export function limitUser(userId: string, req: Request, now = Date.now()): void {
  const kind = BULK_PATH.test(new URL(req.url).pathname) ? "bulk" : req.method === "GET" || req.method === "HEAD" ? "read" : "write";
  const { burst, perSecond } = LIMITS[kind];
  const key = `${userId}:${kind}`;
  const bucket = buckets.get(key) ?? { tokens: burst, at: now };
  const tokens = Math.min(burst, bucket.tokens + ((now - bucket.at) / 1000) * perSecond);
  if (tokens < 1) {
    const retryAfter = Math.ceil((1 - tokens) / perSecond);
    throw new AppError("RATE_LIMITED", `Too many requests. Try again in ${retryAfter} second${retryAfter === 1 ? "" : "s"}`, { retryAfter });
  }
  // A bucket left alone this long is full again, so forgetting it changes nothing.
  if (buckets.size > 5_000) {
    for (const [k, b] of buckets) if (now - b.at > IDLE_MS) buckets.delete(k);
  }
  buckets.set(key, { tokens: tokens - 1, at: now });
}
