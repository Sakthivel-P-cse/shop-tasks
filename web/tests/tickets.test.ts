import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { closeResolvedTickets, escalateTickets } from "@/server/jobs/ticket-escalation";
import { endDay } from "@/server/shifts/service";
import { rejectRun } from "@/server/tasks/review.service";
import { submitRun } from "@/server/tasks/runs.service";
import { createTask } from "@/server/tasks/tasks.service";
import { createTaskType } from "@/server/tasks/types.service";
import { disputeRejection, reportProblem } from "@/server/tickets/from-task";
import { addComment, getTicket, listTickets, raiseTicket, setRoute, setStatus } from "@/server/tickets/service";
import { actor, makeOrg, makeUser, resetDb } from "./helpers";

const now = new Date("2026-01-02T05:00:00Z");
const hours = (h: number) => new Date(now.getTime() + h * 3_600_000);
let org: Awaited<ReturnType<typeof makeOrg>>;
beforeEach(async () => {
  await resetDb();
  org = await makeOrg();
});
afterAll(() => db.$disconnect());

const staff = () => actor(org.staffA.user);
const admin = () => actor(org.admin.user);
const manager = () => actor(org.managerA.user);
const base = { category: "EQUIPMENT" as const, priority: "HIGH" as const, description: "Fridge is warm" };

it("goes to an admin until routes are set, then to the site rule", async () => {
  expect((await raiseTicket(staff(), base, now)).assignee?.id).toBe(org.admin.user.id);
  await setRoute(admin(), { category: "EQUIPMENT", siteId: null, assigneeId: org.staffB.user.id });
  expect((await raiseTicket(staff(), base, now)).assignee?.id).toBe(org.staffB.user.id);
  await setRoute(admin(), { category: "EQUIPMENT", siteId: org.siteA.id, assigneeId: org.managerA.user.id });
  expect((await raiseTicket(staff(), base, now)).assignee?.id).toBe(org.managerA.user.id);
});

it("never routes to the raiser or to someone who left", async () => {
  await setRoute(admin(), { category: "EQUIPMENT", siteId: org.siteA.id, assigneeId: org.staffA.user.id });
  expect((await raiseTicket(staff(), base, now)).assignee?.id).toBe(org.admin.user.id);
  await setRoute(admin(), { category: "EQUIPMENT", siteId: org.siteA.id, assigneeId: org.managerA.user.id });
  await db.user.update({ where: { id: org.managerA.user.id }, data: { active: false } });
  expect((await raiseTicket(staff(), base, now)).assignee?.id).toBe(org.admin.user.id);
});

