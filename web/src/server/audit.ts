import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

export async function audit(
  e: { actorId?: string; action: string; target?: string; deviceId?: string },
  tx: Prisma.TransactionClient = db,
): Promise<void> {
  await tx.auditLog.create({ data: e });
}
