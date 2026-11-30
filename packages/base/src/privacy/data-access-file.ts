import {
  type CaseStatus,
  COUNTER_SCAN_KIND_LABEL,
  type DataAccessCase,
  type DataAccessExport,
  DOCUMENT_TYPE_LABEL,
  productLabel,
} from "@loan/core";
import type { ActivityEventEntity } from "../cases/entities/activity-event.entity";
import type { ApplicantEntity } from "../cases/entities/applicant.entity";
import type {
  DisbursementEntity,
  LoanAccountEntity,
  ScheduleLineEntity,
} from "../cases/entities/booking.entities";
import type { CaseDocumentEntity } from "../cases/entities/case-document.entity";
import type { CaseDocumentVersionEntity } from "../cases/entities/case-document-version.entity";
import type { ConsentRecordEntity } from "../cases/entities/consent-record.entity";
import type { CounterScanEntity } from "../cases/entities/counter-scan.entity";
import type { DecisionRecordEntity } from "../cases/entities/decision-record.entity";
import type { DisclosureStatementEntity } from "../cases/entities/disclosure-statement.entity";
import type { LoanCaseEntity } from "../cases/entities/loan-case.entity";
import type { DocumentExtractionEntity, IntakeDraftEntity } from "../intake/intake.entities";
import type { NotificationDeliveryEntity } from "../notifications/entities/notification.entities";
import type { BureauReportCacheEntity } from "../providers/providers.entities";

/** What the repository reads for one applicant (DataAccessRepository.read). */
export interface Holdings {
  cases: LoanCaseEntity[];
  consents: ConsentRecordEntity[];
  decisions: Pick<DecisionRecordEntity, "caseId" | "outcome" | "reasonCodes" | "createdAt">[];
  documents: CaseDocumentEntity[];
  uploads: CaseDocumentVersionEntity[];
  messages: NotificationDeliveryEntity[];
  activity: Pick<ActivityEventEntity, "caseId" | "action" | "createdAt">[];
  loanAccounts: LoanAccountEntity[];
  schedule: ScheduleLineEntity[];
  disbursements: DisbursementEntity[];
  readings: DocumentExtractionEntity[];
  intake: IntakeDraftEntity[];
  bureau: BureauReportCacheEntity[];
  scans: CounterScanEntity[];
  disclosures: DisclosureStatementEntity[];
}

/**
 * Where an application is, in the applicant's words, for every status. The booking steps
 * (ready to book, waiting for the checker, a booking that failed or is held by screening) all
 * read as one: a hold must look exactly like a technical failure, so nothing about a hold
 * leaks, and nothing the status shows is hidden. A test checks every status has a stage.
 */
export const BORROWER_STAGE: Readonly<Record<CaseStatus, string>> = {
  DRAFT: "Application being prepared",
  REVIEW: "Being reviewed",
  INFO_REQUESTED: "Waiting for documents from you",
  APPROVAL: "Being reviewed",
  OFFER: "Offer ready to sign",
  BOOKING: "Loan being finalised",
  PENDING_CHECKER: "Loan being finalised",
  BOOKING_FAILED: "Loan being finalised",
  DISBURSED: "Loan released",
  DECLINED: "Application declined",
  WITHDRAWN: "Application withdrawn",
  EXPIRED: "Application expired",
};

/**
 * The case events a data subject is told about, in words written for them. An allow-list:
 * anything not here is left out of the file, including an action added later, until someone
 * classifies it. Our reading, pending review by WhiteBank's DPO and legal counsel: AML review
 * data is withheld to avoid tipping-off (AMLA, RA 9160 as amended); not legal advice;
 * synthetic data only. A failed booking reads the same whatever its cause (a technical
 * failure or a hold by screening before disbursement), with no reason or detail.
 */
