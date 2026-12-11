import type { PublicRun } from "@shop/shared";
import { expect, it } from "vitest";
import { planReminders } from "./reminder-plan";

const now = new Date("2026-01-01T10:00:00Z");
const run = (id: string, status: PublicRun["status"], hours: number, assigneeId = "me") =>
  ({ id, status, assigneeId, dueAt: new Date(now.getTime() + hours * 3_600_000).toISOString(), task: { title: id } }) as PublicRun;

it("plans eight reminders for a task three hours away", () => {
  const plan = planReminders([run("a", "PENDING", 3)], "me", now);
  expect(plan).toHaveLength(8);
  expect(plan.filter((p) => p.urgent)).toHaveLength(7);
});
it("plans nothing for done tasks or other people's", () => {
  expect(planReminders([run("a", "SUBMITTED", 3), run("b", "PENDING", 3, "them")], "me", now)).toEqual([]);
});
it("keeps only the nearest 60", () => {
  const many = Array.from({ length: 20 }, (_, i) => run(`t${i}`, "PENDING", 3 + i));
  const plan = planReminders(many, "me", now);
  expect(plan).toHaveLength(60);
  expect(plan[0].at.getTime()).toBeLessThanOrEqual(plan[59].at.getTime());
});
