import { db } from "@/lib/db";

export async function audit(e: { actorId?: string; action: string; target?: string; deviceId?: string }): Promise<void> {
  await db.auditLog.create({ data: e });
}
