import { excuseRun } from "@/server/tasks/review.service";
import { failRun } from "@/server/tasks/runs.service";
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, expect, it } from "vitest";
import { reassignIgnored } from "@/server/jobs/reassign";
import { db } from "@/lib/db";
import { cancelTransfer, createTransfer, listTransfers, receiveTransfer } from "@/server/transfers/service";
import { submitProof } from "@/server/proof/submit";
import { actor, makeOrg, makeUser, resetDb } from "./helpers";


const now = new Date("2026-01-02T05:00:00Z");
let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
  // A dispatch makes the receive task through a trigger rule for the receiving site.
  const type = await db.taskType.create({ data: { name: "Receive stock", steps: [{ name: "Count in", proofs: ["CHECK"] }] } });
  await db.triggerRule.create({
    data: { event: "TRANSFER_DISPATCHED", siteId: org.siteB.id, taskTypeId: type.id, title: "Receive stock", dueInMinutes: 1440 },
  });
});
afterAll(() => db.$disconnect());

const shopStaff = () => actor(org.staffB.user);
const godownStaff = () => actor(org.staffA.user);
const items = (sent = 10) => [{ code: "A1", name: "Rice 5kg", sent }];

/** The godown submits the dispatch: the form creates the dispatch run, which the godown then submits. */
async function dispatched(sent = 10) {
  const transfer = await createTransfer(godownStaff(), { toSiteId: org.siteB.id, items: items(sent) }, now);
  await submitProof(godownStaff(), transfer.dispatchRunId!, { submissionId: randomUUID(), evidence: [] }, now);
  return db.transfer.findUniqueOrThrow({ where: { id: transfer.id } });
}

const receive = (id: string, received: number, who = shopStaff()) =>
  receiveTransfer(who, id, [{ code: "A1", received }], now);

it("a short delivery is flagged", async () => {
  const t = await dispatched(10);
  const r = await receive(t.id, 9);
  expect(r.status).toBe("MISMATCH");
});

it("a matching delivery is received", async () => {
  const t = await dispatched(10);
  expect((await receive(t.id, 10)).status).toBe("RECEIVED");
});

it("the receive run appears at the destination once the dispatch is submitted", async () => {
  const t = await dispatched();
  const run = await db.taskRun.findUniqueOrThrow({ where: { id: t.receiveRunId! } });
  expect(run.siteId).toBe(org.siteB.id);
});

it("nothing can be received before the dispatch run is submitted", async () => {
  const transfer = await createTransfer(godownStaff(), { toSiteId: org.siteB.id, items: items() }, now);
  await expect(receive(transfer.id, 10)).rejects.toMatchObject({ code: "CONFLICT" });
});

it("the sender cannot receive", async () => {
  const t = await dispatched();
  await expect(receive(t.id, 10, godownStaff())).rejects.toMatchObject({ code: "NOT_FOUND" });
});

it("cannot receive twice", async () => {
  const t = await dispatched();
  await receive(t.id, 10);
  await expect(receive(t.id, 10)).rejects.toMatchObject({ code: "CONFLICT" });
});

it("the receiving shop never sees the quantities sent", async () => {
  const t = await dispatched(10);
  const before = await listTransfers(shopStaff());
  expect(JSON.stringify(before)).not.toContain('"sent"');
  const after = await receive(t.id, 9);
  expect(JSON.stringify(after)).not.toContain('"sent"');
  expect(JSON.stringify(await listTransfers(shopStaff()))).not.toContain('"sent"');
});

it("a mismatch tells admins and both managers, not the receiving staff", async () => {
  const t = await dispatched(10);
  await receive(t.id, 9);
  const people = await db.notification.findMany({ where: { kind: "TRANSFER_MISMATCH" }, select: { userId: true } });
  const ids = people.map((p) => p.userId);
  expect(ids).toContain(org.admin.user.id);
  expect(ids).toContain(org.managerA.user.id);
  expect(ids).not.toContain(org.staffB.user.id);
});

it("a receive run cannot be finished by hand", async () => {
  const t = await dispatched();
  await expect(submitProof(shopStaff(), t.receiveRunId!, { submissionId: randomUUID(), evidence: [] }, now)).rejects.toThrow();
  expect((await db.taskRun.findUniqueOrThrow({ where: { id: t.receiveRunId! } })).status).toBe("PENDING");
});

it("a receive task is not passed around while someone is counting", async () => {
  await dispatched();
  const transfer = await db.transfer.findFirstOrThrow();
  const where = { id: transfer.receiveRunId! };
  await db.taskRun.update({ where, data: { assigneeId: org.staffB.user.id, assignedAt: now } });
  await reassignIgnored(new Date(now.getTime() + 60 * 60_000));
  expect((await db.taskRun.findUniqueOrThrow({ where })).assigneeId).toBe(org.staffB.user.id);
});

it("a pending dispatch cannot be failed or excused, which would strand the transfer", async () => {
  const transfer = await createTransfer(godownStaff(), { toSiteId: org.siteB.id, items: items() }, now);
  await expect(failRun(godownStaff(), transfer.dispatchRunId!, "No van")).rejects.toMatchObject({ code: "CONFLICT" });
  await expect(excuseRun(actor(org.admin.user), transfer.dispatchRunId!, "No van", now)).rejects.toMatchObject({ code: "CONFLICT" });
  expect((await db.taskRun.findUniqueOrThrow({ where: { id: transfer.dispatchRunId! } })).status).toBe("PENDING");
});

const pending = () => createTransfer(godownStaff(), { toSiteId: org.siteB.id, items: items() }, now);

it("the sending manager cancels a pending transfer, which closes its dispatch task", async () => {
  const t = await pending();
  expect((await listTransfers(actor(org.managerA.user)))[0].canCancel).toBe(true);

  const cancelled = await cancelTransfer(actor(org.managerA.user), t.id);

  expect(cancelled).toMatchObject({ status: "CANCELLED", canCancel: false });
  expect(await db.taskRun.findUniqueOrThrow({ where: { id: t.dispatchRunId! } })).toMatchObject({ status: "EXCUSED", reason: "Transfer cancelled" });
  await expect(receive(t.id, 10)).rejects.toMatchObject({ message: "This transfer was cancelled" });
});

it("staff and the receiving site cannot cancel", async () => {
  const t = await pending();
  const otherManager = await makeUser({ role: "MANAGER", siteId: org.siteB.id });
  await expect(cancelTransfer(godownStaff(), t.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(cancelTransfer(actor(otherManager.user), t.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect((await listTransfers(actor(otherManager.user)))[0].canCancel).toBe(false);
});

it("stock already dispatched cannot be cancelled", async () => {
  const t = await dispatched();
  await expect(cancelTransfer(actor(org.admin.user), t.id)).rejects.toMatchObject({ code: "CONFLICT" });
});
