"use client";

import type { CaseList, SlaView } from "@loan/core";
import { Button, buttonClass, EmptyState, Icon } from "@loan/ui";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/app-shell";
import {
  type CaseScope,
  CaseScopeFilter,
  inScope,
  matchesSearch,
  parseScope,
} from "@/components/case-scope";
import { CaseTable } from "@/components/case-table";
import { LoadState } from "@/components/load-state";
import { SlaUnavailable } from "@/components/sla";
import { TableToolbar } from "@/components/table-toolbar";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";

const EMPTY: Record<CaseScope, string> = {
  open: "No applications in progress.",
  closed: "No closed applications yet.",
  all: "No applications yet.",
};

/**
 * The All applications screen: In progress / Closed / All with counts over the same table,
 * and the officer's "New application" action. Closed means declined, disbursed, withdrawn or
 * expired (core's CLOSED_CASE_STATUSES). The choice lives in the URL (`?scope=closed|all`;
 * none means in progress), so Back from a case restores it. The top bar's search arrives as
 * `?q=` (UX-4): the list is narrowed on the page by reference or applicant name, the scope
 * counts follow it, and the scope and the search keep each other in the URL.
 */
export default function AllCasesPage() {
  // useSearchParams needs a Suspense boundary in a statically rendered page.
  return (
    <Suspense fallback={null}>
      <AllCases />
    </Suspense>
  );
}

function AllCases() {
  const me = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const cases = useApi<CaseList>("/cases?view=all");
  // Stage clocks (PRD WF-003); the list still works if they cannot be read.
  const clocks = useApi<SlaView[]>("/sla/cases?view=all");
  const sla = clocks.data ? new Map(clocks.data.map((s) => [s.caseId, s])) : undefined;
  const scope = parseScope(params.get("scope"));
  const q = (params.get("q") ?? "").trim();
  /** The list's URL with one filter changed and the other kept. */
  const go = (change: { scope?: CaseScope; q?: string }) => {
    const next = new URLSearchParams();
    const s = change.scope ?? scope;
    const text = change.q ?? q;
    if (s !== "open") next.set("scope", s);
    if (text) next.set("q", text);
    const query = next.toString();
    router.replace(query ? `/cases?${query}` : "/cases", { scroll: false });
  };
  const matched = cases.data?.items.filter((c) => matchesSearch(c, q)) ?? [];
  return (
    <>
      <PageHeader
        title="All applications"
        description="Every application your role can see, newest first. All channels use the same decision pipeline."
        actions={
          me.role === "LOAN_OFFICER" ? (
            <Link href="/cases/new" className={buttonClass("primary")}>
              <Icon name="plus" className="size-4" />
              New application
            </Link>
          ) : undefined
        }
      />
      <LoadState
        loading={cases.loading && !cases.data}
        error={cases.error}
        onRetry={cases.reload}
      />
      {cases.data && (
        <>
          {clocks.error && <SlaUnavailable what="list" />}
          {q && matched.length === 0 ? (
            <EmptyState
              title={`No cases match '${q}'`}
              hint={
                <>
                  Search by a case reference or part of the applicant&rsquo;s name.{" "}
                  <Button size="sm" variant="ghost" onClick={() => go({ q: "" })}>
                    Clear search
                  </Button>
                </>
              }
            />
          ) : (
            <>
              {q && (
                <div className="mb-3 flex flex-wrap items-center gap-3">
                  <p className="text-sm text-mist-600">
                    Showing cases matching{" "}
                    <strong className="text-ink-900">&lsquo;{q}&rsquo;</strong>
                  </p>
                  <Button size="sm" onClick={() => go({ q: "" })}>
                    Clear search
                  </Button>
                </div>
              )}
              {/* The list's toolbar (UX-8); the search is the top bar's (UX-4). */}
              <TableToolbar>
                <CaseScopeFilter
                  items={matched}
                  value={scope}
                  onChange={(next) => go({ scope: next })}
                />
              </TableToolbar>
              <CaseTable
                cases={matched.filter((c) => inScope(c.status, scope))}
                empty={q ? `No cases match '${q}' in this view.` : EMPTY[scope]}
                sla={sla}
              />
            </>
          )}
        </>
      )}
    </>
  );
}
