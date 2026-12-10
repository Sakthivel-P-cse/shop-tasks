import { db } from "@/lib/db";

export async function resetDb(): Promise<void> {
  await db.$executeRawUnsafe('TRUNCATE "AuditLog", "Session", "Device", "User", "Site" CASCADE');
}
