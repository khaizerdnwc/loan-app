import { isOverdue } from "../src/info-request";

describe("isOverdue (WF-007): overdue from the day after the due date, in Philippine time", () => {
  it("is not overdue on the due date itself, up to its last minute in Manila", () => {
    // 15:59 UTC on 1 Dec is 23:59 on 1 Dec in Manila.
    expect(isOverdue("2026-12-01", new Date("2026-12-01T15:59:59Z"))).toBe(false);
    // 00:00 in Manila on the due date.
    expect(isOverdue("2026-12-01", new Date("2026-11-30T16:00:00Z"))).toBe(false);
  });

  it("is overdue from 00:00 Manila time on the day after", () => {
    expect(isOverdue("2026-12-01", new Date("2026-12-01T16:00:00Z"))).toBe(true);
    expect(isOverdue("2026-12-01", new Date("2026-12-09T03:00:00Z"))).toBe(true);
  });

  it("is not overdue before the due date", () => {
    expect(isOverdue("2026-12-01", new Date("2026-11-29T03:00:00Z"))).toBe(false);
  });

  it("crosses a month end, a year end and a leap day", () => {
    expect(isOverdue("2026-11-30", new Date("2026-11-30T15:59:59Z"))).toBe(false);
    expect(isOverdue("2026-11-30", new Date("2026-11-30T16:00:00Z"))).toBe(true);
    expect(isOverdue("2026-12-31", new Date("2026-12-31T15:59:59Z"))).toBe(false);
    expect(isOverdue("2026-12-31", new Date("2026-12-31T16:00:00Z"))).toBe(true);
    // 2028 is a leap year: 28 Feb is followed by 29 Feb, then 1 March.
    expect(isOverdue("2028-02-28", new Date("2028-02-28T16:00:00Z"))).toBe(true);
    expect(isOverdue("2028-02-29", new Date("2028-02-29T15:59:59Z"))).toBe(false);
    expect(isOverdue("2028-02-29", new Date("2028-02-29T16:00:00Z"))).toBe(true);
  });
});