export const BORROWER_VISIBLE_ACTIONS: Readonly<Record<string, string>> = {
  APPLICANT_CAPTURED: "Your details were recorded",
  CASE_CREATED: "Application started",
  DRAFT_UPDATED: "Application details updated",
  CONSENT_RECORDED: "Your consent was recorded",
  CASE_SUBMITTED: "Application submitted",
  DECISION_MADE: "Application assessed",
  REDECIDED: "Application assessed again",
  RECOMMENDED: "Reviewed by a loan officer",
  RECOMMENDED_WITH_OVERRIDE: "Reviewed by a loan officer",
  APPROVED: "Application approved",
  DECLINED: "Application declined",
  INFO_REQUESTED: "Documents requested from you",
  DOCUMENT_RECEIVED: "A document was received",
  INFO_RECEIVED: "All requested documents were received",
  SIGNED: "Loan agreement signed",
  BOOKING_FAILED: "Loan booking not completed yet",
  BOOKING_APPROVED: "Loan booked and the money released",
  BOOKING_RETRIED: "Loan booked and the money released",
  WITHDRAWN: "Application withdrawn",
  EXPIRED: "Application expired",
};

/**
 * Actions that are deliberately withheld, each with why. Together with
 * BORROWER_VISIBLE_ACTIONS this classifies every known action (a test checks the audit log's
 * label table against both), so a new action has to be placed on one side on purpose.
 */
export const WITHHELD_ACTIONS: Readonly<Record<string, string>> = {
  AML_ESCALATION_OPENED: "AML review (tipping-off)",
  AML_ESCALATION_ACKNOWLEDGED: "AML review (tipping-off)",
  AML_ESCALATION_CLOSED: "AML review (tipping-off)",
  PRE_DISBURSEMENT_MATCH_AFTER_BOOKING: "AML screening match (tipping-off)",
  BOOKING_SUBMITTED: "Internal maker step",
  ESCALATED: "Internal routing to a higher approval authority",
  RETURNED: "Internal return to the officer",
  CASE_PICKED: "Internal work assignment",
  CASE_REASSIGNED: "Internal work assignment",
  PRIORITY_CHANGED: "Internal work priority",
  DOCUMENT_VERIFIED: "Internal review of a document",
  DOCUMENT_REJECTED: "Internal review of a document",
  DOCUMENT_READ: "Covered by the document readings section",
  SIGN_IN_SUCCEEDED: "Staff session, not about the applicant",
  SIGN_IN_FAILED: "Staff session, not about the applicant",
  SIGNED_OUT: "Staff session, not about the applicant",
  SIMULATION_MODE_CHANGED: "Simulator control, not about the applicant",
  REPORT_EXPORTED: "Staff report download, not about the applicant",
  DATA_ACCESS_EXPORTED: "The access request itself (in the audit log)",
  CREDIT_MEMO_SAVED: "Internal credit assessment by staff, pending DPO review",
  HARNESS_RUN: "Rule testing, not about the applicant",
};

/** Automated outcomes, channels and statuses in the applicant's words. */
export const BORROWER_OUTCOME: Readonly<Record<string, string>> = {
  AUTO_APPROVE: "Approved",
  REFER: "Sent for review",
  AUTO_DECLINE: "Declined",
};
export const BORROWER_CHANNEL: Readonly<Record<string, string>> = {
  BRANCH: "At a WhiteBank branch",
  FILE_INTAKE: "From a file sent to WhiteBank",
};
export const BORROWER_DOCUMENT_STATUS: Readonly<Record<string, string>> = {
  REQUESTED: "Requested from you",
  RECEIVED: "Received",
  VERIFIED: "Received and accepted",
  REJECTED: "Not accepted",
};
export const BORROWER_MESSAGE_CHANNEL: Readonly<Record<string, string>> = {
  EMAIL: "Email",
  SMS: "SMS",
};
export const BORROWER_MESSAGE_STATUS: Readonly<Record<string, string>> = {
  PENDING: "Waiting to send",
  SENT: "Sent",
  FAILED: "Not sent",
};
export const BORROWER_INTAKE_STATUS: Readonly<Record<string, string>> = {
  PENDING_REVIEW: "Waiting for review",
  CONFIRMED: "Made into an application",
  DISCARDED: "Not used",
};

