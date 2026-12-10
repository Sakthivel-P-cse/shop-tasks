import type { PublicUser } from "@shop/shared";
import { db } from "@/lib/db";

export const publicFields = {
  id: true,
  name: true,
  phone: true,
  role: true,
  siteId: true,
  jobTitle: true,
  active: true,
} as const;

export interface UsersRepo {
  list(siteId?: string): Promise<PublicUser[]>;
  find(id: string): Promise<PublicUser | null>;
}

export const usersRepo: UsersRepo = {
  list: (siteId) => db.user.findMany({ where: { siteId }, select: publicFields, orderBy: { name: "asc" } }),
  find: (id) => db.user.findUnique({ where: { id }, select: publicFields }),
};
