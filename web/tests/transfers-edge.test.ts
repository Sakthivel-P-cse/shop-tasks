import { randomUUID } from "node:crypto";
import { transferReceiveSchema } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { boardRuns, failRun, getRun, myRuns } from "@/server/tasks/runs.service";
import { rejectRun } from "@/server/tasks/review.service";
import { submitProof, submitStep } from "@/server/proof/submit";
import { createTransfer, listTransfers, receiveTransfer } from "@/server/transfers/service";
import { actor, makeOrg, makeUser, resetDb } from "./helpers";

const now = new Date("2026-01-02T05:00:00Z");
const SECRET_SENT = 7311; // distinct number, so a match in any response means a leak
let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
  const type = await db.taskType.create({ data: { name: "Receive stock", steps: [{ name: "Count in", proofs: ["CHECK"] }] } });
  await db.triggerRule.create({
    data: { event: "TRANSFER_DISPATCHED", siteId: org.siteB.id, taskTypeId: type.id, title: "Receive stock", dueInMinutes: 1440 },
  });
});
afterAll(() => db.$disconnect());

const shopStaff = () => actor(org.staffB.user);
const godownStaff = () => actor(org.staffA.user);
const items = (sent = SECRET_SENT) => [{ code: "A1", name: "Rice 5kg", sent }];

async function dispatched(sent = SECRET_SENT) {
  const transfer = await createTransfer(godownStaff(), { toSiteId: org.siteB.id, items: items(sent) }, now);
  await submitProof(godownStaff(), transfer.dispatchRunId!, { submissionId: randomUUID(), evidence: [] }, now);
  return db.transfer.findUniqueOrThrow({ where: { id: transfer.id } });
}

const receiveRunId = async (transferId: string) =>
  (await db.transfer.findUniqueOrThrow({ where: { id: transferId } })).receiveRunId!;

/** The receive task is held by the receiving staff member, as after a claim or auto-assign. */
const holdReceiveRun = async (runId: string) => db.taskRun.update({ where: { id: runId }, data: { assigneeId: org.staffB.user.id } });

// QA: the receiving staff never see the sent quantity in transfer or run responses.
it("receiving staff never see the sent quantity in transfer or run responses", async () => {
  const t = await dispatched();
  const runId = await receiveRunId(t.id);
  await holdReceiveRun(runId);
  const responses = [
    await listTransfers(shopStaff()),
    await getRun(shopStaff(), runId),
    await myRuns(shopStaff(), "2026-01-02"),
    await db.notification.findMany({ where: { userId: org.staffB.user.id } }),
  ];
  for (const r of responses) expect(JSON.stringify(r)).not.toContain(String(SECRET_SENT));
});

// QA: plan rule "receiver counts blind". The receive route also allows MANAGER, so a receiving manager should not see sent before counting.
it("a receiving manager counts blind: sent is hidden until the count is made", async () => {
  const managerB = await makeUser({ role: "MANAGER", siteId: org.siteB.id });
  await dispatched();
  const views = await listTransfers(actor(managerB.user));
  expect(JSON.stringify(views)).not.toContain(String(SECRET_SENT));
});

// QA: two receive submissions at the same moment: exactly one may count.
it("receive submitted twice at once counts once", async () => {
  const t = await dispatched();
  const results = await Promise.allSettled([
    receiveTransfer(shopStaff(), t.id, [{ code: "A1", received: SECRET_SENT }], now),
    receiveTransfer(shopStaff(), t.id, [{ code: "A1", received: SECRET_SENT }], now),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
});

// QA: a received transfer cannot be counted again.
it("received transfer cannot be received again", async () => {
  const t = await dispatched();
  await receiveTransfer(shopStaff(), t.id, [{ code: "A1", received: SECRET_SENT }], now);
  await expect(receiveTransfer(shopStaff(), t.id, [{ code: "A1", received: 1 }], now)).rejects.toMatchObject({ code: "CONFLICT" });
  expect((await db.transferItem.findFirstOrThrow({ where: { transferId: t.id } })).received).toBe(SECRET_SENT);
});

// QA: negative, fractional, missing, unknown and duplicated counts are refused.
it("negative, fractional, missing, unknown and duplicate counts are refused", async () => {
  const t = await dispatched();
  expect(transferReceiveSchema.safeParse({ items: [{ code: "A1", received: -1 }] }).success).toBe(false);
  expect(transferReceiveSchema.safeParse({ items: [{ code: "A1", received: 1.5 }] }).success).toBe(false);
  await expect(receiveTransfer(shopStaff(), t.id, [], now)).rejects.toMatchObject({ code: "VALIDATION" });
  await expect(receiveTransfer(shopStaff(), t.id, [{ code: "ZZ", received: 1 }], now)).rejects.toMatchObject({ code: "VALIDATION" });
  await expect(
    receiveTransfer(shopStaff(), t.id, [{ code: "A1", received: 1 }, { code: "A1", received: 1 }], now),
  ).rejects.toMatchObject({ code: "VALIDATION" });
  expect((await db.transfer.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("DISPATCHED");
});

// QA: the receive task cannot be failed through the runs endpoint (POST /runs/:id/fail calls failRun).
it("the receive task cannot be failed to skip the count", async () => {
  const t = await dispatched();
  const runId = await receiveRunId(t.id);
  await holdReceiveRun(runId);
  await expect(failRun(shopStaff(), runId, "no")).rejects.toMatchObject({ code: "CONFLICT" });
});

// QA: consequence of the fail bypass: the stock can never be counted afterwards.
it("after a refused attempt to fail it, the shop can still count the stock", async () => {
  const t = await dispatched();
  const runId = await receiveRunId(t.id);
  await holdReceiveRun(runId);
  await expect(failRun(shopStaff(), runId, "no")).rejects.toThrow();
  await expect(receiveTransfer(shopStaff(), t.id, [{ code: "A1", received: SECRET_SENT }], now)).resolves.toBeDefined();
});

// QA: a manager rejects a counted receive task (a normal review action). The shop must be able to finish it again.
it("a counted receive task cannot be sent back", async () => {
  const managerB = await makeUser({ role: "MANAGER", siteId: org.siteB.id });
  const t = await dispatched();
  const runId = await receiveRunId(t.id);
  await holdReceiveRun(runId);
  await receiveTransfer(shopStaff(), t.id, [{ code: "A1", received: SECRET_SENT }], now);
  await expect(rejectRun(actor(managerB.user), runId, "Count again", now)).rejects.toMatchObject({ code: "CONFLICT" });
});

// QA: two sends of the same dispatch at once make one receive task.
it("dispatch submitted twice at once makes one receive task", async () => {
  const transfer = await createTransfer(godownStaff(), { toSiteId: org.siteB.id, items: items() }, now);
  await Promise.allSettled([
    submitProof(godownStaff(), transfer.dispatchRunId!, { submissionId: randomUUID(), evidence: [] }, now),
    submitProof(godownStaff(), transfer.dispatchRunId!, { submissionId: randomUUID(), evidence: [] }, now),
  ]);
  expect(await db.taskRun.count({ where: { siteId: org.siteB.id } })).toBe(1);
});

// QA: the receiving site's board (managers) and review lists are the only other places runs are listed.
it("the receiving site's board does not show the sent quantity to staff", async () => {
  await dispatched();
  const staffView = await boardRuns(shopStaff(), "2026-01-02").catch((e: unknown) => e);
  expect(JSON.stringify(staffView)).not.toContain(String(SECRET_SENT));
});