/** A code in words, or a plain word when a new code has no wording yet (never the code). */
const say = (words: Readonly<Record<string, string>>, code: string): string =>
  words[code] ?? "Other";

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const text = (m: { toString(): string } | null): string | null => (m ? m.toString() : null);
const documentName = (type: string): string =>
  (DOCUMENT_TYPE_LABEL as Record<string, string>)[type] ?? "Document";

/**
 * The access-request file for one applicant (PRD CMP-004). Pure: the caller reads the records.
 * Written for the applicant: stages, outcomes, channels and statuses in their words; decisions
 * with the borrower's reason wording only; history with only BORROWER_VISIBLE_ACTIONS; the
 * bureau copy without the score; readings without staff comparisons or flags.
 */
export function buildDataAccessExport(
  a: ApplicantEntity,
  h: Holdings,
  now: Date,
): DataAccessExport {
  const refOf = new Map(h.cases.map((c) => [c.id, c.reference]));
  const cases: DataAccessCase[] = h.cases.map((c) => {
    const account = h.loanAccounts.find((l) => l.caseId === c.id) ?? null;
    return {
      reference: c.reference,
      product: productLabel(c.productCode),
      requestedAmount: c.requestedAmount.toString(),
      requestedTenorMonths: c.requestedTenorMonths,
      purpose: c.purpose,
      channel: say(BORROWER_CHANNEL, c.channel),
      stage: BORROWER_STAGE[c.status],
      createdAt: c.createdAt.toISOString(),
      approvedAmount: text(c.approvedAmount),
      approvedTenorMonths: c.approvedTenorMonths,
      decisions: h.decisions
        .filter((d) => d.caseId === c.id)
        .map((d) => ({
          decidedAt: d.createdAt.toISOString(),
          outcome: say(BORROWER_OUTCOME, d.outcome),
          reasons: d.reasonCodes.map((r) => r.borrower),
        })),
      documents: h.documents
        .filter((d) => d.caseId === c.id)
        .map((d) => ({
          document: documentName(d.documentType),
          status: say(BORROWER_DOCUMENT_STATUS, d.status),
          requestedAt: d.requestedAt.toISOString(),
          receivedAt: iso(d.receivedAt),
          fileName: d.fileName,
        })),
      documentUploads: h.uploads
        .filter((u) => u.caseId === c.id)
        .map((u) => ({
          document: documentName(u.documentType),
          fileName: u.fileName,
          pages: u.pages,
          receivedAt: u.receivedAt.toISOString(),
        })),
      documentReadings: h.readings
        .filter((r) => r.caseId === c.id)
        .map((r) => ({
          document: documentName(r.documentType),
          readAt: r.extractedAt.toISOString(),
          monthlyIncome: text(r.monthlyIncome),
          employer: r.employer,
          salaryCredit: text(r.salaryCredit),
          monthsWithSalary: r.monthsWithSalary,
          monthsCovered: r.monthsCovered,
          recurringObligations: text(r.recurringObligations),
          averageDailyBalance: text(r.averageDailyBalance),
          returnedItems: r.returnedItems,
          paymentsToGamblingOrLending: r.riskyMerchants,
        })),
      messages: h.messages
        .filter((m) => m.caseId === c.id)
        .map((m) => ({
          channel: say(BORROWER_MESSAGE_CHANNEL, m.channel),
          subject: m.subject,
          body: m.body,
          status: say(BORROWER_MESSAGE_STATUS, m.status),
          createdAt: m.createdAt.toISOString(),
          sentAt: iso(m.sentAt),
        })),
      loanAccount: account
        ? {
            accountNumber: account.coreAccountNumber,
            openedAt: account.openedAt.toISOString(),
            principal: account.principal.toString(),
            interest: account.interest.toString(),
            totalRepayable: account.totalRepayable.toString(),
            monthlyRate: account.monthlyRate,
            tenorMonths: account.tenorMonths,
            schedule: h.schedule
              .filter((s) => s.loanAccountId === account.id)
              .sort((x, y) => x.number - y.number)
              .map((s) => ({
                number: s.number,
                dueDate: s.dueDate,
                principal: s.principal.toString(),
                interest: s.interest.toString(),
                amount: s.amount.toString(),
              })),
            disbursements: h.disbursements
              .filter((d) => d.loanAccountId === account.id)
              .map((d) => ({
                reference: d.reference,
                amount: d.amount.toString(),
                destinationAccount: d.destinationAccount,
                disbursedAt: d.disbursedAt.toISOString(),
              })),
          }
        : null,
      disclosureStatement: (() => {
        const d = h.disclosures.find((x) => x.caseId === c.id);
        return d ? { acknowledgedAt: d.acknowledgedAt.toISOString(), statement: d.content } : null;
      })(),
      history: h.activity.flatMap((e) => {
        const what = BORROWER_VISIBLE_ACTIONS[e.action];
        return e.caseId === c.id && what ? [{ at: e.createdAt.toISOString(), what }] : [];
      }),
    };
  });
  return {
    about:
      "Personal data WhiteBank's lending system holds about you, prepared for your access request. Amounts are in Philippine pesos. Left out: the copy of your details as they were at each decision (your current details appear above), the credit bureau's score, staff notes and internal steps, and records the bank must not disclose.",
    generatedAt: now.toISOString(),
    applicant: {
      id: a.id,
      fullName: a.fullName,
      birthDate: a.birthDate,
      governmentIdLast4: a.governmentIdLast4,
      employer: a.employer,
      employmentMonths: a.employmentMonths,
      relationshipMonths: a.relationshipMonths,
      monthlyIncome: a.monthlyIncome.toString(),
      declaredMonthlyIncome: text(a.declaredMonthlyIncome),
      monthlyObligations: a.monthlyObligations.toString(),
      depositAccount: a.depositAccount,
      customerNumber: a.customerNumber,
    },
    consents: h.consents.map((c) => ({
      caseReference: refOf.get(c.caseId) ?? "",
      creditBureauCheck: c.creditBureauCheck,
      dataProcessing: c.dataProcessing,
      termsVersion: c.termsVersion,
      capturedAt: c.capturedAt.toISOString(),
    })),
    cases,
    bureauReports: h.bureau.map((b) => {
      const r = b.report;
      return {
        retrievedAt: b.retrievedAt.toISOString(),
        provider: typeof r.provider === "string" ? r.provider : "Credit bureau",
        fileDepth: r.fileDepth ?? null,
        tradeLines: r.tradeLines ?? null,
        utilisationPct: r.utilisationPct ?? null,
        delinquencies12m: r.delinquencies12m ?? null,
        existingDefault: r.existingDefault ?? null,
        monthsOnFile: r.monthsOnFile ?? null,
      };
    }),
    counterScans: h.scans.map((s) => ({
      document: (COUNTER_SCAN_KIND_LABEL as Record<string, string>)[s.kind] ?? "Document",
      scannedAt: s.scannedAt.toISOString(),
      fullName: s.fullName,
      birthDate: s.birthDate,
      governmentIdLast4: s.governmentIdLast4,
      employer: s.employer,
      monthlyIncome: text(s.monthlyIncome),
    })),
    intakeRecords: h.intake.map((d) => ({
      reviewedAt: iso(d.reviewedAt),
      caseReference: d.caseId ? (refOf.get(d.caseId) ?? null) : null,
      fullName: d.fullName,
      birthDate: d.birthDate,
      governmentIdLast4: d.governmentIdLast4,
      employer: d.employer,
      declaredMonthlyIncome: text(d.declaredMonthlyIncome),
      documentMonthlyIncome: text(d.documentMonthlyIncome),
      amount: text(d.amount),
      tenorMonths: d.tenorMonths,
      purpose: d.purpose,
      status: say(BORROWER_INTAKE_STATUS, d.status),
    })),
  };
}
