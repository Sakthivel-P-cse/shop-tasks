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
