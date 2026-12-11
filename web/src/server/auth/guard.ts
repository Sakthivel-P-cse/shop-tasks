import type { Role } from "@/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { assertSameOrigin, getCookie } from "@/lib/http";
import { limitUser } from "./rate-limit";
import { sessionsRepo } from "./sessions.repo";
import { verifyAccess } from "./tokens";

export interface AuthUser {
  id: string;
  name: string;
  role: Role;
  siteId: string | null;
  sessionId: string;
}

export async function requireUser(
  req: Request,
  opts: { roles?: Role[]; allowIncomplete?: boolean } = {},
): Promise<AuthUser> {
  const bearer = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  const token = bearer ?? getCookie(req, "access");
  if (!bearer && token && req.method !== "GET" && req.method !== "HEAD") assertSameOrigin(req);

  const claims = token ? await verifyAccess(token) : null;
  // Before the database is touched, so a runaway client costs next to nothing.
  if (claims) limitUser(claims.userId, req);
  const session = claims ? await sessionsRepo.findWithUser(claims.sessionId) : null;
  // Checked on every request so that deactivating someone works immediately.
  if (!session || session.revokedAt || session.expiresAt <= new Date() || !session.user.active) {
    throw new AppError("UNAUTHENTICATED", "Please log in again");
  }
  const { user } = session;

  if (!opts.allowIncomplete) {
    if (user.mustChangePassword) throw new AppError("PASSWORD_CHANGE_REQUIRED", "Change your password first");
    if (user.role === "ADMIN" && !user.totpEnabledAt) {
      throw new AppError("TOTP_SETUP_REQUIRED", "Set up two-step login first");
    }
    if (!user.consentAt) throw new AppError("CONSENT_REQUIRED", "Accept the location notice first");
  }
  if (opts.roles && !opts.roles.includes(user.role)) throw new AppError("FORBIDDEN", "You are not allowed to do this");

  return { id: user.id, name: user.name, role: user.role, siteId: user.siteId, sessionId: session.id };
}
