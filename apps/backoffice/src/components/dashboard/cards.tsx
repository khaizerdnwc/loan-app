"use client";

import type {
  CaseSummary,
  DecisionMixReport,
  OriginationFunnelReport,
  ProviderUsageView,
  SimulationServiceView,
} from "@loan/core";
import {
  Card,
  type ChartDatum,
  type ChartTone,
  type Column,
  DonutChart,
  EmptyState,
  formatNumber,
  formatPeso,
  KeyValues,
  MiniBars,
  OutcomePill,
  Pill,
  ROW_LINK,
  SimulatedLabel,
  StagePill,
  Table,
} from "@loan/ui";
import Link from "next/link";
import type { ReactNode } from "react";
import { DECIDED_CENTRE } from "@/lib/reports";
import { MODE_LABEL } from "@/lib/simulation";
import { DASHBOARD_LIST_SIZE } from "./sources";

const STAGE_LABEL: Record<OriginationFunnelReport["stages"][number]["key"], string> = {
  STARTED: "Started",
  SUBMITTED: "Submitted",
  APPROVED: "Approved",
  DISBURSED: "Disbursed",
};

const OUTCOME: Record<string, { label: string; tone: ChartTone }> = {
  AUTO_APPROVE: { label: "Auto-approve", tone: "ok" },
  REFER: { label: "Refer", tone: "gold" },
  AUTO_DECLINE: { label: "Auto-decline", tone: "bad" },
};

/** Applications started in the period, by how far they got: counts, one bar per stage. */
export function FunnelCard({
  report,
  period,
  aside,
}: {
  report: OriginationFunnelReport;
  period: string;
  aside?: ReactNode;
}) {
  const data: ChartDatum[] = report.stages.map((s) => ({
    label: STAGE_LABEL[s.key],
    value: s.count,
    tone: s.key === "DISBURSED" ? "ok" : s.key === "APPROVED" ? "gold" : "ink",
  }));
  return (
    <Card title="Applications by stage" aside={aside}>
      <MiniBars
        label={`Applications started in the last ${period}, by stage reached`}
        data={data}
        empty="No applications in this period"
        zeroText="No applications were started in this period."
      />
    </Card>
  );
}

/** Decisions in the period by outcome: counts, with the API's share of each. */
export function DecisionMixCard({
  report,
  period,
  aside,
}: {
  report: DecisionMixReport;
  period: string;
  aside?: ReactNode;
}) {
  const data: ChartDatum[] = report.outcomes.map((o) => ({
    label: OUTCOME[o.key]?.label ?? o.key,
    value: o.count,
    share: o.share,
    tone: OUTCOME[o.key]?.tone,
  }));
  return (
    <Card title="Decisions by outcome" aside={aside}>
      <DonutChart
        label={`Decisions in the last ${period}, by outcome`}
        data={data}
        centre={{ value: formatNumber(report.decisions), label: DECIDED_CENTRE }}
        empty="No decisions in this period"
        zeroText="No decisions were made in this period."
      />
    </Card>
  );
}

/** Admin: the simulated services' failure modes; any service not answering normally listed. */
export function ServiceStatusCard({
  services,
  aside,
}: {
  services: SimulationServiceView[];
  aside?: ReactNode;
}) {
  const failing = services.filter((s) => s.mode !== "OK");
  return (
    <Card
      title="Service status"
      aside={
        <span className="flex flex-wrap items-center gap-2">
          <SimulatedLabel />
          {aside}
        </span>
      }
    >
      <p className="text-sm">
        <span className="text-lg font-extrabold text-ink-900 tabular-nums">
          {formatNumber(services.length - failing.length)} of {formatNumber(services.length)}
        </span>{" "}
        services answering normally
      </p>
      {failing.length === 0 ? (
        <p className="mt-2 text-xs text-mist-500">No failure mode is set.</p>
      ) : (
        <ul aria-label="Services with a failure mode" className="mt-3 flex flex-col gap-2">
          {failing.map((s) => (
            <li key={s.service} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-ink-900">{s.label}</span>
              <Pill tone="bad">{MODE_LABEL[s.mode]}</Pill>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Admin: the decision's provider calls over the API's window (last 30 days), simulated prices. */
export function ProviderUsageCard({ usage }: { usage: ProviderUsageView }) {
  const sum = (pick: (s: ProviderUsageView["services"][number]) => number) =>
    usage.services.reduce((total, s) => total + pick(s), 0);
  return (
    <Card title="Provider usage · last 30 days" aside={<SimulatedLabel what="prices" />}>
      <KeyValues
        items={[
          { label: "Attempts", value: formatNumber(sum((s) => s.attempts)) },
          { label: "Failed", value: formatNumber(sum((s) => s.failed)) },
          { label: "Skipped (paused)", value: formatNumber(sum((s) => s.shortCircuited)) },
          { label: "Reused report", value: formatNumber(sum((s) => s.cacheHits)) },
          { label: "Cost", value: formatPeso(usage.totalCost) },
        ]}
      />
    </Card>
  );
}

const RECENT_COLUMNS: Column<CaseSummary>[] = [
  {
    key: "ref",
    header: "Reference",
    render: (c) => (
      <Link {...ROW_LINK} href={`/cases/${c.id}`} className="font-mono">
        {c.reference}
      </Link>
    ),
  },
  { key: "applicant", header: "Applicant", render: (c) => c.applicantName },
  { key: "amount", header: "Amount", numeric: true, render: (c) => formatPeso(c.requestedAmount) },
  { key: "stage", header: "Stage", render: (c) => <StagePill status={c.status} /> },
  { key: "decision", header: "Decision", render: (c) => <OutcomePill outcome={c.outcome} /> },
];

/** The cases most recently changed among those the role may read (the API orders them). */
export function recentCases(items: CaseSummary[], size = DASHBOARD_LIST_SIZE): CaseSummary[] {
  return [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, size);
}

export function RecentCasesCard({ items, aside }: { items: CaseSummary[]; aside?: ReactNode }) {
  return (
    <Card title="Recent cases" aside={aside} flush>
      <Table
        caption="Recent cases"
        columns={RECENT_COLUMNS}
        rows={recentCases(items)}
        rowKey={(c) => c.id}
        clickableRows
        framed={false}
        empty={<EmptyState title="No cases yet" hint="Cases you can read appear here." />}
      />
    </Card>
  );
}
