"use client";

import {
  AUTOMATIC_APPROVAL,
  type CaseStatus,
  type DecisionMixReport,
  type OriginationFunnelReport,
  OVERRIDE_REASON_LABEL,
  type OverrideReason,
  type RelatedPartyReport,
  STATUS_LABEL,
  type TurnaroundReport,
  type TurnaroundStage,
} from "@loan/core";
import {
  BarList,
  type BarTone,
  Callout,
  Card,
  type Column,
  DonutChart,
  EmptyState,
  formatDate,
  formatNumber,
  formatPeso,
  formatRatioPercent,
  MiniBars,
  StagePill,
  StatCard,
  Table,
} from "@loan/ui";
import { businessDuration, calendarNote } from "@/components/sla";
import { DECIDED_CENTRE, notComputedNote, PERIODS, RATE_NOT_COMPUTED } from "@/lib/reports";

/** Outcome words and tones (every BarTone is also a chart tone). */
const OUTCOME: Record<string, { label: string; tone: BarTone }> = {
  AUTO_APPROVE: { label: "Auto-approve", tone: "ok" },
  REFER: { label: "Refer", tone: "gold" },
  AUTO_DECLINE: { label: "Auto-decline", tone: "bad" },
};

/**
 * Outcome counts as donut data: sized and labelled by the API's share of the counts (never a
 * browser-computed one), the count as the figure. Counts only, no amounts.
 */
function outcomeSlices(outcomes: { key: string; count: number; share: string }[]) {
  return outcomes.map((o) => ({
    label: OUTCOME[o.key]?.label ?? o.key,
    value: o.count,
    share: o.share,
    tone: OUTCOME[o.key]?.tone,
  }));
}

const STAGE_LABEL: Record<OriginationFunnelReport["stages"][number]["key"], string> = {
  STARTED: "Started",
  SUBMITTED: "Submitted",
  APPROVED: "Approved",
  DISBURSED: "Disbursed",
};

function periodLine(p: { from: string; to: string }): string {
  return `${formatDate(p.from)} – ${formatDate(p.to)}`;
}

const DAY_MS = 86_400_000;
/** The longest period the screens offer, in days. */
const LONGEST = Math.max(...PERIODS.map((p) => Number(p.value)));

/** How many days a report covers, both ends included ("2026-11-22" to "2026-11-28" is 7). */
export function periodDays(p: { from: string; to: string }): number {
  return Math.round((Date.parse(p.to) - Date.parse(p.from)) / DAY_MS) + 1;
}

/**
 * No data for the period: the shared empty state. The hint to widen the period shows only
 * when a longer one exists; at the longest it would point nowhere.
 */
function Empty({ children, period }: { children: string; period: { from: string; to: string } }) {
  return (
    <EmptyState
      title={children}
      hint={periodDays(period) < LONGEST ? "Choose a longer period to see more." : undefined}
    />
  );
}

/** RPT-003: the decision mix, from stored decision records. */
export function DecisionMixView({ report: r }: { report: DecisionMixReport }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 min-[521px]:grid-cols-2 min-[1100px]:grid-cols-4">
        <StatCard label="Decisions" value={formatNumber(r.decisions)} note={periodLine(r.period)} />
        <StatCard
          label="Straight-through rate"
          // A rate over no decisions is words, not "0.0%" (shared with the Dashboard).
          value={r.decisions ? formatRatioPercent(r.straightThroughRate) : RATE_NOT_COMPUTED}
          note={
            r.decisions
              ? "Decided with no human touch"
              : notComputedNote("decisions", "in this period")
          }
        />
        <StatCard
          label="Override rate"
          value={r.recommendations ? formatRatioPercent(r.overrideRate) : RATE_NOT_COMPUTED}
          note={
            r.recommendations
              ? `${formatNumber(r.overrides)} of ${formatNumber(r.recommendations)} recommendations`
              : notComputedNote("recommendations", "in this period")
          }
        />
        <StatCard
          label="Referred"
          value={formatNumber(r.outcomes.find((o) => o.key === "REFER")?.count ?? 0)}
          note="Sent to a loan officer"
        />
      </div>
      <div className="grid gap-4 min-[1100px]:grid-cols-2">
        <Card region title="Decision mix">
          {r.decisions ? (
            <DonutChart
              label="Decision mix"
              data={outcomeSlices(r.outcomes)}
              centre={{ value: formatNumber(r.decisions), label: DECIDED_CENTRE }}
            />
          ) : (
            <Empty period={r.period}>No decisions in this period.</Empty>
          )}
        </Card>
        <Card title="Referral triggers">
          {r.referralTriggers.length ? (
            <BarList
              label="Referral triggers"
              bars={r.referralTriggers.map((t) => ({
                label: t.key,
                value: t.count,
                display: formatNumber(t.count),
                tone: "gold",
              }))}
            />
          ) : (
            <Empty period={r.period}>No referrals in this period.</Empty>
          )}
        </Card>
        <Card title="Reason codes">
          {r.reasonCodes.length ? (
            <BarList
              label="Reason codes"
              bars={r.reasonCodes.map((c) => ({
                label: c.label ? `${c.key} · ${c.label}` : c.key,
                value: c.count,
                display: formatNumber(c.count),
              }))}
            />
          ) : (
            <Empty period={r.period}>No reason codes in this period.</Empty>
          )}
        </Card>
        <Card title="Overrides by reason">
          {r.overrideReasons.length ? (
            <BarList
              label="Overrides by reason"
              bars={r.overrideReasons.map((o) => ({
                label: OVERRIDE_REASON_LABEL[o.key as OverrideReason]
                  ? `${o.key} · ${OVERRIDE_REASON_LABEL[o.key as OverrideReason]}`
                  : o.key,
                value: o.count,
                display: formatNumber(o.count),
                tone: "gold",
              }))}
            />
          ) : (
            <Empty period={r.period}>No overrides in this period.</Empty>
          )}
        </Card>
      </div>
    </div>
  );
}

