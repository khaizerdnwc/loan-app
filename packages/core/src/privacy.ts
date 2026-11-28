import type { DisclosureContent } from "./disclosure";

/**
 * A data subject's access request (PRD CMP-004): everything lending holds on one applicant,
 * as one JSON file for Compliance to hand over. Written for the applicant: stages, outcomes
 * and statuses are in their words (never internal codes or staff wording), decisions carry
 * the borrower's reason wording (no score or grade), history carries what happened and when
 * (no staff notes), and nothing about an AML review is included (no tipping-off).
 */

export interface DataAccessExport {
  /** What this file is, and what it leaves out, for whoever opens it. */
  about: string;
  generatedAt: string;
  applicant: {
    id: string;
    fullName: string;
    birthDate: string;
    /** Lending keeps only the last 4 digits of the government ID. */
    governmentIdLast4: string;
    employer: string;
    employmentMonths: number;
    relationshipMonths: number;
    monthlyIncome: string;
    declaredMonthlyIncome: string | null;
    monthlyObligations: string;
    depositAccount: string;
    customerNumber: string | null;
  };
  consents: {
    caseReference: string;
    creditBureauCheck: boolean;
    dataProcessing: boolean;
    termsVersion: string;
    capturedAt: string;
  }[];
  cases: DataAccessCase[];
  /** The credit bureau's report as lending last fetched it (the bureau score is left out). */
  bureauReports: {
    retrievedAt: string;
    provider: string;
    fileDepth: unknown;
    tradeLines: unknown;
    utilisationPct: unknown;
    delinquencies12m: unknown;
    existingDefault: unknown;
    monthsOnFile: unknown;
  }[];
  /** Documents scanned at the counter (OCR) that fed this applicant's details. */
  counterScans: {
    document: string;
    scannedAt: string;
    fullName: string | null;
    birthDate: string | null;
    governmentIdLast4: string | null;
    employer: string | null;
    monthlyIncome: string | null;
  }[];
  /** Rows read from an emailed or uploaded file that matched or became this applicant's application. */
  intakeRecords: {
    /** When a loan officer reviewed the row (null while it waits). */
    reviewedAt: string | null;
    caseReference: string | null;
    fullName: string | null;
    birthDate: string | null;
    governmentIdLast4: string | null;
    employer: string | null;
    declaredMonthlyIncome: string | null;
    documentMonthlyIncome: string | null;
    amount: string | null;
    tenorMonths: number | null;
    purpose: string | null;
    status: string;
  }[];
}

export interface DataAccessCase {
  reference: string;
  product: string;
  requestedAmount: string;
  requestedTenorMonths: number;
  purpose: string;
  /** How the application reached WhiteBank, in words. */
  channel: string;
  /** Where the application is, in the applicant's words (internal booking steps read as one). */
  stage: string;
  createdAt: string;
  approvedAmount: string | null;
  approvedTenorMonths: number | null;
  /** Each automated decision on the case, oldest first, in words. */
  decisions: { decidedAt: string; outcome: string; reasons: string[] }[];
  documents: {
    document: string;
    status: string;
    requestedAt: string;
    receivedAt: string | null;
    fileName: string | null;
  }[];
  /** Every file received for a requested document, earliest first (a document asked for again keeps each upload). */
  documentUploads: {
    document: string;
    fileName: string;
    pages: number | null;
    receivedAt: string;
  }[];
  /** What was read from the documents received (OCR), as figures; no staff comparison. */
  documentReadings: {
    document: string;
    readAt: string;
    monthlyIncome: string | null;
    employer: string | null;
    salaryCredit: string | null;
    monthsWithSalary: number | null;
    monthsCovered: number | null;
    recurringObligations: string | null;
    averageDailyBalance: string | null;
    returnedItems: number | null;
    paymentsToGamblingOrLending: boolean | null;
  }[];
  messages: {
    channel: string;
    subject: string;
    body: string;
    status: string;
    createdAt: string;
    sentAt: string | null;
  }[];
  /** The booked loan, when there is one: core's account, its schedule and the disbursement. */
  loanAccount: {
    accountNumber: string;
    openedAt: string;
    principal: string;
    interest: string;
    totalRepayable: string;
    monthlyRate: string;
    tenorMonths: number;
    schedule: {
      number: number;
      dueDate: string;
      principal: string;
      interest: string;
      amount: string;
    }[];
    disbursements: {
      reference: string;
      amount: string;
      destinationAccount: string;
      disbursedAt: string;
    }[];
  } | null;
  /** The disclosure statement the applicant acknowledged at signing, as they saw it. */
  disclosureStatement: { acknowledgedAt: string; statement: DisclosureContent } | null;
  /** What happened on the case and when, in words; staff notes and internal steps are not part of it. */
  history: { at: string; what: string }[];
}
