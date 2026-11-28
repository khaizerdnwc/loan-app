import { createHash } from "node:crypto";
import type { LoanTerms, Quote } from "@loan/contracts";
import { type DisclosureContent, effectiveAnnualRate, productLabel } from "@loan/core";
import type { LoanCaseEntity } from "./entities/loan-case.entity";

/**
 * How the effective rate is worked out, in the borrower's words (it is shown to them and
 * hashed). The basis is our reading of BSP disclosure practice, pending legal review: that
 * caveat stays here, in effectiveAnnualRate and in ASSUMPTIONS, never on the statement.
 */
export const EFFECTIVE_RATE_BASIS =
  "The yearly rate that makes your monthly instalments repay the amount financed, worked out monthly and multiplied by 12.";

/** The product's first-payment rule, as the product states it. */
export const FIRST_PAYMENT_RULE =
  "The first instalment falls due one month after the loan is booked, then monthly on the same day.";

export const SCHEDULE_NOTE =
  "Core banking issues the dated repayment schedule when the loan is booked.";

export const NO_FEES = "No fees are charged on this loan.";

/** The approved terms a disclosure is generated from, or null before approval. */
export function approvedTerms(c: LoanCaseEntity): LoanTerms | null {
  if (!c.approvedAmount || !c.approvedTenorMonths || !c.approvedMonthlyRate) return null;
  return {
    principal: c.approvedAmount,
    tenorMonths: c.approvedTenorMonths,
    monthlyRate: c.approvedMonthlyRate,
  };
}

/**
 * The statement for an offer (PRD CMP-002), from its approved terms and core's quote. Pure.
 * The effective rate is a disclosure figure only (effectiveAnnualRate); nothing here feeds the
 * booking, whose money core computes.
 */
export function buildDisclosure(
  c: LoanCaseEntity,
  terms: LoanTerms,
  quote: Quote,
): DisclosureContent {
  return {
    caseReference: c.reference,
    borrowerName: c.applicant.fullName,
    product: productLabel(c.productCode),
    amountFinanced: quote.principal.toString(),
    financeCharge: quote.interest.toString(),
    totalPayable: quote.totalRepayable.toString(),
    monthlyRate: terms.monthlyRate,
    effectiveAnnualRate: effectiveAnnualRate(
      quote.principal,
      quote.regularInstalment,
      quote.finalInstalment,
      terms.tenorMonths,
    ),
    effectiveRateBasis: EFFECTIVE_RATE_BASIS,
    instalments: terms.tenorMonths,
    regularInstalment: quote.regularInstalment.toString(),
    finalInstalment: quote.finalInstalment.toString(),
    firstPayment: FIRST_PAYMENT_RULE,
    schedule: SCHEDULE_NOTE,
    fees: NO_FEES,
    quoteMode: quote.mode,
  };
}

/** SHA-256 of the content with its keys in a fixed order: the same statement, the same hash. */
export function disclosureHash(content: DisclosureContent): string {
  const sorted = Object.fromEntries(
    Object.entries(content).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  return createHash("sha256").update(JSON.stringify(sorted)).digest("hex");
}
