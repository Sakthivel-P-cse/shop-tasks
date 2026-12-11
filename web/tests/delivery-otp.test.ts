import { randomUUID } from "node:crypto";
import { taskTypeSchema, type SubmitStep, type TaskCreate } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { SmsSender } from "@/server/notify/sms";
import { resendDeliveryOtp, sendDeliveryOtp } from "@/server/delivery/otp";
import { issueNonce } from "@/server/proof/nonce";
import { rejectRun } from "@/server/tasks/review.service";
import { submitStep } from "@/server/proof/submit";
import { getRun } from "@/server/tasks/runs.service";
import { createTask } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, makeUser, resetDb } from "./helpers";

const now = new Date("2026-01-02T05:00:00Z"); // 10:30 in India
let org: Awaited<ReturnType<typeof makeOrg>>;
let sent: { phone: string; text: string }[];
const sms: SmsSender = {
  async send(phone, text) {
    sent.push({ phone, text });
  },
};
const lastCode = () => sent[sent.length - 1].text.match(/\d{6}/)![0];

beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
  sent = [];
});
afterAll(() => db.$disconnect());

const staff = () => actor(org.staffA.user);

/** Pick up (a check), then drop (the customer's code and cash). */
async function makeDelivery(over: Partial<TaskCreate> = {}, dropProofs: ("LOCATION" | "OTP" | "NUMBER")[] = ["OTP", "NUMBER"]) {
  const type = await createTaskType(actor(org.admin.user), {
    name: `Delivery ${randomUUID()}`,
    steps: [
      { name: "Pick up", proofs: ["CHECK"], target: "SITE" },
      { name: "Drop", proofs: dropProofs },
    ],
  });
  const title = `Deliver ${randomUUID()}`;
  await createTask(actor(org.managerA.user), {
    taskTypeId: type.id,
    title,
    details: "",
    siteId: org.siteA.id,
    assigneeId: org.staffA.user.id,
    deadlineTime: "23:00",
    repeat: "ONCE",
    startToday: true,
    customerPhone: "9876543210",
    cashDue: 500,
    ...over,
  }, now);
  return db.taskRun.findFirstOrThrow({ where: { task: { title } } });
}

const pickUp = (runId: string) =>
  submitStep(staff(), runId, 0, { submissionId: randomUUID(), evidence: [] }, now, { sms });

const drop = (runId: string, code: string, cash = 500, submissionId = randomUUID()) =>
  submitStep(
    staff(),
    runId,
    1,
    { submissionId, evidence: [{ kind: "OTP", code }, { kind: "NUMBER", number: cash }] } satisfies SubmitStep,
    now,
    { sms },
  );

it("sends the code when pick-up completes, and the right code completes the delivery once", async () => {
  const run = await makeDelivery();
  await pickUp(run.id);
  expect(sent).toHaveLength(1);
  expect(sent[0].phone).toBe("+919876543210");
  const done = await drop(run.id, lastCode());
  expect(done.status).toBe("SUBMITTED");
});

it("the code is stored hashed, not as the six digits", async () => {
  const run = await makeDelivery();
  await pickUp(run.id);
  const row = await db.deliveryOtp.findUniqueOrThrow({ where: { runId: run.id } });
  expect(row.hash).not.toContain(lastCode());
});

it("after five wrong codes the sixth is refused even when it is right", async () => {
  const run = await makeDelivery();
  await pickUp(run.id);
  const right = lastCode();
  for (let i = 0; i < 5; i++) {
    const guess = right === "000000" ? "111111" : "000000";
    await expect(drop(run.id, guess)).rejects.toMatchObject({ code: "VALIDATION" });
  }
  await expect(drop(run.id, right)).rejects.toMatchObject({ code: "VALIDATION" });
  expect((await db.deliveryOtp.findUniqueOrThrow({ where: { runId: run.id } })).attempts).toBe(5);
});

it("a code can be resent 60 seconds after the last one, three times in all", async () => {
  const run = await makeDelivery();
  await pickUp(run.id);
  const later = (s: number) => new Date(now.getTime() + s * 1000);
  await expect(sendDeliveryOtp(run.id, now, sms)).rejects.toMatchObject({ code: "CONFLICT" });
  await sendDeliveryOtp(run.id, later(60), sms);
  await sendDeliveryOtp(run.id, later(120), sms);
  await expect(sendDeliveryOtp(run.id, later(180), sms)).rejects.toMatchObject({ code: "CONFLICT" });
  expect(sent).toHaveLength(3);
});

