import type { Client, Session, User } from "@/generated/prisma/client";
import { db } from "@/lib/db";

export interface SessionsRepo {
  create(data: { id: string; userId: string; client: Client; deviceId?: string; refreshHash: string; expiresAt: Date }): Promise<void>;
  findWithUser(id: string): Promise<(Session & { user: User }) | null>;
  /** Swaps the refresh hash only if it still equals `from`. Returns false if someone else got there first. */
  rotate(id: string, from: string, to: string, now: Date, expiresAt: Date, rescued: boolean): Promise<boolean>;
  revoke(id: string): Promise<void>;
  revokeForUser(userId: string, opts?: { exceptId?: string; client?: Client }): Promise<void>;
}

export const sessionsRepo: SessionsRepo = {
  async create(data) {
    await db.session.create({ data });
  },
  findWithUser: (id) => db.session.findUnique({ where: { id }, include: { user: true } }),
  async rotate(id, from, to, now, expiresAt, rescued) {
    const r = await db.session.updateMany({
      where: { id, refreshHash: from, revokedAt: null },
      data: { refreshHash: to, prevRefreshHash: from, rotatedAt: now, expiresAt, rescued },
    });
    return r.count === 1;
  },
  async revoke(id) {
    await db.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
  },
  async revokeForUser(userId, opts = {}) {
    await db.session.updateMany({
      where: { userId, revokedAt: null, client: opts.client, id: opts.exceptId ? { not: opts.exceptId } : undefined },
      data: { revokedAt: new Date() },
    });
  },
};
