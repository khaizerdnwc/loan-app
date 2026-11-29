/**
 * The credit memo (PRD WF-008): the loan officer's written assessment of a referred case,
 * pre-filled from the case's own records and saved in versions the approver reads.
 */

/** The memo's sections: a summary pre-filled from the case, then the officer's judgement. */
export interface CreditMemoSections {
  summary: string;
  strengths: string;
  risks: string;
  mitigants: string;
  recommendation: string;
}

/** The longest any one section may be. */
export const CREDIT_MEMO_SECTION_MAX = 4000;

export interface CreditMemoVersionView {
  version: number;
  sections: CreditMemoSections;
  authorName: string;
  createdAt: string;
}

export interface CreditMemoView {
  /** The newest saved version, or null before the first save. */
  latest: CreditMemoVersionView | null;
  /** Every saved version, newest first (who and when). */
  versions: { version: number; authorName: string; createdAt: string }[];
  /** A draft pre-filled from the case, offered only before the first save. */
  draft: CreditMemoSections | null;
  /** Whether the caller may save a new version now, and why not when they may not. */
  editable: boolean;
  readOnlyReason: string | null;
}

/** POST /cases/:id/credit-memo: a new version on top of the version the officer started from. */
export interface SaveCreditMemoRequest {
  /** The version the edit started from (0 before the first save). */
  baseVersion: number;
  sections: CreditMemoSections;
}
