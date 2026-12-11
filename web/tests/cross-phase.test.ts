import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { login, refresh } from "@/server/auth/sessions";
import { reviewProofs } from "@/server/proof/review";
import { submitStep } from "@/server/proof/submit";
import { newFileKey, storage } from "@/server/storage/storage";
import { excuseRun } from "@/server/tasks/review.service";
import { createTask } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";
import { createTransfer } from "@/server/transfers/service";
import { actor, at, makeOrg, resetDb, t0 } from "./helpers";

const now = new Date("2026-01-02T05:00:00Z");
let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

it("a reviewer sees the proof of every step, not only the last", async () => {
  const type = await createTaskType(actor(org.admin.user), {
    name: "Unload",
    steps: [{ name: "Photo", proofs: ["PHOTO"] }, { name: "Count", proofs: ["NUMBER"] }],
  });
  await createTask(actor(org.managerA.user), {
    taskTypeId: type.id, title: "Unload truck", details: "", siteId: org.siteA.id, assigneeId: org.staffA.user.id,
    deadlineTime: "23:00", repeat: "ONCE", startToday: true,
  }, now);
  const run = await db.taskRun.findFirstOrThrow();
  const body = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(32)]);
  const photoKey = newFileKey("proof", org.staffA.user.id);
  await fetch(await storage.uploadUrl(photoKey, "image/jpeg", body.length), {
    method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: new Uint8Array(body),
  });
  const who = actor(org.staffA.user);
  await submitStep(who, run.id, 0, { submissionId: randomUUID(), evidence: [{ kind: "PHOTO", photoKey }] }, now);
  await submitStep(who, run.id, 1, { submissionId: randomUUID(), evidence: [{ kind: "NUMBER", number: 40 }] }, now);
  const seen = await reviewProofs(actor(org.managerA.user), run.id);
  expect(seen.proofs.map((p) => p.kind)).toEqual(["PHOTO", "NUMBER"]);
});

it("a stock receive task cannot be excused away", async () => {
  const send = await createTaskType(actor(org.admin.user), { name: "Receive", steps: [{ name: "Do", proofs: ["CHECK"] }] });
  await db.triggerRule.create({
    data: { event: "TRANSFER_DISPATCHED", siteId: org.siteB.id, taskTypeId: send.id, title: "Receive stock", dueInMinutes: 60 },
  });
  const transfer = await createTransfer(actor(org.managerA.user), {
    toSiteId: org.siteB.id, items: [{ code: "A1", name: "Rice", sent: 5 }],
  }, now);
  const dispatch = await db.transfer.findUniqueOrThrow({ where: { id: transfer.id } });
  await submitStep(actor(org.managerA.user), dispatch.dispatchRunId!, 0, { submissionId: randomUUID(), evidence: [] }, now);
  const { receiveRunId } = await db.transfer.findUniqueOrThrow({ where: { id: transfer.id } });
  await expect(excuseRun(actor(org.admin.user), receiveRunId!, "skip", now)).rejects.toMatchObject({ code: "CONFLICT" });
});

it("a stolen refresh token cannot take turns with the real one forever", async () => {
  const input = { phone: org.staffA.user.phone, password: org.staffA.password, client: "WEB" as const };
  const a = await login(input, t0);
  const b = await refresh(a.refreshToken!, at(60)); // real user holds b, a thief kept a
  let thief = await refresh(a.refreshToken!, at(120)).catch(() => null);
  let user = await refresh(b.refreshToken!, at(180)).catch(() => null);
  if (thief?.refreshToken) thief = await refresh(thief.refreshToken, at(240)).catch(() => null);
  if (user?.refreshToken) user = await refresh(user.refreshToken, at(300)).catch(() => null);
  expect(await db.auditLog.count({ where: { action: "REFRESH_REUSE" } })).toBeGreaterThan(0);
});