/**
 * CMP-006: related-party lending, from the decisions' stored snapshots. Counts and peso totals
 * only (no case or applicant), like the other reports.
 */
export function RelatedPartyView({ report: r }: { report: RelatedPartyReport }) {
  const outside = r.approvedOutsideDelegation;
  return (
    <div className="flex flex-col gap-4">
      {/* Peso figures: four across only from 1440px (R6 walk), px-only breakpoints. */}
      <div className="grid gap-4 min-[521px]:grid-cols-2 min-[1100px]:grid-cols-3 min-[1440px]:grid-cols-4">
        <StatCard
          label="Related-party applications"
          value={formatNumber(r.applications)}
          note={periodLine(r.period)}
        />
        <StatCard
          label="Requested"
          value={formatPeso(r.requestedAmount)}
          note="Sum of the amounts asked for"
        />
        <StatCard
          label="Approved"
          value={formatPeso(r.approvedAmount)}
          note="Sum of the amounts approved"
        />
        <StatCard
          label="Approved outside the delegation"
          value={formatNumber(outside)}
          note={
            outside === 0
              ? "None: every approval was by a level delegated related-party loans"
              : "Approved by a level not delegated related-party loans, or automatically"
          }
        />
      </div>
      {outside > 0 && (
        <Callout tone="bad" lead="Check these approvals.">
          {formatNumber(outside)} related-party{" "}
          {outside === 1 ? "application was" : "applications were"} approved outside the approval
          matrix's delegation in this period. Compliance can find them in the audit log (Approved
          entries in this period) and follow them up.
        </Callout>
      )}
      {r.unflaggedDecisions > 0 && (
        <p className="text-xs text-mist-500">
          {formatNumber(r.unflaggedDecisions)} decision
          {r.unflaggedDecisions === 1 ? "" : "s"} in this period were made under a rule set that
          does not record the related-party flag, so{" "}
          {r.unflaggedDecisions === 1 ? "it is" : "they are"} not counted here.
        </p>
      )}
      <div className="grid gap-4 min-[1100px]:grid-cols-2">
        <Card region title="How they were decided">
          {r.applications ? (
            <DonutChart
              label="How they were decided"
              data={outcomeSlices(r.outcomes)}
              centre={{ value: formatNumber(r.applications), label: DECIDED_CENTRE }}
            />
          ) : (
            <Empty period={r.period}>No related-party applications in this period.</Empty>
          )}
        </Card>
        <Card title="Approved by level">
          {r.approvals.length ? (
            <BarList
              label="Approved by level"
              bars={r.approvals.map((a) =>
                // No person approved it: words only (no machine key), and in the bad tone, since
                // a related party approved automatically is outside the delegation.
                a.key === AUTOMATIC_APPROVAL
                  ? {
                      label: "Approved automatically",
                      value: a.count,
                      display: formatNumber(a.count),
                      tone: "bad" as const,
                    }
                  : {
                      label: a.label ? `${a.key} · ${a.label}` : a.key,
                      value: a.count,
                      display: formatNumber(a.count),
                    },
              )}
            />
          ) : (
            <Empty period={r.period}>No related-party approvals in this period.</Empty>
          )}
        </Card>
        <Card title="Where they are now">
          {r.statuses.length ? (
            <BarList
              label="Where they are now"
              bars={r.statuses.map((s) => ({
                label: STATUS_LABEL[s.key as CaseStatus] ?? s.key,
                value: s.count,
                display: formatNumber(s.count),
              }))}
            />
          ) : (
            <Empty period={r.period}>No related-party applications in this period.</Empty>
          )}
        </Card>
      </div>
    </div>
  );
}

