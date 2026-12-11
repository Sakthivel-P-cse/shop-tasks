import { randomBytes, randomUUID } from "node:crypto";
import type { Evidence, ProofKind, TaskCreate } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { issueNonce } from "@/server/proof/nonce";
import { siteQrCode } from "@/server/proof/site-qr";
import { submitProof } from "@/server/proof/submit";
import { newFileKey, storage } from "@/server/storage/storage";
import { createTask } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, resetDb } from "./helpers";

const now = new Date("2026-01-02T05:00:00Z"); // 10:30 in India
let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

const staff = () => actor(org.staffA.user);
const here = { lat: 13.0827, lng: 80.2707, accuracyM: 8, mocked: false };

async function makeRun(proofs: ProofKind[][], over: Partial<TaskCreate> = {}) {
  const type = await createTaskType(actor(org.admin.user), {
    name: `Type ${randomUUID()}`,
    steps: proofs.map((p, i) => ({ name: `Step ${i + 1}`, proofs: p })),
  });
  const title = `Job ${randomUUID()}`;
  await createTask(actor(org.managerA.user), {
    taskTypeId: type.id,
    title,
    details: "",
    siteId: org.siteA.id,
    assigneeId: org.staffA.user.id,
    deadlineTime: "23:00",
    repeat: "ONCE",
    startToday: true,
    ...over,
  }, now);
  return db.taskRun.findFirstOrThrow({ where: { task: { title } } });
}

async function photo(userId = org.staffA.user.id, bytes?: Buffer): Promise<string> {
  const body = bytes ?? Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(32)]);
  const key = newFileKey("proof", userId);
  const res = await fetch(await storage.uploadUrl(key, "image/jpeg", body.length), {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg" },
    body: new Uint8Array(body),
  });
  expect(res.ok).toBe(true);
  return key;
}

const send = async (runId: string, evidence: Evidence[], nonceFor?: string, extra = {}) =>
  submitProof(
    staff(),
    runId,
    {
      submissionId: randomUUID(),
      evidence,
      nonce: nonceFor ? await issueNonce(org.staffA.user.id, nonceFor, now) : undefined,
      ...extra,
    },
    now,
  );

it("a check-only task needs no evidence", async () => {
  const run = await makeRun([["CHECK"]]);
  expect((await send(run.id, [])).status).toBe("SUBMITTED");
});

it("photo and location together are accepted and stored", async () => {
  const run = await makeRun([["PHOTO", "LOCATION"]]);
  const photoKey = await photo();
  const out = await send(run.id, [
    { step: 0, kind: "PHOTO", photoKey },
    { step: 0, kind: "LOCATION", location: here },
  ], run.id);
  expect(out.status).toBe("SUBMITTED");
  const proofs = await db.proof.findMany({ where: { runId: run.id }, orderBy: { kind: "asc" } });
  expect(proofs.map((p) => p.kind)).toEqual(["LOCATION", "PHOTO"]);
  expect(proofs[1].photoHash).toHaveLength(64);
});

it("a location outside the radius is refused and recorded", async () => {
  const run = await makeRun([["LOCATION"]]);
  const far = { ...here, lat: here.lat + 0.01 };
  await expect(send(run.id, [{ step: 0, kind: "LOCATION", location: far }], run.id)).rejects.toMatchObject({
    code: "VALIDATION",
  });
  expect((await db.taskRun.findUniqueOrThrow({ where: { id: run.id } })).status).toBe("PENDING");
  expect(await db.proofAttempt.count({ where: { runId: run.id } })).toBe(1);
  expect(await db.proof.count()).toBe(0);
});

it("a fake location is refused", async () => {
  const run = await makeRun([["LOCATION"]]);
  await expect(
    send(run.id, [{ step: 0, kind: "LOCATION", location: { ...here, mocked: true } }], run.id),
  ).rejects.toMatchObject({ code: "VALIDATION", message: expect.stringContaining("Fake") });
});

it("accuracy worse than the radius is refused even inside it", async () => {
  const run = await makeRun([["LOCATION"]]);
  await expect(
    send(run.id, [{ step: 0, kind: "LOCATION", location: { ...here, accuracyM: 150 } }], run.id),
  ).rejects.toMatchObject({ code: "VALIDATION" });
});

it("a task can have its own target point", async () => {
  const run = await makeRun([["LOCATION"]], { targetLat: 12.9, targetLng: 80.1 });
  await expect(send(run.id, [{ step: 0, kind: "LOCATION", location: here }], run.id)).rejects.toThrow();
  const there = { ...here, lat: 12.9, lng: 80.1 };
  expect((await send(run.id, [{ step: 0, kind: "LOCATION", location: there }], run.id)).status).toBe("SUBMITTED");
});

