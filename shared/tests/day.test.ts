import { expect, test } from "vitest";
import { summarizeDay, type PublicRun, type RunStatus } from "../src";

const run = (status: RunStatus, dueAt: string) => ({ status, dueAt }) as PublicRun;

test("summarizeDay sorts by due time and leaves excused runs out of the total", () => {
  const day = summarizeDay([
    run("APPROVED", "2026-12-11T10:00:00Z"),
    run("OVERDUE", "2026-12-11T03:00:00Z"),
    run("EXCUSED", "2026-12-11T05:00:00Z"),
    run("SUBMITTED", "2026-12-11T04:00:00Z"),
    run("IN_PROGRESS", "2026-12-11T06:00:00Z"),
  ]);
  expect(day).toMatchObject({ late: 1, open: 1, review: 1, done: 1, total: 4 });
  expect(day.stops.map((r) => r.status)).toEqual(["OVERDUE", "SUBMITTED", "EXCUSED", "IN_PROGRESS", "APPROVED"]);
});
