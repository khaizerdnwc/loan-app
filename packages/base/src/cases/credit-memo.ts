import {
  type CreditMemoSections,
  DOCUMENT_STATUS_LABEL,
  DOCUMENT_TYPE_LABEL,
  productLabel,
  ratePercent,
} from "@loan/core";
import type { CaseDocumentEntity } from "./entities/case-document.entity";
import type { DecisionRecordEntity } from "./entities/decision-record.entity";
import type { LoanCaseEntity } from "./entities/loan-case.entity";

/**
 * Reason codes about sanctions or AML screening (the knockout, and screening that could not
 * answer). A credit memo never carries them, nor any wording that names screening: memos are
 * credit assessments read by approvers, and an AML review belongs to Compliance alone. The
 * wording check catches any later code worded the same way.
 */
const SCREENING_CODES = new Set(["R11", "R13"]);
const SCREENING_WORDS = /AML|sanction|screening|watchlist|KYC|money laundering/i;

/** Whether a reason may appear in a memo draft. */
export function memoSafeReason(code: string, staff: string): boolean {
  return !SCREENING_CODES.has(code) && !SCREENING_WORDS.test(staff);
}

const peso = (amount: { toString(): string }) => `PHP ${amount.toString()}`;

/**
 * The draft a loan officer starts from (PRD WF-008). Pure. The summary is filled from what the
 * case page already shows an approver (the request, the applicant's employment and figures,
 * the decision's outcome, score, grade, debt-to-income ratio and reasons, the documents asked
 * for), never anything they cannot see, and never screening or AML content; the judgement
 * sections are left for the officer.
 */
export function creditMemoDraft(
  c: LoanCaseEntity,
  decision: DecisionRecordEntity | null,
  documents: CaseDocumentEntity[],
): CreditMemoSections {
  const a = c.applicant;
  const lines = [
    `${c.reference} · ${productLabel(c.productCode)}: ${peso(c.requestedAmount)} over ${c.requestedTenorMonths} months for ${c.purpose}.`,
    `Applicant: ${a.fullName}, ${a.employer}, employed ${a.employmentMonths} months; ${a.relationshipMonths === 0 ? "new to the bank" : `a customer for ${a.relationshipMonths} months`}.`,
    `Monthly income ${peso(a.monthlyIncome)}${a.declaredMonthlyIncome ? ` (declared ${peso(a.declaredMonthlyIncome)})` : ""}; monthly obligations ${peso(a.monthlyObligations)}.`,
  ];
  if (decision) {
    const parts = [`Automated decision: ${decision.outcome}`];
    if (decision.score !== null) parts.push(`score ${decision.score}`);
    if (decision.grade) parts.push(`grade ${decision.grade}`);
    if (decision.debtToIncome) parts.push(`debt-to-income ${ratePercent(decision.debtToIncome)}`);
    lines.push(`${parts.join(", ")}.`);
    const reasons = decision.reasonCodes
      .filter((r) => memoSafeReason(r.code, r.staff))
      .map((r) => `${r.code} ${r.staff}`);
    if (reasons.length > 0) lines.push(`Reasons: ${reasons.join("; ")}.`);
  }
  if (documents.length > 0) {
    const docs = documents.map(
      (d) =>
        `${(DOCUMENT_TYPE_LABEL as Record<string, string>)[d.documentType] ?? "Document"} (${(DOCUMENT_STATUS_LABEL as Record<string, string>)[d.status] ?? "requested"})`,
    );
    lines.push(`Documents: ${docs.join("; ")}.`);
  }
  return {
    summary: lines.join("\n"),
    strengths: "",
    risks: "",
    mitigants: "",
    recommendation: "",
  };
}
