import { positionSchema } from "@shop/shared";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { latestPosition, postPosition } from "@/server/delivery/position";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req);
  await postPosition(user, id, await parseBody(req, positionSchema), new Date());
  return Response.json({ ok: true });
});

export const GET = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(req);
  const point = await latestPosition(user, id);
  return Response.json({ position: point ? { ...point, at: point.at.toISOString() } : null });
});
