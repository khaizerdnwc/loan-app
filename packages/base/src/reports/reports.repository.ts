import { CaseStatus } from "@loan/core";
import { Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";

export interface Window {
  from: Date;
  /** Exclusive. */
  until: Date;
}

export interface KeyCount {
  key: string;
  label?: string;
  count: number;
}

const counts = (rows: { key: string | null; label?: string | null; n: string }[]): KeyCount[] =>
  rows.map((r) => ({
    key: r.key ?? "NONE",
    ...(r.label ? { label: r.label } : {}),
    count: Number(r.n),
  }));

/** One related-party application, internal to the report: no applicant or reference. */
export interface RelatedPartyRow {
  outcome: string;
  status: string;
  requestedAmount: string;
  approvedAmount: string | null;
  /** The level the approval used (null for an automatic approval; only read for approved rows). */
  levelCode: string | null;
  levelName: string | null;
  /** Approved, and by someone (or something) not delegated related-party loans. */
  outsideDelegation: boolean;
}

/**
 * Aggregate reads for the reports (PRD RPT-001, RPT-003), all from stored records: decision
 * records and the activity history (both insert-only) and the case table. Counts only: no
 * applicant data leaves this file.
 */
@Injectable()
export class ReportsRepository {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  /**
   * Related-party applications (PRD CMP-006): cases whose current decision was made in the
   * window and whose stored snapshot records a related-party applicant. The approval's level and
   * what it was delegated come from the APPROVED event of that decision (recorded at approval);
   * approvals recorded before the event carried them fall back to the approver's level today.
   * Amounts leave as numeric text for Money; no applicant data or reference is read.
   */
  async relatedParty(w: Window): Promise<RelatedPartyRow[]> {
    return this.ds.query(
      `SELECT d.outcome, c.status,
              c.requested_amount::text AS "requestedAmount",
              c.approved_amount::text AS "approvedAmount",
              lv.code AS "levelCode", lv.name AS "levelName",
              (c.approved_amount IS NOT NULL AND (
                CASE WHEN ap.details ? 'exceptionsDelegated'
                     THEN NOT ((ap.details -> 'exceptionsDelegated') ? 'RELATED_PARTY')
                     ELSE (now_l.code IS NULL OR NOT (now_l.exceptions ? 'RELATED_PARTY'))
                END)) AS "outsideDelegation"
         FROM loan_case c
         JOIN decision_record d ON d.id = c.decision_id
         LEFT JOIN LATERAL (
           SELECT e.details FROM activity_event e
            WHERE e.case_id = c.id AND e.action = 'APPROVED'
              AND e.details ->> 'decisionId' = d.id::text
            ORDER BY e.created_at DESC LIMIT 1) ap ON true
         LEFT JOIN staff s ON s.id = c.approved_by
         LEFT JOIN approval_level now_l ON now_l.code = s.approval_level
         LEFT JOIN approval_level lv ON lv.code = CASE WHEN ap.details ? 'approvalLevel'
                                                       THEN ap.details ->> 'approvalLevel'
                                                       ELSE now_l.code END
        WHERE d.created_at >= $1 AND d.created_at < $2
          AND (d.inputs -> 'applicant' ->> 'relatedParty') = 'true'
        ORDER BY d.created_at, c.id`,
      [w.from, w.until],
    );
  }

  /** Current decisions made in the window whose snapshot has no related-party field (before RS-PL-2). */
  async unflaggedDecisions(w: Window): Promise<number> {
    const [row] = (await this.ds.query(
      `SELECT count(*)::int AS n FROM loan_case c JOIN decision_record d ON d.id = c.decision_id
        WHERE d.created_at >= $1 AND d.created_at < $2
          AND NOT ((d.inputs -> 'applicant') ? 'relatedParty')`,
      [w.from, w.until],
    )) as { n: number }[];
    return row?.n ?? 0;
  }

  async outcomes(w: Window): Promise<KeyCount[]> {
    return counts(
      await this.ds.query(
        `SELECT outcome AS key, count(*) AS n FROM decision_record
          WHERE created_at >= $1 AND created_at < $2 GROUP BY outcome ORDER BY outcome`,
        [w.from, w.until],
      ),
    );
  }

  async reasonCodes(w: Window): Promise<KeyCount[]> {
    return counts(
      await this.ds.query(
        `SELECT r->>'code' AS key, min(r->>'staff') AS label, count(*) AS n
           FROM decision_record d, jsonb_array_elements(d.reason_codes) r
          WHERE d.created_at >= $1 AND d.created_at < $2
          GROUP BY 1 ORDER BY 2 DESC, 1`,
        [w.from, w.until],
      ),
    );
  }

  async referralTriggers(w: Window): Promise<KeyCount[]> {
    return counts(
      await this.ds.query(
        `SELECT t AS key, count(*) AS n
           FROM decision_record d, jsonb_array_elements_text(d.referral_triggers) t
          WHERE d.created_at >= $1 AND d.created_at < $2
          GROUP BY 1 ORDER BY 2 DESC, 1`,
        [w.from, w.until],
      ),
    );
  }

  /** Recommendations made in the window, from the history (a recommendation is never edited). */
  async recommendations(w: Window): Promise<{ total: number; overrideReasons: KeyCount[] }> {
    const [row] = (await this.ds.query(
      `SELECT count(*) AS n FROM activity_event
        WHERE action IN ('RECOMMENDED', 'RECOMMENDED_WITH_OVERRIDE')
          AND created_at >= $1 AND created_at < $2`,
      [w.from, w.until],
    )) as [{ n: string }];
    const reasons = counts(
      await this.ds.query(
        `SELECT details->>'overrideReason' AS key, count(*) AS n FROM activity_event
          WHERE action = 'RECOMMENDED_WITH_OVERRIDE' AND created_at >= $1 AND created_at < $2
          GROUP BY 1 ORDER BY 2 DESC, 1`,
        [w.from, w.until],
      ),
    );
    return { total: Number(row.n), overrideReasons: reasons };
  }

  /** Applications started in the window and how far each got. */
  async funnel(w: Window): Promise<{
    started: number;
    submitted: number;
    approved: number;
    disbursedCount: number;
    disbursedAmount: string;
  }> {
    const [row] = (await this.ds.query(
      `SELECT count(*) AS started,
              count(*) FILTER (WHERE c.decision_id IS NOT NULL) AS submitted,
              count(*) FILTER (WHERE c.approved_amount IS NOT NULL) AS approved,
              count(*) FILTER (WHERE c.status = $3) AS disbursed_count,
              -- Unbounded numeric: a total can exceed the per-loan numeric(14,2) width.
              COALESCE(sum(la.principal) FILTER (WHERE c.status = $3), 0)::numeric::text
                AS disbursed_amount
         FROM loan_case c LEFT JOIN loan_account la ON la.case_id = c.id
        WHERE c.created_at >= $1 AND c.created_at < $2`,
      [w.from, w.until, CaseStatus.Disbursed],
    )) as [
      {
        started: string;
        submitted: string;
        approved: string;
        disbursed_count: string;
        disbursed_amount: string;
      },
    ];
    return {
      started: Number(row.started),
      submitted: Number(row.submitted),
      approved: Number(row.approved),
      disbursedCount: Number(row.disbursed_count),
      disbursedAmount: row.disbursed_amount,
    };
  }

  async statuses(w: Window): Promise<KeyCount[]> {
    return counts(
      await this.ds.query(
        `SELECT status AS key, count(*) AS n FROM loan_case
          WHERE created_at >= $1 AND created_at < $2 GROUP BY status ORDER BY 2 DESC, 1`,
        [w.from, w.until],
      ),
    );
  }
}
