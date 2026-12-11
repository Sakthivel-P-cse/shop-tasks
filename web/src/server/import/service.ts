import { normalizePhone, siteSchema, taskCreateSchema, userCreateSchema, type UserCreate } from "@shop/shared";
import { parse } from "csv-parse/sync";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { isPrismaError } from "@/lib/prisma-errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { generateTempPassword, hashPassword } from "@/server/auth/password";
import { requireAdmin } from "@/server/auth/require";
import { createTask } from "@/server/tasks/tasks.service";

const MAX_ROWS = 500;
export const MAX_BYTES = 1_000_000;

type Row = Record<string, string>;
interface RowError {
  row: number;
  message: string;
}

interface Line {
  /** Line number in the file, counting the header and blank lines. */
  row: number;
  r: Row;
}

function readRows(csv: string, required: string[]): Line[] {
  if (Buffer.byteLength(csv) > MAX_BYTES) throw new AppError("VALIDATION", "The file is larger than 1 MB");
  let rows: Line[];
  let headers: string[] = [];
  try {
    const parsed = parse(csv, {
      columns: (h: string[]) => (headers = h.map((c) => c.trim())),
      bom: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true, // a short row is reported as that row, not as a broken file
      info: true,
    }) as unknown as { record: Row; info: { lines: number } }[];
    rows = parsed.map((p) => ({ row: p.info.lines, r: p.record }));
  } catch {
    throw new AppError("VALIDATION", "The file is not a valid CSV");
  }
  if (rows.length === 0) throw new AppError("VALIDATION", "The file has no rows");
  if (rows.length > MAX_ROWS) throw new AppError("VALIDATION", `Import at most ${MAX_ROWS} rows at a time`);
  const missing = required.filter((c) => !headers.includes(c));
  if (missing.length) throw new AppError("VALIDATION", `Missing columns: ${missing.join(", ")}`);
  return rows;
}

function failIfAny(errors: RowError[]): void {
  if (errors.length) throw new AppError("VALIDATION", "Nothing was imported. Fix these rows", errors);
}

const num = (v: string | undefined) => (v ? Number(v) : undefined);

async function writeAll<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (e) {
    if (isPrismaError(e, "P2002")) throw new AppError("CONFLICT", "Something was added meanwhile. Try again");
    throw e;
  }
}

