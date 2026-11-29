"use client";

import {
  type CaseSummary,
  type SlaView,
  STATUS_LABEL,
  type StaffNotificationList,
} from "@loan/core";
import {
  Card,
  EmptyState,
  formatAmountsInText,
  formatDateTime,
  formatNumber,
  Pill,
  StagePill,
} from "@loan/ui";
import Link from "next/link";
import type { ReactNode } from "react";
import { SlaPill } from "@/components/sla";
import { DASHBOARD_LIST_SIZE, needsAttention } from "./sources";

/**
 * Needs attention (UX-10): the top five clocks of the caller's queue, past SLA first, then at
 * risk, each by the time left. Each row names the case, what it waits for (its stage), who acts
 * next (`SlaView.owner`) and its SLA state in words.
 */
export function NeedsAttention({
  clocks,
  cases,
  aside,
}: {
  clocks: SlaView[];
  /** The cases the clocks belong to, for their references (queue and recent lists). */
  cases: CaseSummary[];
  aside?: ReactNode;
}) {
  const top = needsAttention(clocks);
  const byId = new Map(cases.map((c) => [c.id, c]));
  return (
    <Card region title="Needs attention" aside={aside} flush>
      {top.length === 0 ? (
        <div className="px-6 py-5">
          <EmptyState
            title="Nothing needs attention"
            hint="No case in your queue is at risk or past its SLA."
          />
        </div>
      ) : (
        <ol aria-label="Cases by SLA, most overdue first" className="divide-y divide-line-soft">
          {top.map((s) => {
            const c = byId.get(s.caseId);
            return (
              <li key={s.caseId} className="flex flex-col gap-1.5 px-6 py-3.5 text-sm">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/cases/${s.caseId}`} className="font-mono font-semibold">
                    {/* Without its summary (not in the lists read), the link is named by stage. */}
                    {c?.reference ?? `Case waiting at ${STATUS_LABEL[s.status]}`}
                  </Link>
                  <SlaPill sla={s} />
                </span>
                {c && <span className="text-ink-900">{c.applicantName}</span>}
                <span className="flex flex-wrap items-center gap-1.5 text-xs text-mist-500">
                  Waiting at <StagePill status={s.status} /> · Next: {s.owner}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}

/** The latest staff alerts (GET /notifications), newest first; unread ones marked. */
export function LatestAlerts({ list, aside }: { list: StaffNotificationList; aside?: ReactNode }) {
  const items = [...list.items]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, DASHBOARD_LIST_SIZE);
  return (
    <Card
      title="Latest alerts"
      aside={
        <span className="flex flex-wrap items-center gap-2">
          <span>{formatNumber(list.unread)} unread</span>
          {aside}
        </span>
      }
      flush
    >
      {items.length === 0 ? (
        <div className="px-6 py-5">
          <EmptyState title="No alerts yet" />
        </div>
      ) : (
        <ul aria-label="Latest alerts" className="divide-y divide-line-soft">
          {items.map((n) => (
            <li key={n.id} className="flex flex-col gap-1 px-6 py-3 text-sm">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-ink-900">{formatAmountsInText(n.title)}</span>
                {!n.readAt && <Pill tone="info">Unread</Pill>}
              </span>
              <span className="flex flex-wrap items-center gap-2 text-xs text-mist-500">
                {n.caseId && n.caseReference && (
                  <Link href={`/cases/${n.caseId}`} className="font-mono">
                    {n.caseReference}
                  </Link>
                )}
                <span>{formatDateTime(n.createdAt)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