it("cash that differs from the amount due flags the run for review", async () => {
  const run = await makeDelivery();
  await pickUp(run.id);
  const done = await drop(run.id, lastCode(), 450);
  expect(done.status).toBe("SUBMITTED");
  expect(done.flagReason).toMatch(/450/);
});

it("a delivery needs the customer's phone", async () => {
  await expect(makeDelivery({ customerPhone: null })).rejects.toMatchObject({ code: "VALIDATION" });
});

it("the customer's phone is hidden from staff who are not doing the delivery", async () => {
  const run = await makeDelivery({ assigneeId: null });
  const colleague = await makeUser({ siteId: org.siteA.id });
  expect((await getRun(actor(org.managerA.user), run.id)).task.customerPhone).toBe("+919876543210");
  expect((await getRun(actor(colleague.user), run.id)).task.customerPhone).toBeNull();
});

it("only the assignee can ask for a new code", async () => {
  const run = await makeDelivery();
  await pickUp(run.id);
  const later = new Date(now.getTime() + 120_000);
  await expect(resendDeliveryOtp(actor(org.managerA.user), run.id, later, sms)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await resendDeliveryOtp(staff(), run.id, later, sms);
  expect(sent).toHaveLength(2);
});

it("a rejected delivery is done again with a new code, and ends submitted", async () => {
  const run = await makeDelivery();
  await pickUp(run.id);
  const first = await drop(run.id, lastCode(), 450);
  expect(first.flagReason).toMatch(/450/);
  await rejectRun(actor(org.managerA.user), run.id, "Redo it", now);
  const reset = await db.taskRun.findUniqueOrThrow({ where: { id: run.id } });
  expect(reset.flagReason).toBeNull();
  await pickUp(run.id);
  const again = await drop(run.id, lastCode(), 500);
  expect(again.status).toBe("SUBMITTED");
});

it("a bad location does not use up the customer's code attempts", async () => {
  const run = await makeDelivery({}, ["LOCATION", "OTP", "NUMBER"]);
  await pickUp(run.id);
  const right = lastCode();
  const dropAt = async (location: { lat: number; lng: number; accuracyM: number; mocked: boolean }) =>
    submitStep(
      staff(),
      run.id,
      1,
      {
        submissionId: randomUUID(),
        nonce: await issueNonce(org.staffA.user.id, run.id, now),
        evidence: [{ kind: "LOCATION", location }, { kind: "OTP", code: right }, { kind: "NUMBER", number: 500 }],
      },
      now,
      { sms },
    );
  const far = { lat: 14.5, lng: 80.2707, accuracyM: 8, mocked: false };
  const near = { lat: 13.0827, lng: 80.2707, accuracyM: 8, mocked: false };
  for (let i = 0; i < 6; i++) await expect(dropAt(far)).rejects.toMatchObject({ code: "VALIDATION" });
  expect((await db.deliveryOtp.findUniqueOrThrow({ where: { runId: run.id } })).attempts).toBe(0);
  expect((await dropAt(near)).status).toBe("SUBMITTED");
});

it("a step that sends a code is refused before anything is saved when the customer has no phone", async () => {
  const run = await makeDelivery();
  await db.task.update({ where: { id: run.taskId }, data: { customerPhone: null } });
  await expect(pickUp(run.id)).rejects.toMatchObject({ code: "VALIDATION" });
  expect((await db.taskRun.findUniqueOrThrow({ where: { id: run.id } })).stepsDone).toBe(0);
});

it("a delivery type cannot also ask for a photo or a code scan", () => {
  const withPhoto = taskTypeSchema.safeParse({
    name: "Bad",
    steps: [
      { name: "Drop", proofs: ["OTP"] },
      { name: "Photo", proofs: ["PHOTO"] },
    ],
  });
  expect(withPhoto.success).toBe(false);
});

it("a code sent in the last minute of the day lasts until the next day", async () => {
  const run = await makeDelivery();
  const lateNight = new Date("2026-01-02T18:29:30Z"); // 23:59:30 in India
  await sendDeliveryOtp(run.id, lateNight, sms);
  const { expiresAt } = await db.deliveryOtp.findUniqueOrThrow({ where: { runId: run.id } });
  expect(expiresAt.toISOString()).toBe("2026-01-03T18:29:00.000Z");
});
