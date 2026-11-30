"use client";

import { type AmlEscalationView, SCREENING_STAGE_LABEL } from "@loan/core";
import { type Column, formatDateTime, ROW_LINK, SegmentedFilter, Table } from "@loan/ui";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/app-shell";
import { EscalationStatusPill } from "@/components/compliance/escalation-pills";
import { LoadState } from "@/components/load-state";
import { matchesText, NoMatches, TableToolbar, useListUrl } from "@/components/table-toolbar";
import { useApi } from "@/lib/use-api";

const COLUMNS: Column<AmlEscalationView>[] = [
  {
    key: "name",
    header: "Name",
    render: (e) => (
      <Link
        {...ROW_LINK}
        href={`/compliance/escalations/${e.id}`}
        className="font-bold text-ink-900 underline-offset-2 hover:underline"
      >
        {e.applicantName}
      </Link>
    ),
  },
  {
    key: "case",
    header: "Case",
    render: (e) => (
      <Link
        href={`/cases/${e.caseId}`}
        className="font-mono text-xs underline-offset-2 hover:underline"
      >
        {e.caseReference}
      </Link>
    ),
  },
  {
    key: "stage",
    header: "Screening",
    render: (e) => <span>{SCREENING_STAGE_LABEL[e.stage]}</span>,
  },
  {
    key: "match",
    header: "Match",
    render: (e) => <span>{e.matchedList ?? "Sanctions or watchlist match"}</span>,
  },
  { key: "status", header: "Status", render: (e) => <EscalationStatusPill e={e} /> },
  {
    key: "opened",
    header: "Opened",
    render: (e) => <span className="text-xs">{formatDateTime(e.openedAt)}</span>,
  },
];

/** Open means not closed yet (open or acknowledged), as the API's `view=open` filters. */
const isOpen = (e: AmlEscalationView) => e.status !== "CLOSED";

/**
 * AML escalations (PRD CMP-005, F6): screening matches escalated from cases, at application
 * or before disbursement. Compliance opens one to acknowledge it and close it with notes.
 * One list (`view=all`) gives both filters their counts; the choice and the search live in the
 * URL (`?view=all`, none meaning open; `?q=` by name, case reference or list, on the page), so
 * a reload and Back from an escalation restore them.
 */
export default function EscalationsPage() {
  // useSearchParams needs a Suspense boundary in a statically rendered page.
  return (
    <Suspense fallback={null}>
      <Escalations />
    </Suspense>
  );
}

function Escalations() {
  const url = useListUrl();
  const view = url.get("view") === "all" ? "all" : "open";
  const q = url.get("q").trim();
  const setView = (next: "open" | "all") => url.set({ view: next === "all" ? "all" : null });
  const setSearch = (next: string) => url.set({ q: next });
  const list = useApi<AmlEscalationView[]>("/compliance/escalations?view=all");
  const all = list.data ?? [];
  const inView = view === "open" ? all.filter(isOpen) : all;
  const rows = inView.filter((e) =>
    matchesText(q, e.applicantName, e.caseReference, e.matchedList),
  );
  const counted = list.data !== null;
  return (
    <>
      <PageHeader
        title="AML escalations"
        description="Screening matches escalated from cases, at application or before disbursement. Screening is simulated in this release: no real watchlist is queried."
      />
      <TableToolbar
        // Nothing to search before the list loads or while it is empty.
        search={
          all.length > 0
            ? { value: q, onChange: setSearch, placeholder: "Filter by name, case or list" }
            : undefined
        }
        matched={counted ? { shown: rows.length, total: inView.length } : undefined}
      >
        <SegmentedFilter
          label="Which escalations"
          value={view}
          options={[
            {
              value: "open" as const,
              label: "Open",
              count: counted ? all.filter(isOpen).length : undefined,
            },
            { value: "all" as const, label: "All", count: counted ? all.length : undefined },
          ]}
          onChange={setView}
        />
      </TableToolbar>
      <LoadState loading={list.loading && !list.data} error={list.error} onRetry={list.reload} />
      {list.data && (
        <Table
          caption="AML escalations"
          columns={COLUMNS}
          rows={rows}
          rowKey={(e) => e.id}
          empty={
            q && inView.length > 0 ? (
              <NoMatches
                query={q}
                what="escalations"
                hint="Search by the applicant's name, the case reference or the list matched."
                onClear={() => setSearch("")}
                // Open narrows the escalations; All shows every one.
                inView={view !== "all"}
              />
            ) : view === "open" ? (
              "No open escalations."
            ) : (
              "No escalations yet."
            )
          }
          clickableRows
        />
      )}
    </>
  );
}
