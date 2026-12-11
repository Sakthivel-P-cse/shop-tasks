import { randomUUID } from "node:crypto";
import type { SubmitStep, TaskCreate } from "@shop/shared";
import sharp from "sharp";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { issueNonce } from "@/server/proof/nonce";
import { submitProof, submitStep } from "@/server/proof/submit";
import { isBlankPhoto } from "@/server/proof/suspicion";
import { createTask } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, resetDb } from "./helpers";

const now = new Date("2026-01-02T05:00:00Z");
const after = (seconds: number) => new Date(now.getTime() + seconds * 1000);
let org: Awaited<ReturnType<typeof makeOrg>>;
let codes: string[];
const sms = { async send(_phone: string, text: string) { codes.push(text.match(/\d{6}/)![0]); } };

beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
  codes = [];
});
afterAll(() => db.$disconnect());

const staff = () => actor(org.staffA.user);

async function makeRun(steps: { name: string; proofs: SubmitStep["evidence"][number]["kind"][] }[], over: Partial<TaskCreate> = {}) {
  const type = await createTaskType(actor(org.admin.user), { name: `Type ${randomUUID()}`, steps });
  const title = `Job ${randomUUID()}`;
  await createTask(actor(org.managerA.user), {
    taskTypeId: type.id, title, details: "", siteId: org.siteA.id, assigneeId: org.staffA.user.id,
    deadlineTime: "23:00", repeat: "ONCE", startToday: true, ...over,
  }, now);
  return db.taskRun.findFirstOrThrow({ where: { task: { title } } });
}

/** Submits a location task at a spot `km` north of the shop. */
async function beAt(km: number, when: Date) {
  const run = await makeRun([{ name: "Be there", proofs: ["LOCATION"] }]);
  const lat = org.siteA.lat + km / 111.2;
  await db.task.update({ where: { id: run.taskId }, data: { targetLat: lat, targetLng: org.siteA.lng } });
  const nonce = await issueNonce(org.staffA.user.id, run.id, when);
  const location = { lat, lng: org.siteA.lng, accuracyM: 8, mocked: false };
  return submitProof(staff(), run.id, { submissionId: randomUUID(), nonce, evidence: [{ step: 0, kind: "LOCATION", location }] }, when);
}

it("flags being 20 km apart five minutes later", async () => {
  await beAt(0, now);
  expect((await beAt(20, after(300))).flagReason).toContain("travel");
});

it("does not flag the same trip made in an hour", async () => {
  await beAt(0, now);
  expect((await beAt(20, after(3600))).flagReason).toBeNull();
});

it("does not flag two tasks done back to back at the shop", async () => {
  await beAt(0, now);
  expect((await beAt(0, after(5))).flagReason).toBeNull();
});

async function deliver(seconds: number, cash: number) {
  const run = await makeRun(
    [{ name: "Pick up", proofs: ["CHECK"] }, { name: "Drop", proofs: ["OTP", "NUMBER"] }],
    { customerPhone: "9876543210", cashDue: 500 },
  );
  await submitStep(staff(), run.id, 0, { submissionId: randomUUID(), evidence: [] }, now, { sms });
  const evidence: SubmitStep["evidence"] = [{ kind: "OTP", code: codes.at(-1)! }, { kind: "NUMBER", number: cash }];
  return submitStep(staff(), run.id, 1, { submissionId: randomUUID(), evidence }, after(seconds), { sms });
}

it("does not flag a delivery that took ten minutes", async () => {
  expect((await deliver(600, 500)).flagReason).toBeNull();
});

it("flags a delivery finished seconds after pick-up, and keeps the cash flag beside it", async () => {
  const { flagReason } = await deliver(10, 400);
  expect(flagReason).toContain("seconds after pick-up");
  expect(flagReason).toContain("Cash 400 entered, 500 due");
});

const image = (pixels: Buffer) => sharp(pixels, { raw: { width: 64, height: 64, channels: 3 } }).jpeg().toBuffer();

it("flags a black photo", async () => {
  expect(await isBlankPhoto(await image(Buffer.alloc(64 * 64 * 3, 3)))).toBe(true);
});

it("does not flag a dim photo with things in it", async () => {
  const pixels = Buffer.from(Array.from({ length: 64 * 64 * 3 }, (_, i) => (Math.floor(i / 3 / 8) % 2 ? 90 : 20)));
  expect(await isBlankPhoto(await image(pixels))).toBe(false);
});

it("treats a file it cannot read as not blank, so a submit never fails over a flag", async () => {
  expect(await isBlankPhoto(Buffer.from("not an image"))).toBe(false);
});
