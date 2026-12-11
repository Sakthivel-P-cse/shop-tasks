import type { PublicRedemption, PublicReward, RewardInput } from "@shop/shared";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { audit } from "@/server/audit";
import type { AuthUser } from "@/server/auth/guard";
import { requireAdmin } from "@/server/auth/require";
import { notify } from "@/server/notify/service";
import { COUNTED_STATUSES, pointsFor } from "./score";

const rewardSelect = { id: true, name: true, cost: true, active: true } satisfies Prisma.RewardSelect;
const redemptionSelect = {
  id: true,
  status: true,
  cost: true,
  createdAt: true,
  reward: { select: { id: true, name: true } },
  user: { select: { id: true, name: true } },
} satisfies Prisma.RedemptionSelect;

type RedemptionRow = Prisma.RedemptionGetPayload<{ select: typeof redemptionSelect }>;
const toPublic = (r: RedemptionRow): PublicRedemption => ({ ...r, createdAt: r.createdAt.toISOString() });

/** Task points plus kudos, minus rewards asked for or already given. */
export async function balance(userId: string, tx: Prisma.TransactionClient = db): Promise<number> {
  const [runs, kudos, spent] = await Promise.all([
    tx.taskRun.findMany({
      where: { assigneeId: userId, status: { in: COUNTED_STATUSES } },
      select: { status: true, dueAt: true, submittedAt: true },
    }),
    tx.pointEntry.aggregate({ where: { userId }, _sum: { points: true } }),
    tx.redemption.aggregate({ where: { userId, status: { in: ["PENDING", "APPROVED"] } }, _sum: { cost: true } }),
  ]);
  const taskPoints = runs.reduce((sum, run) => sum + (pointsFor(run) ?? 0), 0);
  return taskPoints + (kudos._sum.points ?? 0) - (spent._sum.cost ?? 0);
}

/** Everyone sees active rewards; admins also see inactive ones. */
export async function listRewards(actor: AuthUser): Promise<{ balance: number; rewards: PublicReward[] }> {
  const rewards = await db.reward.findMany({
    where: actor.role === "ADMIN" ? {} : { active: true },
    orderBy: [{ cost: "asc" }, { id: "asc" }],
    select: rewardSelect,
  });
  return { balance: await balance(actor.id), rewards };
}

export async function createReward(actor: AuthUser, input: RewardInput): Promise<PublicReward> {
  requireAdmin(actor);
  const reward = await db.reward.create({ data: input, select: rewardSelect });
  await audit({ actorId: actor.id, action: "REWARD_CREATED", target: reward.id });
  return reward;
}

export async function setRewardActive(actor: AuthUser, id: string, active: boolean): Promise<PublicReward> {
  requireAdmin(actor);
  const { count } = await db.reward.updateMany({ where: { id }, data: { active } });
  if (!count) throw new AppError("NOT_FOUND", "Reward not found");
  await audit({ actorId: actor.id, action: active ? "REWARD_ACTIVATED" : "REWARD_DEACTIVATED", target: id });
  return db.reward.findUniqueOrThrow({ where: { id }, select: rewardSelect });
}

export async function redeem(actor: AuthUser, rewardId: string): Promise<PublicRedemption> {
  if (actor.role !== "STAFF") throw new AppError("FORBIDDEN", "Only staff can ask for rewards");
  return db.$transaction(async (tx) => {
    // Locks the person's row, so two requests at once cannot both spend the same points.
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${actor.id} FOR UPDATE`;
    const reward = await tx.reward.findUnique({ where: { id: rewardId } });
    if (!reward) throw new AppError("NOT_FOUND", "Reward not found");
    if (!reward.active) throw new AppError("CONFLICT", "This reward is no longer available");
    if ((await balance(actor.id, tx)) < reward.cost) {
      throw new AppError("CONFLICT", "You do not have enough points for this reward");
    }
    const redemption = await tx.redemption.create({
      data: { userId: actor.id, rewardId, cost: reward.cost },
      select: redemptionSelect,
    });
    await audit({ actorId: actor.id, action: "REDEMPTION_REQUESTED", target: redemption.id }, tx);
    return toPublic(redemption);
  });
}

/** Admins see the requests waiting for a decision; everyone else sees their own. */
export async function listRedemptions(actor: AuthUser): Promise<PublicRedemption[]> {
  const rows = await db.redemption.findMany({
    where: actor.role === "ADMIN" ? { status: "PENDING" } : { userId: actor.id },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: redemptionSelect,
  });
  return rows.map(toPublic);
}

/** Only a pending request can be decided. Rejecting gives the points back, because the balance no longer counts it. */
export async function decideRedemption(actor: AuthUser, id: string, approve: boolean): Promise<PublicRedemption> {
  requireAdmin(actor);
  const status = approve ? "APPROVED" : "REJECTED";
  return db.$transaction(async (tx) => {
    const existing = await tx.redemption.findUnique({ where: { id }, select: redemptionSelect });
    if (!existing) throw new AppError("NOT_FOUND", "Redemption not found");
    const { count } = await tx.redemption.updateMany({
      where: { id, status: "PENDING" },
      data: { status, decidedById: actor.id },
    });
    if (!count) throw new AppError("CONFLICT", "This request was already decided");
    await notify(existing.user.id, {
      kind: "REDEMPTION",
      title: approve ? "Reward approved" : "Reward not approved",
      body: existing.reward.name,
      dedupeKey: `redemption:${id}:${status}`,
    }, tx);
    await audit({ actorId: actor.id, action: `REDEMPTION_${status}`, target: id }, tx);
    return toPublic(await tx.redemption.findUniqueOrThrow({ where: { id }, select: redemptionSelect }));
  });
}
