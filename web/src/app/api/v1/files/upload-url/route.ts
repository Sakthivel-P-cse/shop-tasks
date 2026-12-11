import { z } from "zod";
import { parseBody, route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { newFileKey, storage } from "@/server/storage/storage";

const uploadSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("reference"),
    contentType: z.enum(["image/jpeg", "image/png"]),
    bytes: z.number().int().min(1).max(5 * 1024 * 1024),
  }),
  z.object({
    kind: z.literal("voice"),
    contentType: z.enum(["audio/webm", "audio/mp4"]),
    bytes: z.number().int().min(1).max(3 * 1024 * 1024),
  }),
]);

export const POST = route(async (req) => {
  const user = await requireUser(req, { roles: ["ADMIN", "MANAGER"] });
  const { kind, contentType, bytes } = await parseBody(req, uploadSchema);
  const key = newFileKey(kind, user.id);
  return Response.json({ key, url: await storage.uploadUrl(key, contentType, bytes) });
});
