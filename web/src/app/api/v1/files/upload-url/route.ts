import { z } from "zod";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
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
    kind: z.literal("proof"),
    runId: z.uuid(),
    contentType: z.enum(["image/jpeg", "image/png"]),
    bytes: z.number().int().min(1).max(5 * 1024 * 1024),
  }),
  z.object({
    kind: z.literal("ticket"),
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
  const user = await requireUser(req);
  const input = await parseBody(req, uploadSchema);
  if (input.kind === "proof") {
    // Only the person doing a task, while it is still open, may add a photo to it.
    const run = await db.taskRun.findFirst({
      where: { id: input.runId, assigneeId: user.id, status: { in: ["PENDING", "IN_PROGRESS", "OVERDUE"] } },
      select: { id: true },
    });
    if (!run) throw new AppError("NOT_FOUND", "Run not found");
  } else if (input.kind !== "ticket" && user.role === "STAFF") {
    throw new AppError("FORBIDDEN", "You are not allowed to do this");
  }
  const key = newFileKey(input.kind, user.id);
  return Response.json({ key, url: await storage.uploadUrl(key, input.contentType, input.bytes) });
});
