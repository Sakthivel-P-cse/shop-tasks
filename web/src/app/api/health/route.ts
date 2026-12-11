import { db } from "@/lib/db";
import { route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  await db.$queryRaw`SELECT 1`;
  return Response.json({ ok: true });
});
