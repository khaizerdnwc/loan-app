import type { Quote } from "@loan/contracts";
import { Money } from "@loan/core";
import {
  approvedTerms,
  buildDisclosure,
  disclosureHash,
  NO_FEES,
} from "../../src/cases/disclosure";
import type { LoanCaseEntity } from "../../src/cases/entities/loan-case.entity";

const offer = {
  reference: "APP-1001",
  productCode: "PL",
  applicant: { fullName: "Maria Santos" },
  approvedAmount: Money.of("100000.00"),
  approvedTenorMonths: 7,
  approvedMonthlyRate: "0.0150",
} as unknown as LoanCaseEntity;

// What the simulated core quotes for these terms (add-on, ADR 0019): the final instalment
// carries the remainder.
const quote: Quote = {
  mode: "SIMULATED",
  principal: Money.of("100000.00"),
  interest: Money.of("10500.00"),
  totalRepayable: Money.of("110500.00"),
  regularInstalment: Money.of("15785.71"),
  finalInstalment: Money.of("15785.74"),
};

describe("the disclosure statement's content (CMP-002)", () => {
  it("states the cost from the approved terms and core's quote, the effective rate and its basis, and no fees", () => {
    const terms = approvedTerms(offer);
    if (!terms) throw new Error("an offer has approved terms");
    const content = buildDisclosure(offer, terms, quote);
    expect(content).toEqual({
      caseReference: "APP-1001",
      borrowerName: "Maria Santos",
      product: "Personal loan",
      amountFinanced: "100000.00",
      financeCharge: "10500.00",
      totalPayable: "110500.00",
      monthlyRate: "0.0150",
      effectiveAnnualRate: "30.72",
      effectiveRateBasis:
        "The yearly rate that makes your monthly instalments repay the amount financed, worked out monthly and multiplied by 12.",
      instalments: 7,
      regularInstalment: "15785.71",
      finalInstalment: "15785.74",
      firstPayment: expect.stringMatching(/one month after the loan is booked/),
      schedule: expect.stringMatching(/dated repayment schedule when the loan is booked/),
      fees: NO_FEES,
      quoteMode: "SIMULATED",
    });
  });

  it("has no terms before approval", () => {
    expect(
      approvedTerms({ ...offer, approvedAmount: null } as unknown as LoanCaseEntity),
    ).toBeNull();
  });

  it("hashes the same content the same way whatever the key order, and any change changes the hash", () => {
    const terms = approvedTerms(offer);
    if (!terms) throw new Error("an offer has approved terms");
    const content = buildDisclosure(offer, terms, quote);
    const reordered = Object.fromEntries(Object.entries(content).reverse()) as typeof content;
    expect(disclosureHash(reordered)).toBe(disclosureHash(content));
    expect(disclosureHash(content)).toMatch(/^[a-f0-9]{64}$/);
    expect(disclosureHash({ ...content, financeCharge: "10500.01" })).not.toBe(
      disclosureHash(content),
    );
  });
});