export async function importSites(actor: AuthUser, csv: string): Promise<{ created: number }> {
  requireAdmin(actor);
  const rows = readRows(csv, ["name", "kind", "lat", "lng"]);
  const taken = new Set((await db.site.findMany({ select: { name: true } })).map((s) => s.name));
  const errors: RowError[] = [];
  const sites = rows.flatMap(({ row, r }) => {
    const parsed = siteSchema.safeParse({
      name: r.name,
      kind: r.kind?.toUpperCase(),
      lat: num(r.lat),
      lng: num(r.lng),
      radiusM: num(r.radiusM),
    });
    if (!parsed.success) {
      errors.push({ row, message: parsed.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ") });
      return [];
    }
    if (taken.has(parsed.data.name)) {
      errors.push({ row, message: "A site with this name already exists" });
      return [];
    }
    taken.add(parsed.data.name);
    return [parsed.data];
  });
  failIfAny(errors);
  await writeAll(() => db.site.createMany({ data: sites }));
  await audit({ actorId: actor.id, action: "SITES_IMPORTED", target: String(sites.length) });
  return { created: sites.length };
}

export async function importUsers(
  actor: AuthUser,
  csv: string,
): Promise<{ created: number; credentials: { name: string; phone: string; tempPassword: string }[] }> {
  requireAdmin(actor);
  const rows = readRows(csv, ["name", "phone", "role", "site"]);
  const sites = new Map((await db.site.findMany()).map((s) => [s.name, s.id]));
  const taken = new Set((await db.user.findMany({ select: { phone: true } })).map((u) => u.phone));
  const errors: RowError[] = [];
  const users = rows.flatMap(({ row, r }): UserCreate[] => {
    const role = r.role?.toUpperCase();
    const siteId = role === "ADMIN" ? null : sites.get(r.site);
    const parsed = userCreateSchema.safeParse({
      name: r.name,
      phone: r.phone,
      role,
      siteId: siteId ?? null,
      jobTitle: r.jobTitle || null,
    });
    const problems = parsed.success ? [] : parsed.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`);
    if (siteId === undefined) problems.push(r.site ? `No site called "${r.site}"` : "Site is required");
    if (parsed.success && taken.has(parsed.data.phone)) problems.push("This phone number is already in use");
    if (!parsed.success || problems.length) {
      errors.push({ row, message: problems.join("; ") });
      return [];
    }
    taken.add(parsed.data.phone);
    return [parsed.data];
  });
  failIfAny(errors);

  const credentials: { name: string; phone: string; tempPassword: string }[] = [];
  const data: (UserCreate & { passwordHash: string })[] = [];
  // One at a time on purpose: password hashing is memory-hungry.
  for (const user of users) {
    const tempPassword = generateTempPassword();
    credentials.push({ name: user.name, phone: user.phone, tempPassword });
    data.push({ ...user, passwordHash: await hashPassword(tempPassword) });
  }
  await writeAll(() => db.user.createMany({ data }));
  await audit({ actorId: actor.id, action: "USERS_IMPORTED", target: String(data.length) });
  return { created: data.length, credentials };
}

export async function importTasks(actor: AuthUser, csv: string, now: Date): Promise<{ created: number }> {
  requireAdmin(actor);
  const rows = readRows(csv, ["title", "details", "taskType", "site", "assigneePhone", "deadline", "repeat"]);

  return db.$transaction(async (tx) => {
    const [types, sites, users] = await Promise.all([
      tx.taskType.findMany({ where: { active: true }, select: { id: true, name: true } }),
      tx.site.findMany({ where: { active: true }, select: { id: true, name: true } }),
      tx.user.findMany({ where: { active: true }, select: { id: true, phone: true, siteId: true } }),
    ]);
    const typeIds = new Map(types.map((type) => [type.name, type.id]));
    const siteIds = new Map(sites.map((site) => [site.name, site.id]));
    const usersByPhone = new Map(users.map((user) => [user.phone, user]));
    const errors: RowError[] = [];
    const tasks = rows.flatMap(({ row, r }) => {
      const taskTypeId = typeIds.get(r.taskType);
      const siteId = siteIds.get(r.site);
      const assignee = r.assigneePhone ? usersByPhone.get(normalizePhone(r.assigneePhone) ?? "") : undefined;
      const parsed = taskCreateSchema.safeParse({
        title: r.title,
        details: r.details ?? "",
        taskTypeId,
        siteId,
        assigneeId: assignee?.id,
        deadlineTime: r.deadline,
        repeat: r.repeat?.toUpperCase(),
      });
      const problems = parsed.success ? [] : parsed.error.issues.map((issue) => {
        switch (issue.path[0]) {
          case "taskTypeId": return `No active task type called "${r.taskType ?? ""}"`;
          case "siteId": return `No active site called "${r.site ?? ""}"`;
          case "deadlineTime": return `deadline: ${issue.message}`;
          default: return `${issue.path.join(".")}: ${issue.message}`;
        }
      });
      if (r.assigneePhone && (!assignee || (siteId && assignee.siteId !== siteId))) {
        problems.push("The assignee must be active at the task site");
      }
      if (problems.length) errors.push({ row, message: problems.join("; ") });
      return parsed.success && !problems.length ? [parsed.data] : [];
    });
    failIfAny(errors);

    for (const task of tasks) await createTask(actor, task, now, tx);
    await audit({ actorId: actor.id, action: "TASKS_IMPORTED", target: String(tasks.length) }, tx);
    return { created: tasks.length };
  }, { timeout: 30_000 });
}