it("other people cannot open a ticket by its id", async () => {
  const t = await raiseTicket(staff(), base, now);
  await expect(getTicket(actor(org.staffB.user), t.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  const otherManager = await makeUser({ role: "MANAGER", siteId: org.siteB.id });
  await expect(getTicket(actor(otherManager.user), t.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(addComment(actor(org.staffB.user), t.id, "hi")).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect((await getTicket(manager(), t.id)).id).toBe(t.id);
});

it("an HR complaint is hidden from the site manager", async () => {
  const t = await raiseTicket(staff(), { ...base, category: "HR" }, now);
  await expect(getTicket(manager(), t.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(await listTickets(manager())).toEqual([]);
  await escalateTickets(hours(3));
  await expect(getTicket(manager(), t.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
});

it("moves through its life, with the right people at each step", async () => {
  const t = await raiseTicket(staff(), base, now);
  await expect(setStatus(staff(), t.id, "IN_PROGRESS", now)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(setStatus(admin(), t.id, "CLOSED", now)).rejects.toMatchObject({ code: "CONFLICT" });
  await setStatus(admin(), t.id, "IN_PROGRESS", now);
  await setStatus(admin(), t.id, "RESOLVED", now);
  await setStatus(staff(), t.id, "REOPENED", hours(1));
  await setStatus(admin(), t.id, "IN_PROGRESS", hours(1));
  await setStatus(admin(), t.id, "RESOLVED", hours(2));
  expect((await setStatus(staff(), t.id, "CLOSED", hours(3))).status).toBe("CLOSED");
});

it("a resolved ticket closes itself after 7 days", async () => {
  const t = await raiseTicket(staff(), base, now);
  await setStatus(admin(), t.id, "IN_PROGRESS", now);
  await setStatus(admin(), t.id, "RESOLVED", now);
  await closeResolvedTickets(hours(6 * 24));
  expect((await getTicket(staff(), t.id)).status).toBe("RESOLVED");
  await closeResolvedTickets(hours(7 * 24));
  expect((await getTicket(staff(), t.id)).status).toBe("CLOSED");
});

it("escalates one level at a time, once", async () => {
  await setRoute(admin(), { category: "EQUIPMENT", siteId: null, assigneeId: org.staffB.user.id });
  const t = await raiseTicket(staff(), base, now);
  const who = async () => (await getTicket(admin(), t.id)).assignee?.id;
  await escalateTickets(hours(1));
  expect(await who()).toBe(org.staffB.user.id);
  await escalateTickets(hours(2));
  await escalateTickets(hours(2));
  expect(await who()).toBe(org.managerA.user.id);
  await escalateTickets(hours(4));
  expect(await who()).toBe(org.admin.user.id);
});

async function makeRun() {
  const type = await createTaskType(admin(), { name: "Print", steps: [{ name: "Do", proofs: ["CHECK"] }] });
  await createTask(manager(), {
    taskTypeId: type.id, title: "Print labels", details: "", siteId: org.siteA.id, assigneeId: org.staffA.user.id,
    deadlineTime: "23:00", repeat: "ONCE", startToday: true,
  }, now);
  return db.taskRun.findFirstOrThrow();
}

it("reporting a problem fails the task, raises a ticket and unblocks the day", async () => {
  const run = await makeRun();
  await db.shift.create({ data: { userId: org.staffA.user.id, siteId: org.siteA.id, date: "2026-01-02", checkInAt: now } });
  await expect(endDay(staff(), hours(5))).rejects.toMatchObject({ code: "CONFLICT" });
  const t = await reportProblem(staff(), run.id, { description: "Printer broken" }, now);
  expect(t.runId).toBe(run.id);
  expect((await db.taskRun.findUniqueOrThrow({ where: { id: run.id } })).status).toBe("FAILED");
  await expect(endDay(staff(), hours(5))).resolves.toBeTruthy();
  await expect(reportProblem(staff(), run.id, { description: "again" }, now)).rejects.toMatchObject({ code: "CONFLICT" });
});

it("only a rejected task can be disputed, once, and not to the one who rejected it", async () => {
  const run = await makeRun();
  await expect(disputeRejection(staff(), run.id, "why", now)).rejects.toMatchObject({ code: "CONFLICT" });
  await submitRun(staff(), run.id, now);
  await rejectRun(admin(), run.id, "not done", now);
  const second = await makeUser({ role: "ADMIN" });
  const t = await disputeRejection(staff(), run.id, "I did do it", now);
  expect(t.assignee?.id).toBe(second.user.id);
  await expect(disputeRejection(staff(), run.id, "again", now)).rejects.toMatchObject({ code: "CONFLICT" });
});

it("a damage report needs a photo", async () => {
  await expect(
    raiseTicket(staff(), { ...base, damage: { item: "Rice bag", quantity: 2 } }, now),
  ).rejects.toMatchObject({ code: "VALIDATION" });
});

it("only admins set routes", async () => {
  await expect(setRoute(manager(), { category: "HR", siteId: null, assigneeId: null })).rejects.toMatchObject({ code: "FORBIDDEN" });
});

it("a rejection cannot be disputed once the task was sent again", async () => {
  const run = await makeRun();
  await submitRun(staff(), run.id, now);
  await rejectRun(admin(), run.id, "not done", now);
  await submitRun(staff(), run.id, now);
  await expect(disputeRejection(staff(), run.id, "late", now)).rejects.toMatchObject({ code: "CONFLICT" });
});

it("a route for a site that does not exist is refused", async () => {
  await expect(
    setRoute(admin(), { category: "HR", siteId: "00000000-0000-4000-8000-000000000000", assigneeId: org.managerA.user.id }),
  ).rejects.toMatchObject({ code: "VALIDATION" });
});

it("a ticket nobody could take is picked up when a manager arrives", async () => {
  await db.user.update({ where: { id: org.managerA.user.id }, data: { active: false } });
  const t = await raiseTicket(staff(), base, now);
  await escalateTickets(hours(2)); // the only admin already holds it, no manager exists
  await db.user.update({ where: { id: org.managerA.user.id }, data: { active: true } });
  await escalateTickets(hours(4));
  expect((await getTicket(admin(), t.id)).assignee?.id).toBe(org.managerA.user.id);
});
