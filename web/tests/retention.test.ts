import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deleteOldFiles } from "@/server/jobs/retention";
import { newFileKey, storage } from "@/server/storage/storage";
import { actor, makeOrg, resetDb } from "./helpers";
import { createTask } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";

const now = new Date("2026-06-01T05:00:00Z");
const days = (n: number) => new Date(now.getTime() - n * 86_400_000);
let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

async function upload(kind: "proof" | "voice", type: string, owner: string): Promise<string> {
  const key = newFileKey(kind, owner);
  const body = randomBytes(16);
  const res = await fetch(await storage.uploadUrl(key, type, body.length), { method: "PUT", headers: { "Content-Type": type }, body });
  expect(res.ok).toBe(true);
  return key;
}
const exists = async (key: string) => (await fetch(await storage.downloadUrl(key))).ok;

async function makeProof(createdAt: Date) {
  const type = await createTaskType(actor(org.admin.user), { name: `T${randomUUID()}`, steps: [{ name: "x", proofs: ["PHOTO"] }] });
  await createTask(actor(org.managerA.user), {
    taskTypeId: type.id, title: "t", details: "", siteId: org.siteA.id, assigneeId: org.staffA.user.id,
    deadlineTime: "23:00", repeat: "ONCE", startToday: true,
  }, new Date("2026-06-01T01:00:00Z"));
  const run = await db.taskRun.findFirstOrThrow({ orderBy: { id: "desc" } });
  const submission = await db.submission.create({ data: { id: randomUUID(), runId: run.id, userId: org.staffA.user.id } });
  const photoKey = await upload("proof", "image/jpeg", org.staffA.user.id);
  const proof = await db.proof.create({
    data: { runId: run.id, submissionId: submission.id, step: 0, kind: "PHOTO", photoKey, photoHash: randomBytes(32).toString("hex"), results: {}, createdAt },
  });
  return { proof, photoKey };
}

it("keeps a photo at 89 days and deletes it at 91", async () => {
  const young = await makeProof(days(89));
  const old = await makeProof(days(91));
  await deleteOldFiles(now);
  expect(await exists(young.photoKey)).toBe(true);
  expect(await exists(old.photoKey)).toBe(false);
});

it("keeps the proof record and the photo fingerprint", async () => {
  const old = await makeProof(days(91));
  await deleteOldFiles(now);
  const row = await db.proof.findUniqueOrThrow({ where: { id: old.proof.id } });
  expect(row.photoKey).toBeNull();
  expect(row.photoHash).toHaveLength(64);
});

it("running twice is harmless", async () => {
  const old = await makeProof(days(91));
  await deleteOldFiles(now);
  await expect(deleteOldFiles(now)).resolves.toBeUndefined();
  expect(await exists(old.photoKey)).toBe(false);
});

it("old voice notes of finished one-off tasks go, but daily tasks keep theirs", async () => {
  const type = await createTaskType(actor(org.admin.user), { name: "Plain", steps: [{ name: "x", proofs: ["CHECK"] }] });
  const base = { taskTypeId: type.id, details: "", siteId: org.siteA.id, deadlineTime: "23:00" };
  const onceKey = await upload("voice", "audio/webm", org.managerA.user.id);
  const dailyKey = await upload("voice", "audio/webm", org.managerA.user.id);
  const long = new Date("2026-01-01T01:00:00Z");
  await createTask(actor(org.managerA.user), { ...base, title: "once", repeat: "ONCE", voiceNoteKey: onceKey, startToday: true }, long);
  await createTask(actor(org.managerA.user), { ...base, title: "daily", repeat: "DAILY", voiceNoteKey: dailyKey, startToday: true }, long);
  await deleteOldFiles(now);
  expect(await exists(onceKey)).toBe(false);
  expect(await exists(dailyKey)).toBe(true);
});
