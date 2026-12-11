import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { isPrismaError } from "@/lib/prisma-errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { requireAdmin } from "@/server/auth/require";
import { OPEN_RUN_STATUSES } from "@/server/tasks/repo";
import type { BillInput } from "./connector";
import { onBillCreated } from "./events";
import { FLAG_SETTINGS, flagsFor } from "./flags";

/** A person signs in, or an API key (no user) sends the file. */
export type BillImporter = AuthUser | { apiKeyName: string };

export interface ImportResult {
  created: number;
  /** Existing bills whose type changed, such as to CANCELLED. */
  updated: number;
  /** Billing user IDs with no app user yet. Map them so their bills get a person. */
  unmapped: string[];
}

interface RowError {
  row: number;
  message: string;
}

const isUser = (by: BillImporter): by is AuthUser => "id" in by;

export async function importBills(by: BillImporter, bills: BillInput[]): Promise<ImportResult> {
  if (isUser(by)) requireAdmin(by);
  const sites = new Map((await db.site.findMany({ select: { id: true, name: true } })).map((s) => [s.name, s.id]));
  const existing = new Map(
    (await db.billRecord.findMany({ where: { externalId: { in: bills.map((b) => b.externalId) } }, select: { externalId: true, type: true } }))
      .map((b) => [b.externalId, b]),
  );
  const people = new Map(
    (await db.user.findMany({ where: { billingUserId: { in: bills.map((b) => b.billingUserId) } }, select: { id: true, billingUserId: true } }))
      .map((u) => [u.billingUserId as string, u.id]),
  );

  const errors: RowError[] = [];
  for (const b of bills) {
    if (!sites.has(b.site)) errors.push({ row: b.row, message: `No site called "${b.site}"` });
  }
  if (errors.length) throw new AppError("VALIDATION", "Nothing was imported. Fix these rows", errors);

  const fresh = bills.filter((b) => !existing.has(b.externalId));

  let updated = 0;
  const created = await db.$transaction(async (tx: Prisma.TransactionClient) => {
    const inserted = fresh.length
      ? await tx.billRecord.createManyAndReturn({
          data: fresh.map((b) => ({
            externalId: b.externalId,
            siteId: sites.get(b.site) as string,
            billingUserId: b.billingUserId,
            userId: people.get(b.billingUserId) ?? null,
            amountPaise: b.amount,
            discountPaise: b.discount,
            type: b.type,
            billedAt: b.billedAt,
            flags: flagsFor(b, FLAG_SETTINGS),
          })),
          select: { externalId: true },
          skipDuplicates: true,
        })
      : [];
    // Decided after the insert, so a copy of the same bill arriving at the same moment is not lost.
    // A cancellation or refund is never turned back into a sale by an older copy.
    const added = new Set(inserted.map((r) => r.externalId));
    updated = 0;
    for (const b of bills) {
      if (added.has(b.externalId) || b.type === "SALE") continue;
      const before = await tx.billRecord.findUnique({ where: { externalId: b.externalId }, select: { flags: true } });
      // Flags raised elsewhere (a cash mismatch on delivery) must survive a refund or cancellation.
      const flags = [...new Set([...(before?.flags ?? []), ...flagsFor(b, FLAG_SETTINGS)])];
      const { count } = await tx.billRecord.updateMany({
        where: { externalId: b.externalId, type: { not: b.type } },
        data: { type: b.type, flags, reviewedById: null },
      });
      updated += count;
      // Nobody should deliver, or collect cash for, a bill that no longer stands.
      await tx.taskRun.updateMany({
        where: { task: { billExternalId: b.externalId }, status: { in: OPEN_RUN_STATUSES } },
        data: { status: "EXCUSED", reason: `Bill ${b.type.toLowerCase()}` },
      });
    }
    // In the same transaction: a bill is never saved without its delivery task.
    for (const bill of bills) {
      if (added.has(bill.externalId) && bill.type === "SALE") await onBillCreated(bill, sites.get(bill.site) as string, tx);
    }
    const target = isUser(by) ? `${inserted.length} new, ${updated} changed` : `api-key:${by.apiKeyName}`;
    await audit({ actorId: isUser(by) ? by.id : undefined, action: "BILLS_IMPORTED", target }, tx);
    return new Set(inserted.map((r) => r.externalId));
    // Creating many delivery tasks takes longer than the default 5 seconds.
  }, { timeout: 60_000 });

  return {
    created: created.size,
    updated,
    unmapped: [...new Set(bills.filter((b) => !people.has(b.billingUserId)).map((b) => b.billingUserId))],
  };
}

export async function mapBillingUser(actor: AuthUser, billingUserId: string, userId: string): Promise<void> {
  requireAdmin(actor);
  const person = await db.user.findUnique({ where: { id: userId } });
  if (!person) throw new AppError("NOT_FOUND", "Person not found");
  try {
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { billingUserId } });
      await tx.billRecord.updateMany({ where: { billingUserId, userId: null }, data: { userId } });
      await audit({ actorId: actor.id, action: "BILLING_USER_MAPPED", target: userId }, tx);
    });
  } catch (e) {
    if (isPrismaError(e, "P2002")) throw new AppError("CONFLICT", "That billing ID is already linked to someone");
    throw e;
  }
}

export async function markReviewed(actor: AuthUser, id: string): Promise<void> {
  requireAdmin(actor);
  const bill = await db.billRecord.findUnique({ where: { id } });
  if (!bill) throw new AppError("NOT_FOUND", "Bill not found");
  await db.$transaction(async (tx) => {
    await tx.billRecord.update({ where: { id }, data: { reviewedById: actor.id } });
    await audit({ actorId: actor.id, action: "BILL_REVIEWED", target: id, deviceId: undefined }, tx);
  });
}

export async function listBills(actor: AuthUser) {
  requireAdmin(actor);
  return db.billRecord.findMany({
    orderBy: { billedAt: "desc" },
    take: 200,
    select: {
      id: true,
      externalId: true,
      type: true,
      amountPaise: true,
      discountPaise: true,
      billedAt: true,
      flags: true,
      billingUserId: true,
      reviewedById: true,
      site: { select: { name: true } },
      user: { select: { name: true } },
    },
  });
}
