# WhiteBank Lending: design notes

> The submitted versions are the PDFs beside this file: `technical-documentation.pdf`
> (these notes and the AI evidence, within the mechanics' page and word limits) and
> `presentation-deck.pdf` (the Demo Day deck). Both are rendered from the one source
> `src/technical-documentation.html` with `node docs/deliverables/src/render.mjs`.
> This file is the long form.

Personal loans from application to disbursement, staff-facing. AI'm Ready Product Engineer
Challenge. Draft for the author to review, 29 Nov 2026, written from branch `build/mvp` at
`dc7593a`. Short references in brackets point to the file or commit behind each claim.

## 1. Problem and scope

**Problem.** WhiteBank wants evidence that an automated origination and decisioning flow can
be trusted with real lending decisions before it commits to the full build. The PRD
(Draft v0.1, 25 Nov 2026) has 139 requirement IDs and eight flows (F1–F8). The challenge
asks for a working slice with simulated services and synthetic data.

**Users.** The users are bank staff only; there is no borrower app. The roles are:

- loan officer: capture, referral review, recommendations;
- approver: decides within their level of the approval matrix;
- loan operations: e-signature, booking maker;
- loan operations supervisor: booking checker;
- compliance: read and reproduce everything, AML escalations, audit log;
- administrator: simulated failure modes, automation mode, feature flags, holiday calendar.

Seeded accounts are in [docs/TEST-ACCOUNTS.md]. All of them use the published test password
`Password123!`, which is acceptable only because all data is synthetic.

**What was built first.** The challenge's required capabilities came first:

- roles enforced on the backend, maker-checker and authority limits;
- capture with validation, then knockouts, a scorecard and bands, with reason codes;
- a reproducible decision record;
- referral review with overrides;
- booking with exact money and a reconciled schedule;
- duplicate protection, an activity history, and failure and retry;
- simulated providers with failure modes.

All of these are built and tested [docs/PRD-COVERAGE.md, "Scope this repo was built to"]. The
work then continued through a ranked PRD backlog [PRD-COVERAGE §2].

**Coverage against the PRD.**

| Measure | Count | Source |
|---|---|---|
| PRD requirement IDs | 139 | PRD-COVERAGE summary line |
| Built | 47 | same |
| Partly built | 39 | same |
| Not built | 53 | same |
| Flows partly built | 5 of 8 (F1, F2, F3, F4, F6) | same |
| Flows not built | 3 (F5 home loan via committee, F7 collections, F8 configuration change) | same |

"Partly built" for F1 and F2 means the staff side is complete, but the borrower's own steps
are simulated: applying in an app, accepting the offer, signing. The mechanics put a borrower
app out of reach [PRD-COVERAGE F1, F2 rows].

**Deferred, with the backlog number.**

- Disclosure templates and a PDF (#18; the statement and its acknowledgement are built,
  CMP-002). The credit memo (#17) is built.
- Rule sets as published data with an editor (#20) and product configuration (#21).
- Credit committee (#22), tenant ID (#24), field encryption and MFA (#25).
- Secured lending (#29) and collections (#31).

Out of reach under the mechanics: borrower journeys, SSO with user and role administration
(owned by WhiteBank's identity and access module), real providers, models trained on real
outcomes, and production operations targets (#35–#38).

## 2. Architecture

A pnpm monorepo. Dependencies point one way, `core ← contracts ← base ← apps/api` and
`core ← ui ← apps/backoffice`. dependency-cruiser enforces the direction (`pnpm deps:check`)
[docs/ARCHITECTURE.md].

| Package | Holds |
|---|---|
| `packages/core` | `Money` (decimal.js), domain enums and labels, the HTTP contract types, the RFC 9457 error shape |
| `packages/contracts` | Port interfaces, one per external service: credit bureau, KYC/AML, fraud, core banking, disbursement, e-signature, document intake and extraction (OCR), customer lookup, notifications, an external decision engine, simulation control |
| `packages/base` | The lending domain as one NestJS module (`lending.module.ts`): auth, cases, decisioning engine, providers gateway, automation, compliance, audit, operations, reports, SLA, notifications, intake, privacy, migrations and seed |
| `apps/api` | Bootstrap, environment, composition root, and the simulated adapters |
| `apps/backoffice` | Next.js staff console. Its `/api` route is the only path to the API, behind an allow-list of roots |
| `packages/ui` | Presentational components and formatters (`formatPeso`) |

**Ports and simulated adapters.** Domain code injects a token and types against the port.
Exactly one file binds a token to a simulator:
`apps/api/src/adapters/simulated/simulated-providers.module.ts`. Every simulator supports
the modes OK, OUTAGE, TIMEOUT and MALFORMED, and core banking also supports LOST_REPLY. An
administrator switches the mode on the Simulated services screen, and a non-OK mode resets
after 15 minutes. The simulators keep their own state in a separate `sim` schema and run
outside the lending transaction. The provider mode stored on decision records, loan accounts
and disbursements comes from the port's result [ARCHITECTURE "Ports and simulators"; AGENTS.md
non-negotiable 6]. A real bureau or core system would replace one binding.

**One lifecycle table.** Case status changes only through `moveTo(case, event, to)` in
`packages/base/src/cases/lifecycle.ts`, which checks both ends of the edge. A house lint rule
(`house/no-case-status-assignment-outside-lifecycle`) rejects any other assignment, and L-1
tests the table [ACCEPTANCE L-1]. The edges:

```
DRAFT ─submit─▶ OFFER | REVIEW | DECLINED
REVIEW ─re-decide (loan officer, once a provider answers again)─▶ OFFER | REVIEW | DECLINED
REVIEW ─request information─▶ INFO_REQUESTED ─last document received─▶ REVIEW
REVIEW ─recommend─▶ APPROVAL ─approve─▶ OFFER · ─decline─▶ DECLINED · ─return─▶ REVIEW
OFFER ─sign─▶ BOOKING ─submit booking─▶ PENDING_CHECKER
PENDING_CHECKER | BOOKING_FAILED ─approve booking─▶ DISBURSED | BOOKING_FAILED
DRAFT | REVIEW | INFO_REQUESTED | APPROVAL | OFFER ─withdraw─▶ WITHDRAWN
DRAFT | OFFER ─expire (sweep; draft period DRAFT_EXPIRY_DAYS, default 30)─▶ EXPIRED
```

Every state change runs in one transaction that also writes its activity event: who, what,
when, and the before and after values [AGENTS.md non-negotiable 5]. The UI never decides
what is allowed. It shows the API's `allowedActions`, and a disabled action carries the API's
reason [ARCHITECTURE "Security boundaries"].

## 3. Key engineering decisions

**Exact money (ADR 0019).**

- Every amount is a `Money` value over decimal.js. Columns are `numeric(14,2)`, and the API
  sends and accepts decimal strings, never JSON numbers.
- Interest uses the add-on method, rounded half-up to the centavo once, on the total.
- Regular instalments are truncated to the centavo, and the last instalment absorbs the
  remainder. Principal and interest portions follow the same rule.
- Booking is refused unless Σ instalments = principal + interest, Σ principal = principal
  and Σ interest = interest, exactly. B-4 checks this over a 315-case grid, and B-9 shows a
  schedule one centavo off is refused [ACCEPTANCE B-4, B-9].
- Integer centavos were rejected because every rate multiplication would need manual
  scaling.
- Risk: a real core system that rounds differently. Lending would then verify core's
  schedule rather than compute it.

**Reproducible decisions (ADR 0022).**

- The engine is a pure function, `decide(inputs, ruleSetVersion)`, with no clock, database
  or I/O.
- Inputs are gathered through the ports into one snapshot first. The record then stores the
  snapshot, its SHA-256 hash, the rule set and scorecard versions, each rule's result, the
  score, grade, outcome, reason codes and provider mode.
- The record is insert-only: the repository has no update method, and a database trigger
  refuses UPDATE and DELETE.
- `POST /decisions/:id/reproduce` replays the stored inputs against the stored versions and
  reports `match` or the fields that differ [ACCEPTANCE F1-2].
- The case page's bureau facts are read from that stored snapshot, never re-pulled
  [ACCEPTANCE BU-1, BU-2].
- Rule sets are versioned code: RS-PL-1 still replays beside RS-PL-2 to RS-PL-5
  [docs/ASSUMPTIONS.md].
- A draft that changed while the providers were answering is refused at submit (409), so a
  decision is never applied to terms it did not score [ADR 0022 R2a; ACCEPTANCE A-5].
- Trade-off: versions live in code until #20 makes them published, immutable data.

**Idempotent booking (ADR 0020).**

- The maker's submit creates one booking request with a server-generated idempotency key,
  unique per application.
- The checker's approval runs in one transaction. It locks the case row, re-checks the
  state, checks that the checker is a supervisor and not the maker, and calls core banking
  with the key. It then writes the account, schedule, disbursement and events together.
- Unique constraints on the loan account and the disbursement make a duplicate impossible
  even if the code is wrong.
- Core is idempotent on the key. A timeout leaves the case in Booking failed, and a retry
  with the same key books once. If core created the account but the reply was lost, the
  retry receives that same account.
- Tests: B-1 to B-3 (repeat and concurrent approvals), B-5 (timeout then retry), B-6 (lost
  reply) [ACCEPTANCE].
- Remaining risk: a crash between core's commit and lending's commit. The booking exceptions
  screen and an on-demand reconciliation against core's account feed cover it; there is no
  scheduled job [PRD-COVERAGE #7; REC-1..REC-7].

**Maker-checker and authority.**

- Every controller handler declares `@Roles(...)` or `@Public()`, and the global session
  guard fails closed without one [ARCHITECTURE "Security boundaries"].
- Role and identity are re-read from the staff table on every request, not trusted from the
  token, so a role change applies at once [R-9].
- Maker-checker applies in these places:
  - the approver must not be the recommender [ASSUMPTIONS "Override"];
  - the booking checker must not be the maker [R-5];
  - automation mode changes, feature flags and holiday-calendar changes each need a second
    administrator [AU-1..AU-3, FF-1..FF-5, HC-1..HC-8].
- Authority comes from an approval matrix held as data. Each approver holds one level, set by
  product, amount, risk grade and exception type: L1 up to ₱100,000 for grades A–B; L2 up to
  ₱1,000,000 for A–C, with overrides; L3 up to ₱3,000,000 for A–D, with policy exceptions and
  related-party loans [ACCEPTANCE AM-1; migration 1764300001002]. The related-party lending
  report counts those loans by outcome, status and the level the approver held [ACCEPTANCE
  RP-1..RP-3].
- An approval beyond the approver's level gets 403 `AUTHORITY_LIMIT_EXCEEDED` with the
  reasons, and the case is flagged escalated to a level that covers it [R-6, AM-1].
- An override (a counter-offer that changes scored terms, or a recommended decline) needs a
  reason code [F2-3].
- A segregation-of-duties report lets Compliance check these rules after the fact
  [CMP-011, commit `86abae8`].

**Outages refer, never decline (PRD NFR-005; AGENTS.md non-negotiable 7).**

- With the bureau in outage, a submission is referred with "bureau unavailable" and no score
  [B-7].
- The provider gateway retries with backoff (three attempts) and has a circuit breaker
  [PR-1..PR-4].
- Once the provider answers again, the loan officer can re-decide the case. This writes a
  second decision record and keeps the first [B-10].
- The same rule binds the external decision engine: it must not decline when the bank's own
  providers did not answer [security lessons log, DEC-008 entry].

**Insert-only audit chain (PRD PLT-004, CMP-010).**

- Every case activity event is also an audit entry, written in the same transaction.
  Sign-ins and simulation mode changes are logged too [AUD-1..AUD-3].
- Each entry stores sha256(previous hash + canonical entry). `GET /audit/verify` recomputes
  the chain and names the first entry that was changed or is missing [AUD-5].
- A transaction-scoped advisory lock orders concurrent writers, so the chain never forks
  [AUD-8].
- The database refuses UPDATE, DELETE and TRUNCATE on the audit table and on the other
  insert-only tables [AUD-4; migration 1764300009000, docs/DEPLOY.md].

## 4. How acceptance criteria map to tests

`docs/ACCEPTANCE.md` holds 247 criteria, written GIVEN / WHEN / THEN. Each names the test
that proves it, and all 247 are marked ☑ (counted from the table rows). A typical row names
up to three layers:

- an API integration test against Postgres (`apps/api/test/*.e2e-spec.ts`, 50 files);
- a unit or component test (Jest in `packages/base`, Vitest in `apps/backoffice` and
  `packages/ui`);
- a Playwright journey (`apps/backoffice/e2e/*.spec.ts`, 23 files).

| Area | Criteria | Proof, for example |
|---|---|---|
| F1, Maria, auto-approve to disbursement | F1-1..F1-5 | `journeys.e2e-spec.ts`, `e2e/f1.spec.ts` |
| F2, Joel, referral, counter-offer, approval | F2-1..F2-6, R-6, AM-1 | `journeys.e2e-spec.ts`, `e2e/f2.spec.ts`, `approval-matrix.e2e-spec.ts` |
| Roles and authority | R-1..R-11 | `access-and-validation.e2e-spec.ts`, `approval-and-session.e2e-spec.ts` |
| Booking integrity and failure | B-1..B-10 | `booking-and-failures.e2e-spec.ts`, `e2e/failures.spec.ts`, the 315-case schedule grid |
| Decision rules | D-1..D-22 | `packages/base/test/decisioning/*` |
| Audit, AML, privacy | AUD-*, CMP-*, DSR-* | `compliance-and-audit.e2e-spec.ts`, `data-access.e2e-spec.ts`, `e2e/compliance.spec.ts` |

`pnpm verify` runs the same gate stages everywhere: security, static, unit, db, integration,
build and e2e. The pre-push hook runs static and unit for affected packages; the pull request
runs every stage as parallel jobs [ADR 0018, 0021].

## 5. What is simulated

- **External services.** Every one is simulated in this repo:
  - credit bureau, KYC/AML screening, fraud check;
  - core banking: quote, booking, and the account feed;
  - disbursement, including the payment feed (`listPayments`);
  - customer lookup, a port and simulator of its own;
  - e-signature, document intake, OCR and statement analysis;
  - the email and SMS gateway, and a client's external decision engine.

  Reconciliation compares lending's records with core's account feed and the payment feed,
  both through ports [ARCHITECTURE "operations/"]. Each simulator labels its output as
  simulated [apps/api/src/adapters/simulated/].
- **Borrower steps.** Loan operations records the borrower's e-signature and offer
  acceptance, and the borrower's document upload is simulated [PRD-COVERAGE F1, F2].
- **Data.** All of it is synthetic: personas such as Maria Santos (31, bureau 748, lands at
  742 A) and Joel Reyes (27, thin file, lands at 612 C) [ASSUMPTIONS persona table]. Scanned
  documents are synthetic samples, and no file is stored.
- **Scorecard.** It is a demonstration, not a validated model. Its weights were tuned so the
  PRD's examples land where the PRD says [ASSUMPTIONS "Scorecard"].

## 6. Main assumptions

`docs/ASSUMPTIONS.md` records every gap the materials left open and names its source as
prototype, PRD or "ours".

| Topic | Assumption | Source |
|---|---|---|
| Product | ₱20,000–₱500,000, 6–36 months, automatic approval up to ₱300,000, add-on monthly rate by grade (A 1.20% to E 2.00%), no fees (the 2% processing fee is deferred) | prototype; fees ours |
| Knockouts | Age 21–65, sanctions or watchlist match, existing default, identity not verified | prototype plus ours |
| Bands | Decline below 600, refer 600–699, approve 700 and above. A referral trigger refers regardless of score | prototype |
| Override | A counter-offer that changes scored terms, or a recommended decline, needs a reason code (OV01–OV06) and a different approver | PRD 7.4 plus ours |
| Approval matrix values | L1 to L3 as in §3. PRD WF-004 gives no values | ours, from the prototype |
| Data access file | AML review records are withheld from a data subject's access file to avoid tipping-off. This is our reading, pending review by the bank's DPO and legal team [commit `8311b41`] | ours |
| Retention and deletion | A proposal only, not built, waiting for a decision by the DPO and Compliance | ADR 0023 |

## 7. Risks and limits that remain

- **No tenant ID (#24, NFR-007).** Records carry no tenant, and adding one later touches
  every table [PRD-COVERAGE #24].
- **No field encryption or MFA (#25, NFR-008/009).** Sign-in uses published test passwords,
  with three limits a minute: 20 attempts per account from one source, 60 per account from all sources together, and 60 per source address (IPv6 counted per /64) [`SIGN_IN_LIMITS` in
  packages/base/src/auth/auth.decorators.ts]. Sign-out clears the cookie, but a copied token
  stays valid until it expires (8 hours). Role changes and removal apply at once, because the
  guard re-reads the staff row on every request [R-9].
- **Not deployed (M10).** The mechanics require the provided dev environment, and none of
  the materials name it. The images, docker-compose rehearsal, `docs/DEPLOY.md` with its smoke
  checks (`scripts/deploy/smoke.mjs`) and the demo-day runbook are ready [docs/BUILD-STATUS.md
  "Blocked / waiting"; DEPLOY "Demo-day runbook"].
- **Configuration is code.** Rule sets, scorecards and the approval matrix change only by a
  release; there is no maker-checker editor yet (#20, #21).
- **No credit committee (#22).** A case that no level of the matrix covers can only be
  declined or returned [ASSUMPTIONS "Approval matrix"].
- **Reconciliation runs on demand.** It is not scheduled (ADR 0020 risk).
- **Simulators share the database.** They use a separate schema with their own statements.
- **Soft spots in the process.** `main` has no required status checks, so merging only on
  green is a convention. Visible opt-outs exist
  (`SKIP_REVIEW=1`, `Repro: not testable`) [docs/AGENT-WORKFLOW.md "Where enforcement is
  soft"].
- **Dependency overrides.** `pnpm.overrides` pins two transitive packages past moderate
  advisories reached through Jest tooling [BUILD-STATUS "Gaps"].
