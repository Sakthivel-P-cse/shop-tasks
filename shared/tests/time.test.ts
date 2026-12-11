import { describe, expect, it } from "vitest";
import { addDays, istDate, istDateTime } from "../src/time";

describe("Indian dates", () => {
  it("uses midnight in India as the date boundary", () => {
    expect(istDate(new Date("2026-01-01T18:29:59Z"))).toBe("2026-01-01");
    expect(istDate(new Date("2026-01-01T18:30:00Z"))).toBe("2026-01-02");
    expect(istDate(new Date("2026-01-01T19:00:00Z"))).toBe("2026-01-02");
  });

  it("converts an Indian deadline to an instant", () => {
    expect(istDateTime("2026-01-02", "23:00").toISOString()).toBe("2026-01-02T17:30:00.000Z");
  });

  it("adds calendar days across months and years", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
  });
});
