import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { route } from "@/lib/http";
import { tick } from "@/server/jobs/tick";

export const POST = route(async (req) => {
  const received = createHash("sha256").update(req.headers.get("authorization") ?? "").digest();
  const expected = createHash("sha256").update(`Bearer ${env.CRON_SECRET}`).digest();
  if (!timingSafeEqual(received, expected)) throw new AppError("UNAUTHENTICATED", "Invalid scheduler credentials");

  const result = await tick(new Date());
  return Response.json(result, { status: result.failed.length ? 500 : 200 });
});
