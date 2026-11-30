---
name: add-page
description: Add a backoffice screen on the ADR 0024 layout from the shared parts — a Next.js route under apps/backoffice/src/app, data from the API through the same-origin proxy, tokens only, clear outcome and state presentation, a confirmation dialog for every consequential action, loading/empty/error states, and a Playwright step when it is part of a journey. Use for any new or changed staff screen.
argument-hint: "<route — which role uses it — what it shows or does>"
disable-model-invocation: true
---

# Add a page

**STOP.** Name the role(s) who use the screen, what they decide on it, and which actions are
consequential, before writing JSX. The screen follows the ADR 0024 layout, built from the
shared parts in `packages/ui` (see the `ui-ux-conventions` skill); its look comes only from
the tokens.

## Rules

1. **Route**: `apps/backoffice/src/app/(staff)/<route>/page.tsx`, inside the shell (sidebar +
   top bar). Navigation entries are per role.
2. **Data**: from the API only, through the same-origin proxy (`/api/...` → the API, the
   session cookie forwarded). The backoffice never imports `@loan/base` or `@loan/contracts`;
   request/response types come from `@loan/core`.
3. **The server decides**: hide or disable what the role cannot do, but every action still
   calls the API, which refuses on its own. Show its RFC 9457 `detail` inline, in words.
4. **Look**: shared components and token classes only (`house/no-raw-colour`); amounts through
   `formatPeso()` (`house/money-through-formatter`) in the body font; a table column of
   amounts declares `numeric: true` (right-aligned, `tabular-nums`).
5. **Outcomes and states**: the shared outcome pill (*Auto-approve*, *Refer*, *Auto-decline*)
   and stage pill; reason codes in words; the referral trigger on referred cases; pending
   states name who acts next; *Simulated* on anything from a simulated service.
6. **Consequential actions** (submit, recommend, approve, decline, submit booking, check
   booking, retry, change a failure mode) open a confirmation dialog stating amount, tenor and
   effect; the button shows progress and cannot double-submit.
7. **States**: loading, empty and error for every fetch; accessible labels, focus, Escape.

## Template

A list screen, as the existing pages are built (client component, data through `useApi` and
the proxy, `LoadState` for loading and error, shared parts only):

```tsx
"use client";

import type { CaseList, CaseSummary } from "@loan/core";
import { Card, type Column, EmptyState, formatNumber, formatPeso, ROW_LINK, StagePill, StatCard, Table } from "@loan/ui";
import Link from "next/link";
import { PageHeader } from "@/components/app-shell";
import { LoadState } from "@/components/load-state";
import { useApi } from "@/lib/use-api";

const COLUMNS: Column<CaseSummary>[] = [
  { key: "ref", header: "Reference",
    render: (c) => <Link {...ROW_LINK} href={`/cases/${c.id}`} className="font-mono">{c.reference}</Link> },
  { key: "applicant", header: "Applicant", render: (c) => c.applicantName },
  { key: "amount", header: "Amount", numeric: true, render: (c) => formatPeso(c.requestedAmount) },
  { key: "stage", header: "Stage", render: (c) => <StagePill status={c.status} /> },
];

export default function ExamplePage() {
  const cases = useApi<CaseList>("/cases?view=queue");   // the API refuses on its own
  return (
    <>
      <PageHeader title="Example" description="What this screen is for, in one sentence." />
      {!cases.data ? (
        <LoadState loading={cases.loading} error={cases.error} code={cases.errorCode} onRetry={cases.reload} />
      ) : (
        <div className="flex flex-col gap-6">
          <StatCard icon="inbox" label="In the queue" value={formatNumber(cases.data.items.length)} />
          <Card title="Cases" flush>
            <Table caption="Cases" columns={COLUMNS} rows={cases.data.items} rowKey={(c) => c.id}
              clickableRows framed={false}
              empty={<EmptyState title="Nothing here yet." hint="What appears here, and when." />} />
          </Card>
        </div>
      )}
    </>
  );
}
```

Consequential actions live in a client component beside the data, each behind a
`ConfirmDialog` whose `error` shows the API's problem `detail`; filters are a
`SegmentedFilter` kept in the URL (wrap a `useSearchParams` body in `<Suspense>`).

## Checklist

- [ ] Route in the shell; nav entry only for the roles that use it.
- [ ] Data through the proxy; no domain package imports.
- [ ] Tokens and shared components only; `formatPeso()` for amounts.
- [ ] Outcome, stage, reason codes and *Simulated* labels shown clearly.
- [ ] A confirmation dialog for every consequential action; no double submit.
- [ ] Loading, empty and error states; problems shown readably.
- [ ] Part of F1 or F2? Extend the Playwright journey in `apps/backoffice/e2e/`.
- [ ] `pnpm lint && pnpm typecheck` green, then `/review` — ui-ux owns this.
