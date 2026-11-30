import { Money } from "@loan/core";
import { creditMemoDraft, memoSafeReason } from "../../src/cases/credit-memo";
import type { CaseDocumentEntity } from "../../src/cases/entities/case-document.entity";
import type { DecisionRecordEntity } from "../../src/cases/entities/decision-record.entity";
import type { LoanCaseEntity } from "../../src/cases/entities/loan-case.entity";

const referred = {
  reference: "APP-1002",
  productCode: "PL",
  requestedAmount: Money.of("250000.00"),
  requestedTenorMonths: 24,
  purpose: "Home renovation",
  applicant: {
    fullName: "Joel Reyes",
    employer: "Cebu Shipyards Inc.",
    employmentMonths: 30,
    relationshipMonths: 0,
    monthlyIncome: Money.of("60000.00"),
    declaredMonthlyIncome: Money.of("65000.00"),
    monthlyObligations: Money.of("12000.00"),
    // Never in a memo: identifiers and contact details the summary has no use for.
    tin: "123-456-789-000",
    email: "joel@example.test",
  },
} as unknown as LoanCaseEntity;

const decision = {
  outcome: "REFER",
  score: 612,
  grade: "C",
  debtToIncome: "0.3500",
  reasonCodes: [
    { code: "R06", staff: "Score in the referral band" },
    { code: "R11", staff: "Sanctions or watchlist match" },
    { code: "R13", staff: "KYC/AML screening unavailable: routed to manual review" },
    {
      code: "R15",
      staff: "Declared income differs from verified income by more than the policy tolerance",
    },
  ],
  // Engine internals the draft never copies.
  inputs: { screening: { status: "MATCH" } },
  pd: "0.0412",
} as unknown as DecisionRecordEntity;

const documents = [
  { documentType: "BANK_STATEMENTS_3M", status: "REQUESTED" },
] as unknown as CaseDocumentEntity[];

describe("the credit memo draft (WF-008)", () => {
  it("fills the summary from the case's request, applicant figures, decision and documents, and leaves the judgement sections empty", () => {
    const draft = creditMemoDraft(referred, decision, documents);
    expect(draft.summary).toContain(
      "APP-1002 · Personal loan: PHP 250000.00 over 24 months for Home renovation.",
    );
    expect(draft.summary).toContain(
      "Joel Reyes, Cebu Shipyards Inc., employed 30 months; new to the bank.",
    );
    expect(draft.summary).toContain(
      "Monthly income PHP 60000.00 (declared PHP 65000.00); monthly obligations PHP 12000.00.",
    );
    expect(draft.summary).toContain(
      "Automated decision: REFER, score 612, grade C, debt-to-income 35.00%.",
    );
    expect(draft.summary).toContain("R06 Score in the referral band");
    expect(draft.summary).toContain("R15 Declared income differs");
    expect(draft.summary).toMatch(/Documents: .*\(.*\)\./);
    expect(draft).toMatchObject({ strengths: "", risks: "", mitigants: "", recommendation: "" });
  });

  it("carries no sanctions, AML or screening content, and nothing the case page does not show", () => {
    const { summary } = creditMemoDraft(referred, decision, documents);
    expect(summary).not.toMatch(/R11|R13|sanction|watchlist|AML|KYC|screening/i);
    expect(summary).not.toContain("MATCH");
    expect(summary).not.toContain("0.0412");
    expect(summary).not.toContain("123-456-789-000");
    expect(summary).not.toContain("joel@example.test");
  });

  it("drops any reason worded about screening, whatever its code", () => {
    expect(memoSafeReason("R99", "Watchlist provider timed out")).toBe(false);
    expect(memoSafeReason("R11", "anything")).toBe(false);
    expect(memoSafeReason("R06", "Score in the referral band")).toBe(true);
  });

  it("writes a draft without a decision or documents, and an existing customer's tenure", () => {
    const customer = {
      ...referred,
      applicant: { ...referred.applicant, relationshipMonths: 48, declaredMonthlyIncome: null },
    } as unknown as LoanCaseEntity;
    const { summary } = creditMemoDraft(customer, null, []);
    expect(summary).toContain("a customer for 48 months");
    expect(summary).not.toContain("declared");
    expect(summary).not.toContain("Automated decision");
    expect(summary).not.toContain("Documents:");
  });
});
