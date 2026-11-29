import { DEFAULT_DRAFT_EXPIRY_DAYS, daysInWords, OFFER_EXPIRY_DAYS } from "@loan/core";
import type { LoanCaseEntity } from "../../src/cases/entities/loan-case.entity";
import { ExpiryPolicy } from "../../src/cases/expiry-policy";
import { expiryOf, expiryRefusal } from "../../src/cases/product";
import type { LendingModuleOptions } from "../../src/lending.options";

const options = (draftExpiryDays?: number): LendingModuleOptions => ({
  jwtSecret: "x".repeat(32),
  cookieSecure: false,
  ...(draftExpiryDays === undefined ? {} : { draftExpiryDays }),
});

describe("the expiry periods (SR-1, PRD INT-003)", () => {
  it("take the configured draft period, and the PRD default when none is given", () => {
    expect(new ExpiryPolicy(options(12)).periods).toEqual({
      draftDays: 12,
      offerDays: OFFER_EXPIRY_DAYS,
    });
    expect(new ExpiryPolicy(options()).periods).toEqual({
      draftDays: DEFAULT_DRAFT_EXPIRY_DAYS,
      offerDays: OFFER_EXPIRY_DAYS,
    });
  });

  it('a one-day period: a draft expires a day after its last change, refused in words that say "1 day"', () => {
    const changed = new Date("2026-12-01T01:00:00.000Z");
    const draft = {
      status: "DRAFT",
      updatedAt: changed,
      offeredAt: null,
    } as unknown as LoanCaseEntity;
    const periods = { draftDays: 1, offerDays: 5 };
    expect(expiryOf(draft, periods)).toEqual(new Date("2026-12-02T01:00:00.000Z"));
    expect(expiryRefusal(draft, new Date("2026-12-02T00:59:59.000Z"), periods)).toBeNull();
    expect(expiryRefusal(draft, new Date("2026-12-02T01:00:00.000Z"), periods)).toBe(
      "This draft expired on 2026-12-02: it was unchanged for 1 day. Capture a new application.",
    );
  });

  it("the offer period comes from the periods too", () => {
    const offered = new Date("2026-12-01T01:00:00.000Z");
    const offer = {
      status: "OFFER",
      updatedAt: offered,
      offeredAt: offered,
    } as unknown as LoanCaseEntity;
    const periods = { draftDays: 30, offerDays: 7 };
    expect(expiryOf(offer, periods)).toEqual(new Date("2026-12-08T01:00:00.000Z"));
    expect(expiryRefusal(offer, new Date("2026-12-08T01:00:00.000Z"), periods)).toMatch(
      /not signed within 7 days of approval\.$/,
    );
  });

  it("days in words", () => {
    expect([daysInWords(1), daysInWords(2), daysInWords(30)]).toEqual([
      "1 day",
      "2 days",
      "30 days",
    ]);
  });
});
