import { istDateTime } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { giveKudos } from "@/server/ranking/kudos";
import { balance, createReward, decideRedemption, listRedemptions, redeem, setRewardActive } from "@/server/ranking/rewards";
import { actor, makeOrg, makeUser, resetDb } from "./helpers";

afterAll(() => db.$disconnect());

const now = istDateTime("2026-12-09", "10:00");
let org: Awaited<ReturnType<typeof makeOrg>>;

beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});

const admin = () => actor(org.admin.user);
const manager = () => actor(org.managerA.user);
const staff = () => actor(org.staffA.user);

/** Gives the staff member 100 points of kudos (directly, so the test does not depend on kudos rules). */
async function giveStaffA100(): Promise<void> {
  await db.pointEntry.create({ data: { userId: org.staffA.user.id, byId: org.managerA.user.id, points: 100, message: "Thanks", at: now } });
}

async function makeReward(name: string, cost: number): Promise<string> {
  return (await createReward(admin(), { name, cost })).id;
}

it("balance is task points and kudos, minus rewards asked for or given", async () => {
  await giveStaffA100();
  const rewardId = await makeReward("Day off", 60);
  expect(await balance(org.staffA.user.id)).toBe(100);

  const redemption = await redeem(staff(), rewardId);
  expect(await balance(org.staffA.user.id)).toBe(40);

  await decideRedemption(admin(), redemption.id, false);
  expect(await balance(org.staffA.user.id)).toBe(100);

  const again = await redeem(staff(), rewardId);
  await decideRedemption(admin(), again.id, true);
  expect(await balance(org.staffA.user.id)).toBe(40);
});

it("two redemptions at the same time cannot spend more than the balance", async () => {
  const rewardId = await makeReward("Bonus", 60);
  for (let round = 0; round < 10; round++) {
    const { user } = await makeUser({ siteId: org.siteA.id });
    await db.pointEntry.create({ data: { userId: user.id, byId: org.managerA.user.id, points: 100, message: "Thanks", at: now } });
    const asUser = actor(user);

    const results = await Promise.allSettled([redeem(asUser, rewardId), redeem(asUser, rewardId)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { code: "CONFLICT" } });
    expect(await balance(user.id)).toBe(40);
  }
});

it("an inactive reward cannot be redeemed, but a pending request still goes through", async () => {
  await giveStaffA100();
  const rewardId = await makeReward("Voucher", 30);
  const pending = await redeem(staff(), rewardId);

  await setRewardActive(admin(), rewardId, false);
  await expect(redeem(staff(), rewardId)).rejects.toMatchObject({ code: "CONFLICT" });

  const decided = await decideRedemption(admin(), pending.id, true);
  expect(decided).toMatchObject({ status: "APPROVED", cost: 30 });
});

it("a reward costing more than the balance is refused", async () => {
  await giveStaffA100();
  const rewardId = await makeReward("Big prize", 101);
  await expect(redeem(staff(), rewardId)).rejects.toMatchObject({ code: "CONFLICT" });
});

it("only admins create rewards, decide redemptions and see the whole queue", async () => {
  await giveStaffA100();
  const rewardId = await makeReward("Day off", 10);
  await expect(createReward(staff(), { name: "x", cost: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(redeem(admin(), rewardId)).rejects.toMatchObject({ code: "FORBIDDEN" });
  const pending = await redeem(staff(), rewardId);
  await expect(decideRedemption(manager(), pending.id, true)).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect((await listRedemptions(admin())).map((r) => r.id)).toEqual([pending.id]);
  await decideRedemption(admin(), pending.id, true);
  await expect(decideRedemption(admin(), pending.id, false)).rejects.toMatchObject({ code: "CONFLICT" });
});

it("a manager gives kudos to their own staff, up to 30 points a week", async () => {
  await giveKudos(manager(), { userId: org.staffA.user.id, points: 10, message: "Great shift" }, now);
  await giveKudos(manager(), { userId: org.staffA.user.id, points: 10, message: "Great shift" }, now);
  await giveKudos(manager(), { userId: org.staffA.user.id, points: 10, message: "Great shift" }, now);
  await expect(giveKudos(manager(), { userId: org.staffA.user.id, points: 1, message: "One more" }, now))
    .rejects.toMatchObject({ code: "CONFLICT" });

  const nextWeek = istDateTime("2026-12-14", "10:00");
  await giveKudos(manager(), { userId: org.staffA.user.id, points: 1, message: "Next week" }, nextWeek);
  expect(await balance(org.staffA.user.id)).toBe(31);
});

it("kudos cannot go to yourself, to other sites, or from staff", async () => {
  await expect(giveKudos(manager(), { userId: org.managerA.user.id, points: 1, message: "Me" }, now))
    .rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(giveKudos(manager(), { userId: org.staffB.user.id, points: 1, message: "Elsewhere" }, now))
    .rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(giveKudos(staff(), { userId: org.staffB.user.id, points: 1, message: "Me too" }, now))
    .rejects.toMatchObject({ code: "FORBIDDEN" });
});