/** RPT-001: the origination funnel, from the applications started in the period. */
export function FunnelView({ report: r }: { report: OriginationFunnelReport }) {
  const started = r.stages[0]?.count ?? 0;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 min-[521px]:grid-cols-2 min-[1100px]:grid-cols-4">
        {r.stages.map((s, i) => {
          const before = r.stages[i - 1];
          const previous = STAGE_LABEL[before?.key ?? "STARTED"].toLowerCase();
          // A conversion from a stage nobody reached has no denominator: words, not "0.0%".
          const conversion = before?.count
            ? `${formatRatioPercent(s.conversion)} of ${previous}`
            : `None ${previous}, so no conversion`;
          return (
            <StatCard
              key={s.key}
              label={STAGE_LABEL[s.key]}
              value={formatNumber(s.count)}
              note={
                i === 0
                  ? periodLine(r.period)
                  : s.key === "DISBURSED"
                    ? `${conversion} · ${formatPeso(r.disbursedAmount)}`
                    : conversion
              }
            />
          );
        })}
      </div>
      <div className="grid gap-4 min-[1100px]:grid-cols-2">
        <Card region title="Funnel">
          {started ? (
            <MiniBars
              label="Funnel"
              data={r.stages.map((s, i) => ({
                label: STAGE_LABEL[s.key],
                value: s.count,
                tone: i === r.stages.length - 1 ? "gold" : "ink",
              }))}
            />
          ) : (
            <Empty period={r.period}>No applications started in this period.</Empty>
          )}
        </Card>
        <Card title="Where they are now">
          {r.byStatus.length ? (
            <BarList
              label="Where they are now"
              bars={r.byStatus.map((s) => ({
                label: STATUS_LABEL[s.key as CaseStatus] ?? s.key,
                value: s.count,
                display: `${formatNumber(s.count)} · ${formatRatioPercent(s.share)}`,
                tone: "gold",
              }))}
            />
          ) : (
            <Empty period={r.period}>No applications started in this period.</Empty>
          )}
        </Card>
      </div>
    </div>
  );
}

const businessTime = (m: number | null) => (m === null ? "—" : businessDuration(m));

const TURNAROUND_COLUMNS: Column<TurnaroundStage>[] = [
  { key: "stage", header: "Stage", render: (s) => <StagePill status={s.status} /> },
  { key: "visits", header: "Visits", numeric: true, render: (s) => formatNumber(s.visits) },
  { key: "median", header: "Median", numeric: true, render: (s) => businessTime(s.medianMinutes) },
  {
    key: "p90",
    header: "90th percentile",
    numeric: true,
    render: (s) => businessTime(s.p90Minutes),
  },
  { key: "target", header: "SLA", numeric: true, render: (s) => businessTime(s.targetMinutes) },
  {
    key: "within",
    header: "Within SLA",
    numeric: true,
    // The API gives no share without a target or without visits: say which, not a bare dash.
    render: (s) =>
      s.withinTargetShare !== null
        ? formatRatioPercent(s.withinTargetShare)
        : s.targetMinutes === null
          ? "No SLA"
          : "No visits",
  },
];

/** RPT-002: business time per stage for the stage visits that ended in the period. */
export function TurnaroundView({ report: r }: { report: TurnaroundReport }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Open past SLA"
          value={formatNumber(r.openNow.breached)}
          note="Right now, in a stage with an SLA"
        />
        <StatCard
          label="Open at risk"
          value={formatNumber(r.openNow.atRisk)}
          note="2 business hours or less left"
        />
        <StatCard label="Open on track" value={formatNumber(r.openNow.onTrack)} />
      </div>
      <Card region title="Time per stage">
        <p className="mb-3 text-sm text-mist-500">
          Business time: Monday to Friday, {r.businessDay.start}–{r.businessDay.end} Manila, less
          holidays. Stage visits that ended {periodLine(r.period)}.
        </p>
        <Table
          caption="Business time per stage"
          columns={TURNAROUND_COLUMNS}
          rows={r.stages}
          rowKey={(s) => s.status}
          empty="No stages with an SLA."
        />
        {r.holidays.length > 0 && (
          <p className="mt-3 text-xs text-mist-500">
            Holidays skipped: {r.holidays.map((h) => `${formatDate(h.date)} ${h.name}`).join(" · ")}
          </p>
        )}
        {calendarNote(r.holidayCalendarEnds, r.period.to) && (
          <Callout tone="warn" className="mt-3">
            {calendarNote(r.holidayCalendarEnds, r.period.to)}
          </Callout>
        )}
      </Card>
    </div>
  );
}
