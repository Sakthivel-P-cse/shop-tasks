import { deactivateWebhook } from "@/server/integrations/webhooks";
import { createHmac } from "node:crypto";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deliverWebhooks, RETRY_MINUTES } from "@/server/jobs/webhooks";
import { decrypt } from "@/server/auth/totp";
import { createWebhook, listWebhooks, publish } from "@/server/integrations/webhooks";
import { signBody } from "@/server/integrations/outbound";
import { createTask } from "@/server/tasks/tasks.service";
import { approveRuns } from "@/server/tasks/review.service";
import { submitRun } from "@/server/tasks/runs.service";
import { raiseTicket, setStatus } from "@/server/tickets/service";
import { actor, makeOrg, resetDb, t0 } from "./helpers";

let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());
const admin = () => actor(org.admin.user);
const MINUTE = 60_000;

async function hookFor(events: ("task.approved" | "ticket.updated")[] = ["task.approved"]) {
  const { id, secret } = await createWebhook(admin(), { url: "https://hooks.example.com/in", events });
  return { id, secret };
}

it("signs the body with the secret, shown once and stored encrypted", async () => {
  const { id, secret } = await hookFor();
  const row = await db.webhook.findUniqueOrThrow({ where: { id } });
  expect(row.secretEnc).not.toContain(secret);
  expect(decrypt(row.secretEnc)).toBe(secret);
  expect(JSON.stringify(await listWebhooks(admin()))).not.toContain(secret);

  const sent: { body: string; signature: string }[] = [];
  await publish("task.approved", "task.approved:run1:1", { runId: "run1" });
  await deliverWebhooks(new Date(), async (_url, body, signature) => {
    sent.push({ body, signature });
    return 200;
  });
  const expected = `sha256=${createHmac("sha256", secret).update(sent[0].body).digest("hex")}`;
  expect(sent[0].signature).toBe(expected);
  expect(signBody(secret, sent[0].body)).toBe(expected);
  expect(JSON.parse(sent[0].body)).toMatchObject({ eventId: "task.approved:run1:1", event: "task.approved" });
});

it("retries on the schedule, then stops after five retries", async () => {
  await hookFor();
  await publish("task.approved", "task.approved:run2:1", { runId: "run2" });
  let sends = 0;
  const failing = async () => {
    sends += 1;
    return 500;
  };

  let at = new Date();
  const gaps: number[] = [];
  for (let i = 0; i < 6; i++) {
    await deliverWebhooks(at, failing);
    const row = await db.webhookDelivery.findFirstOrThrow();
    if (!row.nextAt) break;
    gaps.push((row.nextAt.getTime() - at.getTime()) / MINUTE);
    at = row.nextAt;
  }
  expect(sends).toBe(6);
  expect(gaps).toEqual(RETRY_MINUTES.slice(0, 5));

  await deliverWebhooks(new Date(at.getTime() + 365 * 24 * 60 * MINUTE), failing);
  expect(sends).toBe(6);
});

it("a 3xx answer is a failure, not followed", async () => {
  await hookFor();
  await publish("task.approved", "task.approved:run3:1", {});
  await deliverWebhooks(new Date(), async () => 302);
  const row = await db.webhookDelivery.findFirstOrThrow();
  expect(row.doneAt).toBeNull();
  expect(row.attempts).toBe(1);
});

it("the same event is queued once per webhook", async () => {
  await hookFor();
  await publish("task.approved", "task.approved:run4:1", {});
  await publish("task.approved", "task.approved:run4:1", {});
  expect(await db.webhookDelivery.count()).toBe(1);
});

it("only subscribed events are queued", async () => {
  await hookFor(["ticket.updated"]);
  await publish("task.approved", "task.approved:run5:1", {});
  expect(await db.webhookDelivery.count()).toBe(0);
});

it("a plain http address is refused when the webhook is created", async () => {
  await expect(createWebhook(admin(), { url: "http://hooks.example.com/in", events: ["task.approved"] })).rejects.toMatchObject({
    code: "VALIDATION",
  });
});

it("only an admin can create webhooks", async () => {
  await expect(
    createWebhook(actor(org.managerA.user), { url: "https://hooks.example.com/in", events: ["task.approved"] }),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
});

it("submitting and approving a task queues its events", async () => {
  await createWebhook(admin(), { url: "https://hooks.example.com/in", events: ["task.submitted", "task.approved"] });
  const taskType = await db.taskType.create({ data: { name: "Sweep", steps: [{ name: "Sweep", proofs: ["CHECK"] }] } });
  const task = await createTask(
    admin(),
    {
      taskTypeId: taskType.id,
      siteId: org.staffA.user.siteId!,
      assigneeId: org.staffA.user.id,
      title: "Sweep the floor",
      details: "",
      deadlineTime: "23:00",
      repeat: "ONCE",
      startToday: true,
    },
    t0,
  );
  const run = await db.taskRun.findFirstOrThrow({ where: { taskId: task.id } });

  await submitRun(actor(org.staffA.user), run.id, t0);
  expect(await db.webhookDelivery.count()).toBe(1);
  await approveRuns(admin(), [run.id], t0);
  expect(await db.webhookDelivery.count()).toBe(2);
});

it("a ticket status change queues ticket.updated", async () => {
  await createWebhook(admin(), { url: "https://hooks.example.com/in", events: ["ticket.updated"] });
  const ticket = await raiseTicket(actor(org.staffA.user), { category: "EQUIPMENT", priority: "LOW", description: "Fan is loud" }, t0);
  await setStatus(admin(), ticket.id, "IN_PROGRESS", t0);
  expect(await db.webhookDelivery.count()).toBe(1);
});

it("deactivating a webhook that does not exist is not found", async () => {
  await expect(deactivateWebhook(admin(), "00000000-0000-0000-0000-000000000000")).rejects.toMatchObject({ code: "NOT_FOUND" });
});
