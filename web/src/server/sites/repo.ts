import type { SiteInput, SiteUpdate } from "@shop/shared";
import type { Site } from "@/generated/prisma/client";
import { db } from "@/lib/db";

export interface SitesRepo {
  list(onlyId?: string): Promise<Site[]>;
  find(id: string): Promise<Site | null>;
  create(data: SiteInput): Promise<Site>;
  update(id: string, data: SiteUpdate): Promise<Site>;
}

export const sitesRepo: SitesRepo = {
  list: (onlyId) => db.site.findMany({ where: { id: onlyId }, orderBy: { name: "asc" } }),
  find: (id) => db.site.findUnique({ where: { id } }),
  create: (data) => db.site.create({ data }),
  update: (id, data) => db.site.update({ where: { id }, data }),
};
