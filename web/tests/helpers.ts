import type { AuthUser } from "@/server/auth/guard";
import { login } from "@/server/auth/sessions";
import type { Role, User } from "@/generated/prisma/client";
import { hashPassword } from "@/server/auth/password";
import { db } from "@/lib/db";

export async function resetDb(): Promise<void> {
  await db.$executeRawUnsafe(
    'TRUNCATE "AuditLog", "Session", "Device", "User", "Site", "TaskType", "Task", "TaskRun", "Leave", "Notification", "ProofNonce", "Submission", "Proof", "ProofAttempt", "Shift", "TicketRoute", "Ticket", "TicketComment", "DeliveryOtp", "Position", "TransferItem", "Transfer", "TriggerRule", "TriggeredEvent", "SpotCheckSetting", "Badge", "Challenge", "PointEntry", "Redemption", "Reward" CASCADE',
  );
  await db.$executeRawUnsafe('TRUNCATE "ApiKey", "Webhook", "WebhookDelivery", "BillRecord" CASCADE');
}

let phoneCounter = 0;
export const nextPhone = (): string => `+9198${String(++phoneCounter).padStart(8, "0")}`;

export async function makeUser(
  over: Partial<{ role: Role; siteId: string; phone: string; mustChangePassword: boolean; consented: boolean }> = {},
): Promise<{ user: User; password: string }> {
  const password = "password-123";
  const user = await db.user.create({
    data: {
      name: "Test User",
      phone: over.phone ?? nextPhone(),
      passwordHash: await hashPassword(password),
      role: over.role ?? "STAFF",
      siteId: over.siteId,
      mustChangePassword: over.mustChangePassword ?? false,
      consentAt: over.consented === false ? null : new Date(),
    },
  });
  return { user, password };
}

export const makeSite = (name: string) =>
  db.site.create({ data: { name, kind: "SHOP", lat: 13.0827, lng: 80.2707 } });

export const t0 = new Date("2026-01-01T10:00:00Z");
export const at = (seconds: number) => new Date(t0.getTime() + seconds * 1000);

export function request(
  method: string,
  path: string,
  o: { token?: string; body?: unknown; headers?: Record<string, string> } = {},
): Request {
  const headers: Record<string, string> = { ...o.headers };
  if (o.token) headers.authorization = `Bearer ${o.token}`;
  const body = o.body === undefined ? undefined : JSON.stringify(o.body);
  if (body) headers["content-type"] = "application/json";
  return new Request(`http://localhost:3000${path}`, { method, headers, body });
}

export async function tokenFor(user: User, password: string): Promise<string> {
  const r = await login({ phone: user.phone, password, client: "WEB" }, new Date());
  return r.accessToken;
}

export const actor = (u: User): AuthUser => ({ id: u.id, name: u.name, role: u.role, siteId: u.siteId, sessionId: "test" });

/** Two sites, an admin, a manager of site A, and one staff member on each site. */
export async function makeOrg() {
  const siteA = await makeSite("Shop A");
  const siteB = await makeSite("Shop B");
  const admin = await makeUser({ role: "ADMIN" });
  const managerA = await makeUser({ role: "MANAGER", siteId: siteA.id });
  const staffA = await makeUser({ siteId: siteA.id });
  const staffB = await makeUser({ siteId: siteB.id });
  return { siteA, siteB, admin, managerA, staffA, staffB };
}
