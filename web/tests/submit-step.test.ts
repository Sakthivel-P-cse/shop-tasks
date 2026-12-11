import { randomUUID } from "node:crypto";
import type { SubmitStep, TaskCreate } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { issueNonce } from "@/server/proof/nonce";
import { rejectRun } from "@/server/tasks/review.service";
import { submitStep } from "@/server/proof/submit";
import { submitProof } from "@/server/proof/submit";
import { createTask } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, resetDb } from "./helpers";

const now = new Date("2026-01-02T05:00:00Z");
let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

const staff = () => actor(org.staffA.user);
const here = { lat: 13.0827, lng: 80.2707, accuracyM: 8, mocked: false };

async function makeRun(steps: { name: string; proofs: SubmitStep["evidence"][number]["kind"][]; target?: "SITE" | "TASK" }[], over: Partial<TaskCreate> = {}) {
  const type = await createTaskType(actor(org.admin.user), { name: `Type ${randomUUID()}`, steps });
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

const twoChecks = () =>
  makeRun([
    { name: "First", proofs: ["CHECK"] },
    { name: "Second", proofs: ["CHECK"] },
  ]);

const step = async (runId: string, n: number, submissionId = randomUUID(), evidence: SubmitStep["evidence"] = []) =>
  submitStep(
    staff(),
    runId,
    n,
    {
      submissionId,
      evidence,
      nonce: evidence.some((e) => e.kind === "LOCATION") ? await issueNonce(org.staffA.user.id, runId, now) : undefined,
    },
    now,
  );

it("steps must be done in order", async () => {
  const run = await twoChecks();
  await expect(step(run.id, 1)).rejects.toMatchObject({ code: "CONFLICT" });
});

it("a finished step moves the run on, and the last step submits it", async () => {
  const run = await twoChecks();
  expect((await step(run.id, 0)).status).toBe("IN_PROGRESS");
  expect((await step(run.id, 1)).status).toBe("SUBMITTED");
});

it("repeating a step with the same send changes nothing", async () => {
  const run = await twoChecks();
  const id = randomUUID();
  await step(run.id, 0, id);
  await step(run.id, 0, id);
  expect(await db.submission.count({ where: { runId: run.id } })).toBe(1);
  expect((await db.taskRun.findUniqueOrThrow({ where: { id: run.id } })).stepsDone).toBe(1);
});

it("repeating a step with a new send is refused and stores nothing", async () => {
  const run = await twoChecks();
  await step(run.id, 0);
  await expect(step(run.id, 0)).rejects.toMatchObject({ code: "CONFLICT" });
  expect(await db.submission.count({ where: { runId: run.id } })).toBe(1);
  expect((await db.taskRun.findUniqueOrThrow({ where: { id: run.id } })).stepsDone).toBe(1);
});

it("a drop step is checked against the customer point, not the shop", async () => {
  const customer = { lat: 13.0, lng: 80.0, accuracyM: 8, mocked: false };
  const run = await makeRun(
    [
      { name: "Pick up", proofs: ["CHECK"] },
      { name: "Drop", proofs: ["LOCATION"], target: "TASK" },
    ],
    { targetLat: customer.lat, targetLng: customer.lng },
  );
  await step(run.id, 0);
  await expect(step(run.id, 1, randomUUID(), [{ kind: "LOCATION", location: here }])).rejects.toMatchObject({
    code: "VALIDATION",
  });
  const done = await step(run.id, 1, randomUUID(), [{ kind: "LOCATION", location: customer }]);
  expect(done.status).toBe("SUBMITTED");
});

it("a whole-run submit is refused once steps have started", async () => {
  const run = await twoChecks();
  await step(run.id, 0);
  await expect(
    submitProof(staff(), run.id, { submissionId: randomUUID(), evidence: [] }, now),
  ).rejects.toMatchObject({ code: "CONFLICT" });
});

it("a rejected run starts again from its first step", async () => {
  const run = await twoChecks();
  await step(run.id, 0);
  await step(run.id, 1);
  await rejectRun(actor(org.managerA.user), run.id, "Redo it", now);
  const again = await db.taskRun.findUniqueOrThrow({ where: { id: run.id } });
  expect(again.status).toBe("PENDING");
  expect(again.stepsDone).toBe(0);
  expect((await step(run.id, 0)).status).toBe("IN_PROGRESS");
});