it("a location task needs a fresh one-time code", async () => {
  const run = await makeRun([["LOCATION"]]);
  const evidence: Evidence[] = [{ step: 0, kind: "LOCATION", location: here }];
  await expect(send(run.id, evidence)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(send(run.id, evidence, "some-other-run")).rejects.toMatchObject({ code: "FORBIDDEN" });
  const used = await issueNonce(org.staffA.user.id, run.id, now);
  await submitProof(staff(), run.id, { submissionId: randomUUID(), nonce: used, evidence }, now);
  const again = await makeRun([["LOCATION"]]);
  await expect(
    submitProof(staff(), again.id, { submissionId: randomUUID(), nonce: used, evidence }, now),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
});

it("missing, extra or unsupported evidence is refused", async () => {
  const run = await makeRun([["PHOTO"]]);
  await expect(send(run.id, [])).rejects.toMatchObject({ code: "VALIDATION" });
  await expect(
    send(run.id, [{ step: 0, kind: "PHOTO", photoKey: await photo() }, { step: 3, kind: "NUMBER", number: 1 }]),
  ).rejects.toMatchObject({ code: "VALIDATION" });
  const otp = await makeRun([["OTP"]], { customerPhone: "9876543210" });
  await expect(send(otp.id, [{ step: 0, kind: "OTP" }])).rejects.toMatchObject({ code: "VALIDATION" });
});

it("the same photo cannot be used for a second task", async () => {
  const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(32)]);
  const first = await makeRun([["PHOTO"]]);
  await send(first.id, [{ step: 0, kind: "PHOTO", photoKey: await photo(undefined, bytes) }]);
  const second = await makeRun([["PHOTO"]]);
  await expect(
    send(second.id, [{ step: 0, kind: "PHOTO", photoKey: await photo(undefined, bytes) }]),
  ).rejects.toMatchObject({ code: "VALIDATION" });
});

it("a photo must be an uploaded image that belongs to the person", async () => {
  const run = await makeRun([["PHOTO"]]);
  const theirs = await photo(org.staffB.user.id);
  await expect(send(run.id, [{ step: 0, kind: "PHOTO", photoKey: theirs }])).rejects.toMatchObject({ code: "VALIDATION" });
  await expect(send(run.id, [{ step: 0, kind: "PHOTO", photoKey: "proof/x/../y" }])).rejects.toMatchObject({ code: "VALIDATION" });
  const notImage = await photo(undefined, Buffer.from("this is a text file, not a picture"));
  await expect(send(run.id, [{ step: 0, kind: "PHOTO", photoKey: notImage }])).rejects.toMatchObject({ code: "VALIDATION" });
  const missing = newFileKey("proof", org.staffA.user.id);
  await expect(send(run.id, [{ step: 0, kind: "PHOTO", photoKey: missing }])).rejects.toMatchObject({ code: "VALIDATION" });
});

it("sending the same submission twice stores it once", async () => {
  const run = await makeRun([["NUMBER"]]);
  const input = { submissionId: randomUUID(), evidence: [{ step: 0, kind: "NUMBER" as const, number: 12 }] };
  const a = await submitProof(staff(), run.id, input, now);
  const b = await submitProof(staff(), run.id, input, now);
  expect([a.status, b.status]).toEqual(["SUBMITTED", "SUBMITTED"]);
  expect(await db.proof.count()).toBe(1);
  expect(await db.submission.count()).toBe(1);
});

it("two identical sends at the same moment store it once", async () => {
  const run = await makeRun([["NUMBER"]]);
  const input = { submissionId: randomUUID(), evidence: [{ step: 0, kind: "NUMBER" as const, number: 3 }] };
  const r = await Promise.allSettled([submitProof(staff(), run.id, input, now), submitProof(staff(), run.id, input, now)]);
  expect(r.every((x) => x.status === "fulfilled")).toBe(true);
  expect(await db.proof.count()).toBe(1);
});

it("a number proof stores the number", async () => {
  const run = await makeRun([["NUMBER"]]);
  await send(run.id, [{ step: 0, kind: "NUMBER", number: 42.5 }]);
  expect((await db.proof.findFirstOrThrow()).number).toBe(42.5);
});

it("the shop code is checked against this site", async () => {
  const run = await makeRun([["QR"]], {});
  await expect(
    send(run.id, [{ step: 0, kind: "QR", scanned: siteQrCode(org.siteB.id, now) }]),
  ).rejects.toMatchObject({ code: "VALIDATION" });
  expect(
    (await send(run.id, [{ step: 0, kind: "QR", scanned: siteQrCode(org.siteA.id, now) }])).status,
  ).toBe("SUBMITTED");
});

it("only the assignee can submit, and only while the run is open", async () => {
  const run = await makeRun([["CHECK"]]);
  await expect(
    submitProof(actor(org.staffB.user), run.id, { submissionId: randomUUID(), evidence: [] }, now),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  await send(run.id, []);
  await expect(send(run.id, [])).rejects.toMatchObject({ code: "CONFLICT" });
});

it("when the app check is required, a missing or bad token is refused", async () => {
  const run = await makeRun([["LOCATION"]]);
  const evidence: Evidence[] = [{ step: 0, kind: "LOCATION", location: here }];
  const ok = { verify: async () => "OK" as const };
  const bad = { verify: async () => "FAILED" as const };
  const unsupported = { verify: async () => "UNSUPPORTED" as const };
  const go = async (token: string | undefined, verifier: typeof ok | typeof bad | typeof unsupported) =>
    submitProof(
      staff(),
      run.id,
      { submissionId: randomUUID(), evidence, nonce: await issueNonce(org.staffA.user.id, run.id, now), integrityToken: token },
      now,
      { integrityRequired: true, verifier },
    );
  await expect(go(undefined, ok)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(go("token", bad)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await go("token", unsupported);
  expect((await db.proof.findFirstOrThrow()).results).toMatchObject({ integrity: "UNSUPPORTED" });
});
