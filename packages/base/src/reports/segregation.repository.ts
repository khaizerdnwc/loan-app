import type { SegregationPairType } from "@loan/core";
import { Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import type { Window } from "./reports.repository";

/** One completed maker-checker pair, as read from the records of its two steps. */
export interface PairRow {
  type: SegregationPairType;
  at: Date;
  maker_id: string | null;
  maker_name: string | null;
  checker_id: string;
  checker_name: string;
  step: string;
  target: string;
}

export interface TypeCountRow {
  type: SegregationPairType;
  checked: string;
  self_approved: string;
  maker_missing: string;
}

/**
 * Every maker-checker pair completed in [$1, $2), one row each, from the record of each step
 * itself, never from a pointer the case carries now (a case row's `recommended_by` or a
 * booking's `maker_id` and `checker_id` are overwritten by a later step or a retry):
 *
 * - CASE_APPROVAL: each APPROVED activity event (the approver) and the latest RECOMMENDED /
 *   RECOMMENDED_WITH_OVERRIDE event before it on that case (the recommendation it acted on;
 *   a return and a new recommendation make the newer one the maker).
 * - BOOKING: each BOOKING_APPROVED, BOOKING_RETRIED or BOOKING_FAILED event by a person (the
 *   supervisor's step: a failed core call is still their approval) and the latest
 *   BOOKING_SUBMITTED before it on that case (loan operations).
 * - AUTOMATION_CHANGE, FEATURE_FLAG_CHANGE, CALENDAR_CHANGE: each APPROVED change request; the
 *   request row is the record of both steps (requested_by when drafted, decided_by when
 *   approved).
 *
 * The period is the checker's step. Names come from the staff table; no applicant data.
 */
const PAIRS = `
  WITH pair AS (
    SELECT 'CASE_APPROVAL' AS type, a.created_at AS at,
           (SELECT r.actor_id FROM activity_event r
             WHERE r.case_id = a.case_id
               AND r.action IN ('RECOMMENDED', 'RECOMMENDED_WITH_OVERRIDE')
               AND r.created_at < a.created_at
             ORDER BY r.created_at DESC, r.id DESC LIMIT 1) AS maker_id,
           a.actor_id AS checker_id, a.action AS step, c.reference AS target
      FROM activity_event a JOIN loan_case c ON c.id = a.case_id
     WHERE a.action = 'APPROVED' AND a.created_at >= $1 AND a.created_at < $2
    UNION ALL
    SELECT 'BOOKING', a.created_at,
           (SELECT s.actor_id FROM activity_event s
             WHERE s.case_id = a.case_id AND s.action = 'BOOKING_SUBMITTED'
               AND s.created_at < a.created_at
             ORDER BY s.created_at DESC, s.id DESC LIMIT 1),
           a.actor_id, a.action, c.reference
      FROM activity_event a JOIN loan_case c ON c.id = a.case_id
     WHERE a.action IN ('BOOKING_APPROVED', 'BOOKING_RETRIED', 'BOOKING_FAILED')
       AND a.actor_id <> 'SYSTEM'
       AND a.created_at >= $1 AND a.created_at < $2
    UNION ALL
    SELECT 'AUTOMATION_CHANGE', x.decided_at, x.requested_by, x.decided_by,
           'AUTOMATION_' || x.kind, x.product_code
      FROM automation_change x
     WHERE x.status = 'APPROVED' AND x.decided_at >= $1 AND x.decided_at < $2
    UNION ALL
    SELECT 'FEATURE_FLAG_CHANGE', f.decided_at, f.requested_by, f.decided_by,
           CASE WHEN f.requested_enabled THEN 'FLAG_ON' ELSE 'FLAG_OFF' END, f.flag_key
      FROM feature_flag_change f
     WHERE f.status = 'APPROVED' AND f.decided_at >= $1 AND f.decided_at < $2
    UNION ALL
    SELECT 'CALENDAR_CHANGE', h.decided_at, h.requested_by, h.decided_by,
           'HOLIDAY_' || h.action, to_char(h.holiday_date, 'YYYY-MM-DD')
      FROM business_holiday_change h
     WHERE h.status = 'APPROVED' AND h.decided_at >= $1 AND h.decided_at < $2
  )`;

const NAMED = `
  SELECT p.type, p.at, p.maker_id, mk.full_name AS maker_name, p.checker_id,
         coalesce(ck.full_name, p.checker_id) AS checker_name, p.step, p.target
    FROM pair p
    LEFT JOIN staff mk ON mk.id = p.maker_id
    LEFT JOIN staff ck ON ck.id = p.checker_id`;

/** Reads for the segregation-of-duties check (PRD CMP-011). Read-only. */
@Injectable()
export class SegregationRepository {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  /** Per pair type: pairs checked, self-approvals, and pairs with no maker step found. */
  typeCounts(w: Window): Promise<TypeCountRow[]> {
    return this.ds.query(
      `${PAIRS}
       SELECT type, count(*) AS checked,
              count(*) FILTER (WHERE maker_id = checker_id) AS self_approved,
              count(*) FILTER (WHERE maker_id IS NULL) AS maker_missing
         FROM pair GROUP BY type`,
      [w.from, w.until],
    );
  }

  /** The pairs, newest first; only self-approvals when `selfOnly`. Filtered before the cap. */
  pairs(w: Window, cap: number, selfOnly = false): Promise<PairRow[]> {
    return this.ds.query(
      `${PAIRS}
       ${NAMED}
        ${selfOnly ? "WHERE p.maker_id = p.checker_id" : ""}
        ORDER BY p.at DESC, p.type, p.target
        LIMIT $3`,
      [w.from, w.until, cap],
    );
  }
}
