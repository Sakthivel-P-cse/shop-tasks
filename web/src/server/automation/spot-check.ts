import { addDays, istDate, type SpotCheckSettingInput } from "@shop/shared";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { isOnLeave } from "@/server/leave/service";
import { notify } from "@/server/notify/service";

const SPOT_TYPE = "Spot check";
/** Ticks run every minute (docker-compose.prod.yml), and the window is 10:00 to 18:00: 480 ticks a day. */
const TICKS_PER_WEEK = 7 * 480;
const HOUR = 60 * 60_000;
const minutesOfDay = (at: Date): number => {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(at)
    .split(":")
    .map(Number);
  return h * 60 + m;
};

/**
 * Surprise photo tasks for checked-in staff, between 10:00 and 18:00 IST. Not within an hour of
 * check-in, not on leave, at most one a day and `perWeek` in seven days. A check is not started when its
 * deadline would fall after 18:00.
 */
export async function runSpotChecks(now: Date, random: () => number = Math.random): Promise<void> {
  const clock = minutesOfDay(now);
  if (clock < 10 * 60) return;
  const date = istDate(now);
  const sites = await db.spotCheckSetting.findMany({ where: { enabled: true }, select: { siteId: true, perWeek: true, minutes: true } });
  for (const site of sites) {
    if (clock + site.minutes > 18 * 60) continue;
    const shifts = await db.shift.findMany({
      where: { siteId: site.siteId, date, checkOutAt: null, user: { role: "STAFF", active: true } },
      select: { userId: true, checkInAt: true },
    });
    for (const shift of shifts) {
      if (now.getTime() < shift.checkInAt.getTime() + HOUR) continue;
      // Spreads about `perWeek` checks over the week, at random times.
      if (random() >= site.perWeek / TICKS_PER_WEEK) continue;
      if (await isOnLeave(shift.userId, date)) continue;
      const today = await db.taskRun.count({ where: { assigneeId: shift.userId, date, task: { taskType: { name: SPOT_TYPE } } } });
      if (today > 0) continue;
      const week = await db.taskRun.count({
        where: { assigneeId: shift.userId, date: { gte: addDays(date, -6), lte: date }, task: { taskType: { name: SPOT_TYPE } } },
      });
      if (week >= site.perWeek) continue;
      await createSpotCheck(shift.userId, site.siteId, site.minutes, now);
    }
  }
}

async function createSpotCheck(userId: string, siteId: string, minutes: number, now: Date): Promise<void> {
  await db.$transaction(async (tx) => {
    const type = await tx.taskType.upsert({
      where: { name: SPOT_TYPE },
      update: {},
      create: { name: SPOT_TYPE, steps: [{ name: "Photo of where you are", proofs: ["PHOTO", "LOCATION"] }] },
      select: { id: true, steps: true },
    });
    const dueAt = new Date(now.getTime() + minutes * 60_000);
    const task = await tx.task.create({
      data: {
        taskTypeId: type.id,
        title: "Spot check",
        details: "Take a photo of where you are now.",
        siteId,
        assigneeId: userId,
        deadlineTime: "23:59",
        repeat: "ONCE",
        startDate: istDate(now),
      },
    });
    const run = await tx.taskRun.create({
      data: {
        taskId: task.id,
        date: istDate(now),
        siteId,
        assigneeId: userId,
        assignedAt: now,
        steps: type.steps as Prisma.InputJsonArray,
        dueAt,
      },
    });
    await notify(userId, { kind: "SPOT_CHECK", title: "Spot check", body: `Take a photo within ${minutes} minutes.`, runId: run.id, dedupeKey: `spot:${run.id}` }, tx);
    await audit({ action: "SPOT_CHECK_CREATED", target: run.id }, tx);
  });
}

export interface SpotCheckRow extends SpotCheckSettingInput {
  siteId: string;
  siteName: string;
}

/** Settings per site. Admins see every site; managers see their own. Off by default. */
export async function listSpotChecks(actor: AuthUser): Promise<SpotCheckRow[]> {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "You are not allowed to change spot checks");
  const sites = await db.site.findMany({
    where: { active: true, ...(actor.role === "ADMIN" ? {} : { id: actor.siteId ?? "none" }) },
    select: { id: true, name: true, spotCheckSetting: true },
    orderBy: { name: "asc" },
  });
  return sites.map((s) => ({
    siteId: s.id,
    siteName: s.name,
    enabled: s.spotCheckSetting?.enabled ?? false,
    perWeek: s.spotCheckSetting?.perWeek ?? 2,
    minutes: s.spotCheckSetting?.minutes ?? 15,
  }));
}

export async function saveSpotCheck(actor: AuthUser, siteId: string, input: SpotCheckSettingInput): Promise<void> {
  if (actor.role === "STAFF") throw new AppError("FORBIDDEN", "You are not allowed to change spot checks");
  if (actor.role === "MANAGER" && actor.siteId !== siteId) throw new AppError("NOT_FOUND", "Site not found");
  const site = await db.site.findUnique({ where: { id: siteId }, select: { id: true } });
  if (!site) throw new AppError("NOT_FOUND", "Site not found");
  await db.spotCheckSetting.upsert({ where: { siteId }, update: input, create: { siteId, ...input } });
  await audit({ actorId: actor.id, action: "SPOT_CHECK_SETTING", target: siteId });
}
