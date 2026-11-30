import {
  SEGREGATION_PAIR_LABEL,
  type SegregationPairType,
  type SegregationPairView,
  type SegregationReport,
  type SegregationTypeCount,
} from "@loan/core";
import { Injectable } from "@nestjs/common";
import { reportPeriod } from "./period";
import { type PairRow, SegregationRepository } from "./segregation.repository";

/** The most rows each list returns (the counts always cover the whole period). */
export const SEGREGATION_CAP = 200;

const TYPES: SegregationPairType[] = [
  "CASE_APPROVAL",
  "BOOKING",
  "AUTOMATION_CHANGE",
  "FEATURE_FLAG_CHANGE",
  "CALENDAR_CHANGE",
];

/** Where each pair is read from, for the screen. */
const SOURCE: Record<SegregationPairType, string> = {
  CASE_APPROVAL:
    "The approval in the case history, and the recommendation it acted on (the latest one before it).",
  BOOKING:
    "The supervisor's booking approval or retry in the case history (a failed core call included), and the submission before it.",
  AUTOMATION_CHANGE: "The approved automation change request: who drafted it and who approved it.",
  FEATURE_FLAG_CHANGE:
    "The approved feature flag change request: who drafted it and who approved it.",
  CALENDAR_CHANGE: "The approved calendar change request: who drafted it and who approved it.",
};

/** What the checker did, in words. */
const STEP: Record<string, string> = {
  APPROVED: "Approved the case",
  BOOKING_APPROVED: "Approved the booking (booked and disbursed)",
  BOOKING_RETRIED: "Retried the booking (booked and disbursed)",
  BOOKING_FAILED: "Approved the booking (core banking failed)",
  AUTOMATION_SET_MODE: "Approved an automation mode change",
  AUTOMATION_KILL_SWITCH_OFF: "Approved turning the kill switch off",
  AUTOMATION_SET_EXTERNAL_ENGINE: "Approved an external decision engine change",
  FLAG_ON: "Approved switching a module on",
  FLAG_OFF: "Approved switching a module off",
  HOLIDAY_ADD: "Approved adding a holiday",
  HOLIDAY_REMOVE: "Approved removing a holiday",
};

/**
 * Segregation of duties (PRD CMP-011): every maker-checker pair completed in a period, read
 * from the record of each step, with the ones where maker and checker are the same person
 * (self-approvals that got through; maker-checker refuses them when the step is taken, so
 * this should stay empty). Read-only, computed on each request: no table, nothing cached.
 * Refused self-approval attempts write nothing, so they are not in it.
 */
@Injectable()
export class SegregationService {
  constructor(private readonly repo: SegregationRepository) {}

  async report(from?: string, to?: string): Promise<SegregationReport> {
    const { period, window } = reportPeriod(from, to);
    const [counts, pairs, selfApprovals] = await Promise.all([
      this.repo.typeCounts(window),
      this.repo.pairs(window, SEGREGATION_CAP),
      this.repo.pairs(window, SEGREGATION_CAP, true),
    ]);
    const byType = new Map(counts.map((c) => [c.type, c]));
    const types: SegregationTypeCount[] = TYPES.map((type) => {
      const c = byType.get(type);
      return {
        type,
        label: SEGREGATION_PAIR_LABEL[type],
        source: SOURCE[type],
        checked: Number(c?.checked ?? 0),
        selfApproved: Number(c?.self_approved ?? 0),
        makerMissing: Number(c?.maker_missing ?? 0),
      };
    });
    const total = types.reduce((n, t) => n + t.checked, 0);
    const selfTotal = types.reduce((n, t) => n + t.selfApproved, 0);
    return {
      period,
      types,
      selfApprovals: selfApprovals.map(view),
      pairs: pairs.map(view),
      cap: SEGREGATION_CAP,
      truncated: total > pairs.length,
      selfApprovalsTruncated: selfTotal > selfApprovals.length,
    };
  }
}

function view(r: PairRow): SegregationPairView {
  return {
    type: r.type,
    at: new Date(r.at).toISOString(),
    makerId: r.maker_id,
    makerName: r.maker_id ? (r.maker_name ?? r.maker_id) : null,
    checkerId: r.checker_id,
    checkerName: r.checker_name,
    action: STEP[r.step] ?? r.step,
    target: r.target,
    selfApproved: r.maker_id !== null && r.maker_id === r.checker_id,
  };
}
