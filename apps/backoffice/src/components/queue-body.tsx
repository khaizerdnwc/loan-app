"use client";

import {
  CASE_STATUSES,
  type CaseStatus,
  type CaseSummary,
  type Role,
  type SlaView,
  STATUS_LABEL,
} from "@loan/core";
import { SegmentedFilter, StatCard } from "@loan/ui";
import type { ReactNode } from "react";
import { matchesSearch } from "@/components/case-scope";
import { CaseTable } from "@/components/case-table";
import { NoMatches, TableToolbar } from "@/components/table-toolbar";

/** The stages present in a queue, in the order the lifecycle reaches them. */
export function stagesIn(items: CaseSummary[]): CaseStatus[] {
  return CASE_STATUSES.filter((s) => items.some((c) => c.status === s));
}

export type StageFilter = CaseStatus | "ALL";

/**
 * Counts and a stage filter from the queue the page already loaded, with the stage clocks
 * (PRD WF-003) when the page has them, then the table filtered to that stage.
 *
 * - One card per stage only when the queue holds more than one (otherwise it repeats the
 *   total), and the filter likewise.
 * - "Escalated" only on the approver's queue: an approval refused above someone's authority
 *   stays in APPROVAL and moves to the queue of an approver whose authority covers it (R-6).
 *   Returning the case clears the flag. An approved or declined case keeps it as history
 *   (the row's Escalated pill shows it); the card is only meaningful to approvers.
 * - The stage options come from the whole queue (`stageItems`, before the page's own owner
 *   filter), so the filter and its options stay the same for Team, Mine and Unassigned; its
 *   counts follow the owner filter, and a stage with none under it reads 0 (R8b: the filter
 *   was built from the owner-filtered rows and vanished when Unassigned held one stage).
 * - A chosen stage that is no longer in the whole queue falls back to All, so the table never
 *   hides everything behind a filter that is gone. A chosen stage the owner filter leaves
 *   empty stays chosen, and the table says nothing in this view is at that stage.
 * - The table toolbar (UX-8) holds the search (reference or applicant name, on the page), the
 *   page's own filters (the officer's owner filter) and the stage filter. The figures and the
 *   filter counts are of the queue; the search narrows the table only, and a search that
 *   matches nothing says so (adding "in this view" while a filter narrows the queue), with
 *   Clear search. The page passes no search while the queue is empty.
 */
export function QueueBody({
  staffRole,
  items,
  stage,
  onStage,
  empty,
  onPick,
  pickingId = null,
  sla,
  search,
  filters,
  narrowed = false,
  stageItems = items,
}: {
  staffRole: Role;
  /** The rows to show and count: the queue after the page's own filters (the owner). */
  items: CaseSummary[];
  /** The whole queue, before the page's own filters: the stage options come from it. */
  stageItems?: CaseSummary[];
  stage: StageFilter;
  onStage: (s: StageFilter) => void;
  empty: string;
  /** The loan officer's queue: Pick on unassigned referrals (WF-002). */
  onPick?: (c: CaseSummary) => void;
  /** The case whose Pick is in flight. */
  pickingId?: string | null;
  /** Stage clocks by case id (business time); figures and a column appear when given. */
  sla?: ReadonlyMap<string, SlaView>;
  /** The search in force (`?q=`) and how to change it; the search box shows when given. */
  search?: { value: string; onChange: (q: string) => void };
  /** The page's own filters, shown in the toolbar before the stage filter. */
  filters?: ReactNode;
  /** One of the page's own filters (the owner) is narrowing the queue. */
  narrowed?: boolean;
}) {
  const stages = stagesIn(stageItems);
  const filtering = stages.length > 1;
  const current: StageFilter =
    filtering && stage !== "ALL" && stages.includes(stage) ? stage : "ALL";
  const staged = current === "ALL" ? items : items.filter((c) => c.status === current);
  const q = search?.value ?? "";
  const shown = staged.filter((c) => matchesSearch(c, q));
  const count = (s: CaseStatus) => items.filter((c) => c.status === s).length;
  return (
    <>
      {/* The prototype's .grid.g4: four figures a row, two under 1100px, one under 520px. */}
      <ul
        aria-label="Queue figures"
        data-layout="figures-grid"
        className="mb-4 grid grid-cols-1 gap-3 min-[521px]:grid-cols-2 min-[1101px]:grid-cols-4"
      >
        <li>
          <StatCard label="In my queue" value={items.length} />
        </li>
        {filtering &&
          stages.slice(0, 3).map((s) => (
            <li key={s}>
              <StatCard label={STATUS_LABEL[s]} value={count(s)} />
            </li>
          ))}
        {sla && (
          <li>
            <StatCard
              label="Past SLA"
              value={items.filter((c) => sla.get(c.id)?.state === "BREACHED").length}
              note={`${items.filter((c) => sla.get(c.id)?.state === "AT_RISK").length} at risk (2 business hours or less)`}
            />
          </li>
        )}
        {staffRole === "APPROVER" && (
          <li>
            <StatCard
              label="Escalated"
              value={items.filter((c) => c.escalated).length}
              note="from a lower approval limit"
            />
          </li>
        )}
      </ul>
      {(search || filters || filtering) && (
        <TableToolbar
          search={search && { ...search, placeholder: "Filter this queue by reference or name" }}
          matched={{ shown: shown.length, total: staged.length }}
        >
          {filters}
          {filtering && (
            <SegmentedFilter
              label="Filter by stage"
              value={current}
              onChange={onStage}
              options={[
                { value: "ALL" as const, label: "All", count: items.length },
                ...stages.map((s) => ({ value: s, label: STATUS_LABEL[s], count: count(s) })),
              ]}
            />
          )}
        </TableToolbar>
      )}
      <CaseTable
        cases={shown}
        empty={
          staged.length === 0 && items.length > 0 ? (
            "No cases in this view are at this stage. Choose All to see the rest."
          ) : q && staged.length > 0 ? (
            <NoMatches
              query={q}
              what="cases"
              hint="Search by a case reference or part of the applicant's name."
              onClear={() => search?.onChange("")}
              inView={current !== "ALL" || narrowed}
            />
          ) : (
            empty
          )
        }
        onPick={onPick}
        busyId={pickingId}
        sla={sla}
      />
    </>
  );
}
