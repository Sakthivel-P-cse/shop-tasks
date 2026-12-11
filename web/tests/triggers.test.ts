import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createRule } from "@/server/automation/rules.service";
import { emit } from "@/server/automation/triggers";
import { actor, makeOrg, makeUser, resetDb } from "./helpers";

const now = new Date("2026-01-02T18:00:00Z"); // 23:30 IST
let org: Awaited<ReturnType<typeof makeOrg>>;
let typeId: string;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
  typeId = (await db.taskType.create({ data: { name: `Triggered ${randomUUID()}`, steps: [{ name: "Do", proofs: ["CHECK"] }] } })).id;
});
afterAll(() => db.$disconnect());

const rule = (over: Partial<{ active: boolean; dueInMinutes: number; event: string }> = {}) =>
  db.triggerRule.create({
    data: {
      event: over.event ?? "TRANSFER_DISPATCHED",
      siteId: org.siteA.id,
      taskTypeId: typeId,
      title: "Receive stock",
      dueInMinutes: over.dueInMinutes ?? 120,
      active: over.active ?? true,
    },
  });

const payload = (key: string) => ({ key, siteId: org.siteA.id, details: "From Shop B" });

it("the same event twice makes one task", async () => {
  await rule();
  await emit("TRANSFER_DISPATCHED", payload("t1"), now);
  await emit("TRANSFER_DISPATCHED", payload("t1"), now);
  expect(await db.taskRun.count()).toBe(1);
});

it("different events make different tasks", async () => {
  await rule();
  await emit("TRANSFER_DISPATCHED", payload("t1"), now);
  await emit("TRANSFER_DISPATCHED", payload("t2"), now);
  expect(await db.taskRun.count()).toBe(2);
});

it("an inactive rule makes nothing", async () => {
  await rule({ active: false });
  await emit("TRANSFER_DISPATCHED", payload("t1"), now);
  expect(await db.taskRun.count()).toBe(0);
});

it("the billing event is emitted the same way", async () => {
  await rule({ event: "BILL_CREATED" });
  await emit("BILL_CREATED", payload("bill-1"), now);
  expect(await db.taskRun.count()).toBe(1);
});

it("an automatic task has no creator, goes to a checked-in person, and is due after its delay even past midnight", async () => {
  await rule({ dueInMinutes: 60 });
  const person = await makeUser({ siteId: org.siteA.id });
  await db.shift.create({ data: { userId: person.user.id, siteId: org.siteA.id, date: "2026-01-02", checkInAt: now } });
  await emit("TRANSFER_DISPATCHED", payload("t1"), now);
  const run = await db.taskRun.findFirstOrThrow({ include: { task: true } });
  expect(run.task.createdById).toBeNull();
  expect(run.task.assignMode).toBe("AUTO");
  expect(run.assigneeId).toBe(person.user.id);
  expect(run.dueAt.getTime()).toBe(now.getTime() + 60 * 60_000);
});

it("only admins can add or switch off a rule", async () => {
  const manager = actor(org.managerA.user);
  await expect(
    createRule(manager, { event: "BILL_CREATED", siteId: org.siteA.id, taskTypeId: typeId, title: "Bill", dueInMinutes: 30 }),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
});
