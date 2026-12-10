import type { SiteInput, SiteUpdate } from "@shop/shared";
import type { Site } from "@/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { isPrismaError } from "@/lib/prisma-errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { requireAdmin } from "@/server/auth/require";
import { sitesRepo } from "./repo";

const notFound = () => new AppError("NOT_FOUND", "Site not found");

async function uniqueName<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (e) {
    if (isPrismaError(e, "P2002")) throw new AppError("CONFLICT", "A site with this name already exists");
    throw e;
  }
}

export async function listSites(actor: AuthUser): Promise<Site[]> {
  if (actor.role === "ADMIN") return sitesRepo.list();
  if (actor.role === "MANAGER" && actor.siteId) return sitesRepo.list(actor.siteId);
  throw new AppError("FORBIDDEN", "You are not allowed to do this");
}

export async function getSite(actor: AuthUser, id: string): Promise<Site> {
  // Same answer for "does not exist" and "not yours", so ids reveal nothing.
  if (actor.role !== "ADMIN" && actor.siteId !== id) throw notFound();
  const site = await sitesRepo.find(id);
  if (!site) throw notFound();
  return site;
}

export async function createSite(actor: AuthUser, input: SiteInput): Promise<Site> {
  requireAdmin(actor);
  const site = await uniqueName(() => sitesRepo.create(input));
  await audit({ actorId: actor.id, action: "SITE_CREATED", target: site.id });
  return site;
}

export async function updateSite(actor: AuthUser, id: string, input: SiteUpdate): Promise<Site> {
  requireAdmin(actor);
  await getSite(actor, id);
  const site = await uniqueName(() => sitesRepo.update(id, input));
  await audit({ actorId: actor.id, action: "SITE_UPDATED", target: id });
  return site;
}
