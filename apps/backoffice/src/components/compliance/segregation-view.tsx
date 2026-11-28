"use client";

import {
  SEGREGATION_PAIR_LABEL,
  type SegregationPairView,
  type SegregationReport,
  type SegregationTypeCount,
} from "@loan/core";
import { Callout, Card, type Column, formatDateTime, formatNumber, Pill, Table } from "@loan/ui";

const PAIR_COLUMNS: Column<SegregationPairView>[] = [
  { key: "at", header: "Checked", render: (p) => formatDateTime(p.at) },
  { key: "type", header: "Pair", render: (p) => SEGREGATION_PAIR_LABEL[p.type] },
  {
    key: "maker",
    header: "Maker",
    render: (p) => p.makerName ?? <span className="text-bad-700">No maker step found</span>,
  },
  { key: "checker", header: "Checker", render: (p) => p.checkerName },
  { key: "action", header: "What the checker did", render: (p) => p.action },
  { key: "target", header: "On", render: (p) => <span className="font-mono">{p.target}</span> },
];

const TYPE_COLUMNS: Column<SegregationTypeCount>[] = [
  {
    key: "label",
    header: "Pair",
    render: (t) => (
      <div>
        <p className="text-ink-900">{t.label}</p>
        <p className="text-xs text-mist-500">{t.source}</p>
      </div>
    ),
  },
  { key: "checked", header: "Checked", numeric: true, render: (t) => formatNumber(t.checked) },
  {
    key: "self",
    header: "Self-approved",
    numeric: true,
    render: (t) =>
      t.selfApproved > 0 ? (
        <Pill tone="bad">{formatNumber(t.selfApproved)}</Pill>
      ) : (
        formatNumber(t.selfApproved)
      ),
  },
  {
    key: "missing",
    header: "No maker found",
    numeric: true,
    render: (t) =>
      t.makerMissing > 0 ? (
        <Pill tone="warn">{formatNumber(t.makerMissing)}</Pill>
      ) : (
        formatNumber(t.makerMissing)
      ),
  },
];

/**
 * Segregation of duties (PRD CMP-011; the prototype's Compliance screen): whether any
 * maker-checker pair completed in the period was made and checked by the same person, then
 * every pair. Says plainly what it can and cannot show: refused attempts are not recorded.
 */
export function SegregationView({ report }: { report: SegregationReport }) {
  const selfTotal = report.types.reduce((n, t) => n + t.selfApproved, 0);
  const total = report.types.reduce((n, t) => n + t.checked, 0);
  return (
    <div className="flex flex-col gap-4">
      {total === 0 ? (
        <Callout tone="neutral">
          No maker-checker pair was completed in the period, so there is nothing to check.
        </Callout>
      ) : selfTotal === 0 ? (
        <Callout tone="ok" lead="0 self-approvals got through.">
          Every one of the {formatNumber(total)} maker-checker {total === 1 ? "pair" : "pairs"}{" "}
          completed in the period was made and checked by different people.
        </Callout>
      ) : (
        <Callout
          tone="bad"
          lead={`${formatNumber(selfTotal)} self-${selfTotal === 1 ? "approval" : "approvals"} got through.`}
        >
          The same person made and checked {selfTotal === 1 ? "this item" : "these items"}.
          Maker-checker refuses this when the step is taken, so each one needs looking into.
        </Callout>
      )}
      <p className="text-sm text-mist-600">
        Self-approval attempts are refused when they are made and are not recorded, so they do not
        appear here. This screen checks the pairs that were completed, from the record each step
        left.
      </p>

      {report.selfApprovals.length > 0 && (
        <Card title="Self-approvals" region flush>
          <Table<SegregationPairView>
            caption="Self-approvals in the period"
            columns={PAIR_COLUMNS}
            rows={report.selfApprovals}
            rowKey={(p) => `${p.type}-${p.at}-${p.target}`}
            empty="None."
            framed={false}
          />
          {report.selfApprovalsTruncated && (
            <p className="px-5 py-3 text-xs text-mist-500">
              Showing the latest {formatNumber(report.cap)} of {formatNumber(selfTotal)}{" "}
              self-approvals; the counts below cover them all.
            </p>
          )}
        </Card>
      )}

      <Card title="By kind of pair" region flush>
        <Table<SegregationTypeCount>
          caption="Maker-checker pairs by kind"
          columns={TYPE_COLUMNS}
          rows={report.types}
          rowKey={(t) => t.type}
          empty="No pairs."
          framed={false}
        />
      </Card>

      <Card title="Pairs completed in the period" region flush>
        <Table<SegregationPairView>
          caption="Maker-checker pairs completed in the period"
          columns={PAIR_COLUMNS}
          rows={report.pairs}
          rowKey={(p) => `${p.type}-${p.at}-${p.target}`}
          empty="No maker-checker pair was completed in the period."
          framed={false}
        />
        <p className="px-5 py-3 text-xs text-mist-500">
          Newest first.{" "}
          {report.truncated
            ? `Showing the latest ${formatNumber(report.cap)} of ${formatNumber(total)}; the counts above cover them all, and every self-approval is listed above whatever its age (up to ${formatNumber(report.cap)}).`
            : `At most ${formatNumber(report.cap)} are listed; the counts above cover every pair.`}
        </p>
      </Card>
    </div>
  );
}
