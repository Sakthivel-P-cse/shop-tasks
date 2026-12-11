import { expect, it } from "vitest";
import { reminderSlot, reminderTimes } from "../src/reminders";

const due = new Date("2026-01-01T17:30:00Z"); // 11 PM in India
const before = (min: number) => new Date(due.getTime() - min * 60_000);

it("picks the reminder for the moment", () => {
  expect(reminderSlot(due, before(121))).toBeNull();
  expect(reminderSlot(due, before(120))).toBe(0);
  expect(reminderSlot(due, before(106))).toBe(0);
  expect(reminderSlot(due, before(105))).toBe(1);
  expect(reminderSlot(due, before(1))).toBe(7);
  expect(reminderSlot(due, due)).toBeNull();
});

it("a deadline just after midnight starts reminding the evening before", () => {
  const late = new Date("2026-01-01T19:00:00Z"); // 00:30 IST, 2 Jan
  expect(reminderSlot(late, new Date("2026-01-01T17:00:00Z"))).toBe(0); // 22:30 IST, 1 Jan
});

it("lists only the reminders still ahead", () => {
  expect(reminderTimes(due, before(180))).toHaveLength(8);
  expect(reminderTimes(due, before(20)).map((t) => t.urgent)).toEqual([true]);
  expect(reminderTimes(due, due)).toEqual([]);
});
