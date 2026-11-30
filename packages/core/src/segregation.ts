import type { ReportPeriod } from "./operations";

/**
 * Segregation of duties (PRD CMP-011): every maker-checker pair the system completed, checked
 * after the fact. Maker-checker is enforced when each step is taken (a self-approval is refused
 * with 403 and nothing is written, so refused attempts are not recorded); this report shows
 * Compliance that it held, from the records each step left.
 */
export const SegregationPairType = {
  /** A referred case: the loan officer's recommendation, then an approver's approval. */
  CaseApproval: "CASE_APPROVAL",
  /** Booking: loan operations submits, a supervisor approves (or retries) it. */
  Booking: "BOOKING",
  /** A product's automation mode change: drafted by one administrator, approved by another. */
  AutomationChange: "AUTOMATION_CHANGE",
  /** A feature flag change, likewise. */
  FeatureFlagChange: "FEATURE_FLAG_CHANGE",
  /** A business calendar change, likewise. */
  CalendarChange: "CALENDAR_CHANGE",
} as const;
export type SegregationPairType = (typeof SegregationPairType)[keyof typeof SegregationPairType];

export const SEGREGATION_PAIR_LABEL: Record<SegregationPairType, string> = {
  CASE_APPROVAL: "Recommendation and approval",
  BOOKING: "Booking submission and approval",
  AUTOMATION_CHANGE: "Automation mode change",
  FEATURE_FLAG_CHANGE: "Feature flag change",
  CALENDAR_CHANGE: "Business calendar change",
};

/** One completed pair: who made the item, who checked it, and when it was checked. */
export interface SegregationPairView {
  type: SegregationPairType;
  /** When the checker acted (the period is filtered on this). */
  at: string;
  /** Null when no maker step was found for the checker's step (shown, never hidden). */
  makerId: string | null;
  makerName: string | null;
  checkerId: string;
  checkerName: string;
  /** What the checker did, in words ("Approved", "Booked and disbursed", …). */
  action: string;
  /** What it was about: a case reference, a product, a flag, a calendar date. No applicant data. */
  target: string;
  /** Maker and checker are the same person: a self-approval that got through. */
  selfApproved: boolean;
}

export interface SegregationTypeCount {
  type: SegregationPairType;
  label: string;
  /** Where the pair is read from, in words. */
  source: string;
  /** Pairs completed in the period. */
  checked: number;
  /** Of those, maker and checker the same person. */
  selfApproved: number;
  /** Of those, no maker step found. */
  makerMissing: number;
}

export interface SegregationReport {
  period: ReportPeriod;
  types: SegregationTypeCount[];
  /** Every self-approval in the period, newest first, at most `cap`. */
  selfApprovals: SegregationPairView[];
  /** The pairs in the period, newest first, at most `cap`. */
  pairs: SegregationPairView[];
  /** The most rows either list holds. */
  cap: number;
  /** More pairs were completed in the period than `pairs` shows. */
  truncated: boolean;
  /** More self-approvals were found in the period than `selfApprovals` shows. */
  selfApprovalsTruncated: boolean;
}
