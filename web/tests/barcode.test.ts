import { randomUUID } from "node:crypto";
import type { Step, TaskCreate } from "@shop/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { submitProof } from "@/server/proof/submit";
import { createTask } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";
import { actor, makeOrg, resetDb } from "./helpers";

const now = new Date("2026-01-02T05:00:00Z");
const EAN13 = "8901234567890";
let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

async function makeRun(steps: Step[], over: Partial<TaskCreate> = {}) {
  const type = await createTaskType(actor(org.admin.user), { name: `Scan ${randomUUID()}`, steps });
  const title = `Count ${randomUUID()}`;
  await createTask(actor(org.managerA.user), {
    taskTypeId: type.id, title, details: "", siteId: org.siteA.id, assigneeId: org.staffA.user.id,
    deadlineTime: "23:00", repeat: "ONCE", startToday: true, ...over,
  }, now);
  return db.taskRun.findFirstOrThrow({ where: { task: { title } } });
}

const scan = (runId: string, scanned: string) =>
  submitProof(actor(org.staffA.user), runId, {
    submissionId: randomUUID(),
    evidence: [{ step: 0, kind: "QR", scanned }],
  }, now);

it("a task with an expected code refuses any other code", async () => {
  const run = await makeRun([{ name: "Scan", proofs: ["QR"], scan: "ANY" }], { expectedCode: EAN13 });
  await expect(scan(run.id, "8900000000001")).rejects.toMatchObject({ code: "VALIDATION" });
});

it("the expected code is accepted and stored", async () => {
  const run = await makeRun([{ name: "Scan", proofs: ["QR"], scan: "ANY" }], { expectedCode: EAN13 });
  expect((await scan(run.id, EAN13)).status).toBe("SUBMITTED");
  expect((await db.proof.findFirstOrThrow({ where: { runId: run.id } })).scanned).toBe(EAN13);
});

it("without an expected code, a barcode step stores what was scanned", async () => {
  const run = await makeRun([{ name: "Scan", proofs: ["QR"], scan: "ANY" }]);
  await scan(run.id, EAN13);
  expect((await db.proof.findFirstOrThrow({ where: { runId: run.id } })).scanned).toBe(EAN13);
});

it("a shop step still needs the shop's code, so a product barcode is refused", async () => {
  const run = await makeRun([{ name: "Open", proofs: ["QR"] }]);
  await expect(scan(run.id, EAN13)).rejects.toMatchObject({ code: "VALIDATION" });
});
