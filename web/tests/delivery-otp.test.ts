import { randomUUID } from "node:crypto";
import type { SubmitStep, TaskCreate } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { SmsSender } from "@/server/notify/sms";
import { resendDeliveryOtp, sendDeliveryOtp } from "@/server/delivery/otp";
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
async function makeDelivery(over: Partial<TaskCreate> = {}) {
  const type = await createTaskType(actor(org.admin.user), {
    name: `Delivery ${randomUUID()}`,
    steps: [
      { name: "Pick up", proofs: ["CHECK"], target: "SITE" },
      { name: "Drop", proofs: ["OTP", "NUMBER"] },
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
