import { addDays, istDateTime } from "@shop/shared";
import { stringify } from "csv-stringify/sync";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { AuthUser } from "@/server/auth/guard";
import { requireAdmin } from "@/server/auth/require";
import { visibleTo } from "@/server/tickets/repo";

export const MAX_DAYS = 92;
export const MAX_ROWS = 10_000;
export const EXPORT_LISTS = ["users", "runs", "tickets", "shifts", "bills"] as const;
export type ExportList = (typeof EXPORT_LISTS)[number];

type Cell = string | number | boolean | null;
type Row = Record<string, Cell>;

/** Excel runs a cell starting with these as a formula, so a leading quote makes it text. */
const FORMULA_START = /^[=+\-@\t\r]/;
const neutral = (v: Cell): Cell => (typeof v === "string" && FORMULA_START.test(v) ? `'${v}` : v);

/** Excel reads the BOM as UTF-8, so names in any script show correctly. */
export function toCsv(rows: Row[]): string {
  if (rows.length === 0) return "﻿";
  const columns = Object.keys(rows[0]);
  return `﻿${stringify(rows.map((r) => columns.map((c) => neutral(r[c]))), { header: true, columns })}`;
}

const day = (d: Date | null): string | null => d?.toISOString() ?? null;

function dayRange(from: string, to: string): { gte: Date; lt: Date } {
  return { gte: istDateTime(from, "00:00"), lt: istDateTime(addDays(to, 1), "00:00") };
}

function assertRange(from: string, to: string): void {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (!(days >= 1)) throw new AppError("VALIDATION", "The end date is before the start date");
  if (days > MAX_DAYS) throw new AppError("VALIDATION", `Choose at most ${MAX_DAYS} days`);
}

/** Managers see their own site only, as on screen. Staff cannot export. */
function siteScope(actor: AuthUser): { siteId?: string } {
  if (actor.role === "ADMIN") return {};
  if (actor.role === "MANAGER" && actor.siteId) return { siteId: actor.siteId };
  throw new AppError("FORBIDDEN", "Only managers and admins can export");
}

function capped<T>(rows: T[]): T[] {
  if (rows.length > MAX_ROWS) throw new AppError("VALIDATION", "More than 10,000 rows. Choose fewer days");
  return rows;
}

export async function exportList(actor: AuthUser, list: ExportList, from: string, to: string): Promise<string> {
  assertRange(from, to);
  const take = MAX_ROWS + 1;
  const scope = siteScope(actor);
  switch (list) {
    case "users": {
      const rows = capped(
        await db.user.findMany({
          where: { ...scope, createdAt: dayRange(from, to) },
          orderBy: { name: "asc" },
          take,
          select: { name: true, phone: true, role: true, jobTitle: true, active: true, createdAt: true, site: { select: { name: true } } },
        }),
      );
      return toCsv(rows.map((u) => ({ name: u.name, phone: u.phone, role: u.role, jobTitle: u.jobTitle, site: u.site?.name ?? null, active: u.active, createdAt: day(u.createdAt) })));
    }
    case "runs": {
      const rows = capped(
        await db.taskRun.findMany({
          where: { ...scope, date: { gte: from, lte: to } },
          orderBy: [{ date: "asc" }, { dueAt: "asc" }],
          take,
          select: { date: true, status: true, dueAt: true, submittedAt: true, reviewedAt: true, task: { select: { title: true } }, site: { select: { name: true } }, assignee: { select: { name: true } } },
        }),
      );
      return toCsv(rows.map((r) => ({ date: r.date, site: r.site.name, task: r.task.title, assignee: r.assignee?.name ?? null, status: r.status, dueAt: day(r.dueAt), submittedAt: day(r.submittedAt), reviewedAt: day(r.reviewedAt) })));
    }
    case "tickets": {
      const rows = capped(
        await db.ticket.findMany({
          where: { AND: [visibleTo(actor), { ...scope, createdAt: dayRange(from, to) }] },
          orderBy: { createdAt: "asc" },
          take,
          select: { createdAt: true, category: true, priority: true, status: true, description: true, site: { select: { name: true } }, raisedBy: { select: { name: true } }, assignee: { select: { name: true } } },
        }),
      );
      return toCsv(rows.map((t) => ({ createdAt: day(t.createdAt), site: t.site.name, category: t.category, priority: t.priority, status: t.status, raisedBy: t.raisedBy.name, assignee: t.assignee?.name ?? null, description: t.description })));
    }
    case "shifts": {
      const rows = capped(
        await db.shift.findMany({
          where: { ...scope, date: { gte: from, lte: to } },
          orderBy: [{ date: "asc" }, { checkInAt: "asc" }],
          take,
          select: { date: true, checkInAt: true, checkOutAt: true, incomplete: true, reason: true, site: { select: { name: true } }, user: { select: { name: true } } },
        }),
      );
      return toCsv(rows.map((s) => ({ date: s.date, site: s.site.name, person: s.user.name, checkInAt: day(s.checkInAt), checkOutAt: day(s.checkOutAt), incomplete: s.incomplete, reason: s.reason })));
    }
    case "bills": {
      requireAdmin(actor);
      const rows = capped(
        await db.billRecord.findMany({
          where: { billedAt: dayRange(from, to) },
          orderBy: { billedAt: "asc" },
          take,
          select: { externalId: true, type: true, amountPaise: true, discountPaise: true, billedAt: true, flags: true, billingUserId: true, site: { select: { name: true } }, user: { select: { name: true } } },
        }),
      );
      return toCsv(rows.map((b) => ({ externalId: b.externalId, site: b.site.name, person: b.user?.name ?? null, billingUserId: b.billingUserId, type: b.type, amountPaise: b.amountPaise, discountPaise: b.discountPaise, billedAt: day(b.billedAt), flags: b.flags.join(" ") })));
    }
  }
}
