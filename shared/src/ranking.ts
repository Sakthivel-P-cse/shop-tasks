import { z } from "zod";
import { dateSchema } from "./tasks";

export const rankingQuerySchema = z.object({
  period: z.enum(["week", "month"]).default("week"),
  taskTypeId: z.uuid().optional(),
});
export type RankingQuery = z.input<typeof rankingQuerySchema>;

export interface RankedPerson {
  rank: number;
  name: string;
  site: string;
  score: number;
}

export interface RankedSite {
  rank: number;
  name: string;
  score: number;
}

export interface Rankings {
  people: RankedPerson[];
  sites: RankedSite[];
}

export const badgeKindSchema = z.enum(["STREAK_7", "STREAK_30", "ONTIME_100"]);
export type BadgeKind = z.infer<typeof badgeKindSchema>;
export const badgeNames: Record<BadgeKind, string> = {
  STREAK_7: "7 days on time in a row",
  STREAK_30: "30 days on time in a row",
  ONTIME_100: "100 tasks done on time",
};

export interface Progress {
  streak: number;
  balance: number;
  badges: { kind: BadgeKind; earnedAt: string }[];
  /** Last 8 weeks, oldest first. Score is null for a week with no counted tasks. */
  trend: { weekStart: string; score: number | null }[];
}

export const challengeSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(120),
    startDate: dateSchema,
    endDate: dateSchema,
    targetPercent: z.number().int().min(1).max(100),
  })
  .refine((v) => v.endDate >= v.startDate, { message: "The end date must be on or after the start date", path: ["endDate"] });
export type ChallengeInput = z.infer<typeof challengeSchema>;

export interface PublicChallenge extends ChallengeInput {
  id: string;
}

export interface ChallengeStanding {
  rank: number;
  site: string;
  percent: number;
  met: boolean;
}

export const kudosSchema = z.object({
  userId: z.uuid(),
  points: z.number().int().min(1, "Give 1 to 10 points").max(10, "Give 1 to 10 points"),
  message: z.string().trim().min(1, "Write a thank-you message").max(200),
});
export type KudosInput = z.infer<typeof kudosSchema>;

export const rewardSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  cost: z.number().int().min(1, "Cost must be at least 1 point").max(100_000),
});
export type RewardInput = z.infer<typeof rewardSchema>;
export const rewardActiveSchema = z.object({ active: z.boolean() });

export interface PublicReward extends RewardInput {
  id: string;
  active: boolean;
}

export const redeemSchema = z.object({ rewardId: z.uuid() });
export const redemptionDecisionSchema = z.object({ approve: z.boolean() });

export interface PublicRedemption {
  id: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  cost: number;
  createdAt: string;
  reward: { id: string; name: string };
  user: { id: string; name: string };
}

export interface Insights {
  /** Today, per branch. Excused tasks are left out. */
  sites: { name: string; total: number; done: number; late: number; flagged: number }[];
  /** Late or failed three or more times in the last seven days. */
  oftenLate: { title: string; site: string; times: number }[];
  /** Approved within seconds of being sent, five or more times in seven days. Admins only. */
  quickApprovals: { reviewer: string; person: string; times: number }[];
}
