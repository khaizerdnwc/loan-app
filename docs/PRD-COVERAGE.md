# PRD coverage

What the WhiteBank Lending PRD (Draft v0.1, 25 Nov 2026) asks for, what this repo does today
(branch `build/mvp`), and the backlog that remains. Status was checked against the code, not
only the docs.

- **Sources.** The PRD artifact (139 requirement IDs: PC 9, INT 9, WF 12, DOC 7, COL 6, BKG 6,
  SS 8, CLX 8, RPT 7, NTF 3, PLT 6, DEC 9, AIS 12, IH 9, CMP 12, NFR 16; flows F1–F8; sections
  7.4–7.5 on review and rollout controls). The PRD does not use the ID suffixes INT-008 and
  INT-009; this file does not add them. The team prototype artifact. `docs/ACCEPTANCE.md`,
  `docs/ASSUMPTIONS.md`, `docs/BUILD-STATUS.md`, `docs/deliverables/design-notes.md`, `docs/API.md`, and
  the code under `packages/base/src`, `packages/core/src`, `packages/contracts/src`,
  `apps/api/src` and `apps/backoffice/src`.
- **Scope this repo was built to.** The challenge's required capabilities, not the whole PRD:
  roles enforced on the backend, maker-checker, authority limits, capture with validation and
  persistence, knockouts, scorecard and bands, reason codes, a reproducible decision record,
  referral review with overrides, booking with exact money and a reconciled schedule,
  duplicate protection and records that agree, activity history, failure and retry, automated
  tests, and simulated services with failure modes. Every one of these is built and tested
  (ACCEPTANCE F1-*, F2-*, R-*, A-*, D-*, B-*, L-1). Most of the PRD's Phase 1 is outside that
  scope, so most rows below are not built. That is expected, and it is not a defect.
- **Status key.** *built*: the requirement's core behaviour exists and is tested.
  *partly built*: some of it exists, and the notes say what is missing. *not built*: nothing
  in the code. **OOR** means out of reach under the challenge mechanics (simulated only),
  because it needs a real external provider, a borrower mobile app, real infrastructure or
  non-synthetic data.

Summary: 47 built, 39 partly built, 53 not built (139 IDs, counted from the table below). Of the 8 flows, 5 are partly built
(F1, F2, F3, F4, F6) and 3 are not built. `docs/ROADMAP.md` explains each kind of blocker in
plain terms and gives the build order.

## 1. Coverage table

### Flows

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| F1 | Auto-approved personal loan (Maria Santos) | partly built | `apps/api/test/journeys.e2e-spec.ts`, `apps/backoffice/e2e/f1.spec.ts` (F1-1..F1-5) | Score 742 A, auto-approve, reproducible record, maker-checker booking, reconciled 24-line schedule. Different from the PRD: a loan officer captures the application (the PRD has Maria apply in the app), no consent is captured, there is no core pre-fill or fraud check, and loan operations simulates the borrower's acceptance and e-signature. |
| F2 | Referred thin file with counter-offer (Joel Reyes) | partly built | journeys spec, `apps/backoffice/e2e/f2.spec.ts` (F2-1..F2-6, R-6) | Refer 612 C, override needs a reason code, counter-offer ₱120,000/36, approval within authority, booking. The request for 3 months of statements is built (DC-1..DC-3, borrower upload simulated), and their analysis by simulated OCR (OCR-1). Missing: borrower acceptance in the app (simulated). ASSUMPTIONS records the shortened path. |
| F3 | Branch-assisted application with income mismatch | partly built | `apps/api/test/walk-in-scan.e2e-spec.ts`, `apps/backoffice/e2e/walk-in-scan.spec.ts` (WI-3), WI-1, WI-2, `rs-pl-2.test.ts` (D-10) | A loan officer captures a walk-in at the counter (WI-1), scans the government ID and payslip (simulated OCR of synthetic documents: identity from the ID, verified income from the payslip), declares the income, and when it differs from the payslip by more than 15% chooses to use the payslip figure or keep the declared one and flag it, which RS-PL-2 then refers (R15). Missing: a separate branch officer role (the loan officer captures), and a real scanner and OCR provider (**OOR**). |
| F4 | Email or file intake | partly built | `apps/api/test/intake-and-ocr.e2e-spec.ts`, `apps/backoffice/e2e/intake.spec.ts` (INT-1..INT-5) | A loan officer uploads an emailed bundle or a partner spreadsheet (four synthetic files; upload and OCR simulated), OCR creates drafts with flags, and the officer reviews, completes and confirms each into an ordinary case draft on the File intake channel, capturing the customer from the draft in the same step when no one on record matches (INT-6..INT-9), then records consent and submits it into the standard pipeline (or discards it with a reason). Missing: real file upload and a branch officer role. |
| F5 | Home loan through committee | not built | — | No secured product, collateral, LTV, committee or minutes. |
| F6 | Auto-decline and compliance escalation (Ramon Cruz) | partly built | `packages/base/test/decisioning/decide.test.ts` (D-2), CMP-1..CMP-3, `apps/backoffice/e2e/compliance.spec.ts` | The sanctions knockout declines with no score, opens an AML escalation in the same transaction, and Compliance acknowledges and closes it with notes (AML escalations list and detail). Reason codes have borrower-safe wording (`reason-codes.ts`). Missing: the borrower-facing decline view (borrower app, **OOR**) and export to the bank's AML system. |
| F7 | Delinquent loan through restructuring | not built | — | No collections module. |
| F8 | Configuration and model change | not built | AU-1..AU-3 | Rule sets are versioned in code (`rule-sets.ts`; RS-PL-2 added beside RS-PL-1, which still replays). Per-product shadow mode and kill switch are built, with maker-checker on mode changes. A test harness replays stored decisions under a candidate and a baseline rule set (DEC-004, HX-1..HX-3). There is no rules editor or maker-checker publish of a rule set. |

### 6.1 Product configurator (PC)

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| PC-001 | Products reference a core product | not built | `packages/base/src/cases/product.ts` | One product (`PL`) defined in code. You cannot create products. |
| PC-002 | Amount/tenor ranges, pricing grids, fees | partly built | `rule-sets.ts` (`monthlyRate` by grade), A-1/A-2 | Ranges and add-on rate by grade exist. No segment or channel grids, fees or promos; ASSUMPTIONS defers the 2% fee. |
| PC-003 | Form fields per product and channel | not built | — | The form is fixed: applicant, amount, tenor, purpose. |
| PC-004 | Document checklists per product | not built | — | |
| PC-005 | Config versioning with maker-checker | partly built | `rule-sets.ts`, `scorecards.ts` | Versions are immutable in code (rule sets RS-PL-1 to RS-PL-5, scorecards SC-PL-1 and SC-PL-2; every stored decision replays on its own). No draft, review, publish or rollback, and no maker-checker. |
| PC-006 | In-flight cases keep their config version | partly built | decision record stores versions (F1-2), `decision.service.ts` reproduce | Decided cases replay on their own versions. A draft is not pinned to the version live when it was created: it is decided under the version current when it is submitted (versions change only with a release). |
| PC-007 | Export/import config | not built | — | |
| PC-008 | Eligibility pre-check API | built | `decisioning/engine/pre-check.ts`, `POST /eligibility/pre-check`, EL-1, EL-2 | Stated figures (amount, tenor, age, income, obligations) against the current rule set and the product limits, before any application: age, debt-to-income, the automatic approval limit and affordability at the best and worst grade rate, with an outcome. No provider call, no consent, nothing stored. Staff-facing (loan officer), not a borrower channel API (INT-001 is out of reach). |
| PC-009 | Secured-loan attributes | not built | — | |

### 6.2 Application intake (INT)

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| INT-001 | Embeddable journey for WhiteBank apps | not built (**OOR**) | — | The journey is borrower-facing (SDK, app). The staff API exists but is not a borrower API. |
| INT-002 | Pre-fill from core and KYC | built | WI-1, `customer-lookup.port.ts`, `GET /customers/:customerNumber` | An existing customer is found by customer number in simulated core banking and pre-fills the capture; identity, account, relationship and verified income are taken from core. KYC pre-fill is the screening at submission. |
| INT-003 | Save and resume for 30 days | partly built | A-4, A-5, W-2, SR-1..SR-3, `PATCH /cases/:id`, `DRAFT_EXPIRY_DAYS` | Drafts save and edit, and expire after the configured period unchanged (`DRAFT_EXPIRY_DAYS`, 1–90, default 30; submit refused, then the sweep closes them as Expired). Resumed from any staff session and device, and across the staff workspace's intake channels (a file-intake draft is resumed and submitted by another officer). Missing: the PRD's channels are the borrower mobile app, the borrower web app and the staff workspace ("Mobile app · Borrowers, Web app · Borrowers, Staff workspace · Bank staff"); there is no borrower app, so resuming a borrower's application across the borrower channels is not built (**OOR**). |
| INT-004 | Loan calculator, indicative offer | partly built | IR-1, `GET /products/PL/quote`, `CaseDetail.indicativeRepayment` | Indicative monthly repayment on New application and on an undecided draft, quoted by simulated core at grade C pricing; "unavailable" when core is down. Missing: a borrower-facing calculator and a personalised indicative offer (it uses one fixed grade, not a pre-score). |
| INT-005 | Staff-assisted intake, including walk-ins | built | WI-1, `POST /applicants`, New or walk-in customer dialog | The loan officer captures a walk-in new to the bank by hand, or an existing customer from core, then applies. No separate branch officer role (ASSUMPTIONS "Branch officer role"). |
| INT-006 | Consent with timestamp, terms version, channel | built | C-1 | Insert-only consent records (bureau check, data processing, terms version, channel, who, when); submit and so the bureau pull refused without them. |
| INT-007 | Duplicate application detection | built | A-7 | One open application per applicant and product (service 409 + partial unique index). Booking idempotency (B-1..B-3, B-6) is separate. |
| INT-010 | Email/file intake with OCR | partly built | INT-1..INT-9, `packages/base/src/intake/`, `document-extraction.port.ts` + simulator | Upload of an emailed bundle or a partner spreadsheet (synthetic, simulated), OCR into drafts for staff review with mismatch and missing-data flags, confirm into a case draft (never auto-submitted), discard with a reason; OCR outage writes nothing and points to manual capture. A draft for someone not on record captures them as an applicant in the same step (INT-6); the case comes in on the File intake channel (INT-8). Missing: real files (four synthetic samples only). |
| INT-011 | Lead capture, pre-approved offers | not built | — | |

### 6.3 Workflow and case management (WF)

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| WF-001 | Configurable stages per product | partly built | `packages/base/src/cases/lifecycle.ts`, L-1 | One fixed transition table (`cases/lifecycle.ts`), enforced at both ends, with closed statuses (Declined, Disbursed, Withdrawn, Expired: `CLOSED_CASE_STATUSES`). Missing: stages configurable per product. |
| WF-002 | Work queues by role/branch/product/priority | partly built | QR-1, `routing.service.ts`, queue Mine/Team/Unassigned | Owner, channel, priority and top reason on every case; pick, reassign with a reason, high priority first. Missing: branch and product routing (one branch, one product) and automatic round robin (the reassign dialog shows each officer's load instead). |
| WF-003 | SLA timers and escalation | built | SLA-1..SLA-4, ESC-1..ESC-3, `/sla/cases`, queue SLA column | Stage clocks in Philippine business time (review 8 business hours, approval and booking stages 4), from the activity history; Past SLA and At risk on queue rows, All applications and the case page. A breach alerts the owner or the stage's role once (NTF-2); at twice the SLA the case escalates one level up, once per stage visit (ESC-2), and shows Escalated. Not built, and not asked by the PRD: automatic reassignment, and SLAs set per product (they are in code). |
| WF-004 | Approval matrix | built | AM-1, `approval-matrix.ts`, `approval_level`, `GET /approval-matrix` | Delegated levels L1–L3 as data by product, amount, grade and exception type (override, policy exception, related party); refusals name the level to route to. Missing: editing the matrix on screen (set by migration), a second approver above an override threshold, and a committee level (#22). |
| WF-005 | Maker-checker on approval, override, booking, disbursement | built | R-4, R-5, R-6, `booking.service.ts` | The officer recommends and a different approver approves (overrides included). Booking maker ≠ checker. Disbursement runs in the checker's booking step, not as a separate checker step. |
| WF-006 | Unified case view | partly built | `cases/[id]/page.tsx`, `decision-panel.tsx`, F2-2 | Applicant, rule results, score, grade, reasons, decision record, recommendation, booking and history. Bureau facts from the decision's stored snapshot in the decision summary (BU-1, BU-2: credit lines, months on file, report time and reuse; score and missed payments when not scored). Documents requested, received and reviewed, with each upload and its OCR reading, are on the case page (DC-1..DC-3, OCR-1). Missing: the full bureau report, internal relationship data beyond relationship months, and free-text notes (the credit memo, WF-008, is the officer's written assessment, not general notes). |
| WF-007 | Request information/documents from borrower | built | DC-1, DC-2, `documents.service.ts`, `lifecycle.ts` REQUEST_INFO/INFO_RECEIVED | The officer asks for documents with a message and due date; REVIEW → INFO_REQUESTED → REVIEW when they arrive. The borrower side (app inbox, upload) is simulated; the borrower gets a simulated email and SMS (NTF-1); the due date is not enforced and there is no reminder, but an overdue request is flagged on the case and in the queue and All applications rows (OD-1, OD-2). |
| WF-008 | Auto-generated credit memo | built | CM-1..CM-7, `/cases/:id/credit-memo`, `credit_memo_version` | Optional. A draft pre-filled from the case's records (request, applicant figures, decision outcome, score, grade, DTI and staff reasons, documents; no screening or AML content), with strengths, risks, mitigants and recommendation written by the loan officer; each save is an insert-only version (a stale save is 409); read-only after the recommendation; read by approvers and Compliance. Missing: PDF or export, templates, comments, and any approval on the memo itself (ASSUMPTIONS). |
| WF-009 | Counter-offer on amount, tenor, pricing | partly built | F2-3..F2-5, `RecommendRequest` | Amount and tenor only (no pricing). The borrower accepts or rejects inside the simulated e-signature step. |
| WF-010 | Credit committee | not built | — | Above-authority cases are flagged escalated instead (ASSUMPTIONS). |
| WF-011 | Activity history with before/after | built | `activity-event.entity.ts` (from/to status, details), insert-only trigger (migration ...0002), F1-5 | Written in the same transaction as the change. |
| WF-012 | Withdrawal, expiry, cancellation | built | W-1, W-2, `lifecycle.ts` WITHDRAW/EXPIRE | The loan officer withdraws (cancels) a case before signing, with a reason code; drafts expire after 30 days and unsigned offers after 5 (a scheduled sweep). WITHDRAWN and EXPIRED are closed statuses. Expiry periods are constants, not configuration screens. |

### 6.4 Documents and e-signature (DOC)

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| DOC-001 | Upload with type tagging, checks, virus scan | partly built | DC-2, `document-intake.port.ts`, simulator | Simulated only: the upload is tagged with its requested type and returns synthetic metadata with a clean scan. No real files, size or type checks, or malware scanning. |
| DOC-002 | OCR and mismatch flags | built | OCR-1..OCR-4, INT-1, WI-3, `intake-rules.ts`, `cases/income.ts` | Simulated OCR reads received case documents (bank statements, certificate of employment, tax return), intake bundles (ID details, payslip income) and documents scanned at the counter (government ID, payslip); income, employer and obligations are flagged against the declared figures with the rule set's 15% tolerance. Readings inform the review and never change a decision; a counter payslip's income is the walk-in's verified income. A real OCR provider is **OOR**. |
| DOC-003 | Checklist tracking per case | built | DC-1..DC-3, `case-document.entity.ts` | Requested, received, verified or rejected (with reason), per case. The checklist is built from what the officer requests, not from per-product rules (PC-004). |
| DOC-004 | Template generation of agreements, disclosures | not built | — | |
| DOC-005 | E-signature with audit certificate | partly built | `packages/contracts/src/e-signature.port.ts`, simulator, F1-3 | A simulated borrower signature stores an envelope id. No bank signature, no stored certificate, no documents. |
| DOC-006 | Versioned, immutable document storage | partly built | DV-1..DV-5, `case_document_version` | Every upload of a checklist document is kept as an insert-only record with its metadata and shown with the verdict it received. No files are stored (uploads are simulated), so no content hash; retention and deletion are not built (CMP-004). Intake batches and OCR readings were already insert-only. |
| DOC-007 | Bank statement analysis | built | OCR-1, `ExtractionsPanel` ("Bank statement analysis") | Simulated rule-based analysis of received 3-month statements: salary credits and in how many months, recurring obligations, average daily balance, returned items, gambling or lending apps; stored insert-only with flags. Figures come from seeded synthetic profiles; they are shown to the officer, not fed into the scorecard. |

### 6.5 Collateral (COL)

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| COL-001 | Register collateral | not built | — | |
| COL-002 | Appraisal requests and reports | not built | — | |
| COL-003 | LTV calculation and enforcement | not built | — | |
| COL-004 | Liens and insurance with alerts | not built | — | |
| COL-005 | Re-appraisal, release on closure | not built | — | |
| COL-006 | Deposit holds in core | not built | — | |

### 6.6 Booking and disbursement (BKG)

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| BKG-001 | Pre-booking checklist | built | BK-1, `booking-checklist.ts` | Approvals complete, documents signed, KYC valid and disbursement account verified, shown on the booking step and enforced by the API (409, nothing written). Conditions from a credit committee or collateral (LTV, lien, insurance) are not items yet (no committee or collateral). |
| BKG-002 | Create core account, store reference | built | `booking.service.ts`, `GET /cases/:id/loan-account`, F1-4 | Simulated core. |
| BKG-003 | Disburse to borrower or third party, split | partly built | `disbursement.port.ts`, F1-4, F2-6 | One tranche to the applicant's simulated deposit account. No third-party or split payments. |
| BKG-004 | Idempotent booking | built | ADR 0020, B-1..B-3, B-6 | Key, unique constraints, row lock, idempotent providers. |
| BKG-005 | Exception queue and reconciliation report | built | REC-1..REC-7, `/operations/exceptions` | Booking exceptions screen (failed or held bookings, key, attempts, error, why a retry is blocked) and an on-demand reconciliation of lending's bookings against core's account feed and the payment feed by booking key, stored insert-only and audited; it finds open undisbursed core accounts after a lost reply, unrecorded payments, mismatches and orphans. Not scheduled (run by loan operations); closing an orphan or undisbursed core account is manual, outside this system. |
| BKG-006 | Staged disbursement (P2) | not built | — | Phase 2. |

### 6.7 Borrower self-service (SS)

Every SS requirement is a borrower-app feature, so each is not built and **OOR**.

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| SS-001 | Status tracker | not built (**OOR**) | — | Borrower app. |
| SS-002 | Offer review and acceptance | not built (**OOR**) | — | Simulated by loan operations instead. |
| SS-003 | Live loan dashboard | not built (**OOR**) | — | |
| SS-004 | Repayment, auto-debit | not built (**OOR**) | — | |
| SS-005 | Statements and certificates | not built (**OOR**) | — | |
| SS-006 | Prepayment and payoff quotes | not built (**OOR**) | — | |
| SS-007 | Restructuring or holiday requests | not built (**OOR**) | — | The staff-side restructuring workflow is under CLX-005. |
| SS-008 | Top-up and repeat offers | not built (**OOR**) | — | |

### 6.8 Collections and recovery (CLX)

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| CLX-001 | Daily delinquency feed and buckets | not built | — | Possible with a simulated core feed. |
| CLX-002 | Rule-based strategies | not built | — | |
| CLX-003 | Pre-due and overdue reminders | not built | — | Possible with simulated SMS and email. |
| CLX-004 | Collector queues, contact log, PTP | not built | — | |
| CLX-005 | Restructuring and settlement with approval | not built | — | |
| CLX-006 | External agencies (P2) | not built | — | Phase 2. |
| CLX-007 | Contact rules | not built | — | |
| CLX-008 | Write-off and recovery | not built | — | |

### 6.9 Analytics and reporting (RPT)

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| RPT-001 | Origination funnel | built | RPT-2..RPT-4, `/reports/funnel` | Started, submitted, approved, disbursed with conversions, disbursed principal and current status, by business-date period. One product and one channel, so no product or channel split. |
| RPT-002 | Turnaround and SLA | built | TAT-1, TAT-2, `/reports/turnaround` | Business time per stage (median, 90th percentile, share within SLA) for visits ending in the period, and open cases by SLA state. No team or branch split (one team). |
| RPT-003 | Decision mix with reason codes | built | RPT-1, RPT-3, RPT-4, `/reports/decisions` | Outcome mix, straight-through rate, reason codes, referral triggers, override rate and override reasons, by business-date period. No model or product split (one scorecard, one product). |
| RPT-004 | Portfolio quality | not built | — | Deferred to collections (#31): vintage curves, roll rates and the non-performing loan ratio need repayment and arrears data (ASSUMPTIONS). |
| RPT-005 | Collections performance | not built | — | Deferred to collections (#31). |
| RPT-006 | Scheduled exports, warehouse feed | partly built | EXP-1, EXP-2, `/reports/*.csv` | CSV downloads of the funnel, decision-mix and turnaround reports for the period on screen, formula-safe, each download audited. Missing: scheduled exports and a warehouse feed. |
| RPT-007 | Regulatory extracts | not built | — | Deferred until a jurisdiction's template is named (ASSUMPTIONS). |

### 6.10 Notifications (NTF)

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| NTF-001 | Borrower notifications | partly built | NTF-1, NTF-3, `notifications/notification-rules.ts`, `NOTIFICATIONS` port | Email and SMS for under review, offer ready, declined, documents requested, disbursed and withdrawn, through a simulated gateway with failure modes; nothing about an AML review. Missing: push (no borrower app), templates maintained from a screen, borrower contact preferences. |
| NTF-002 | Staff notifications | built | NTF-2, `/notifications` | In-app alerts for reassignment, work waiting for a role (approval, escalation, offer to sign, booking check or failure, AML review), a return, and SLA breaches (once per stage visit); unread count and mark read. No staff email. |
| NTF-003 | Per-case delivery log | built | NTF-1, NTF-3, `notification_delivery`, `/notifications/cases/:id` | Each borrower message with its channel, words, status, attempts, simulated reference and failure kind, on the case page. No manual resend. |

### 6.11 Platform and administration (PLT)

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| PLT-001 | Reuse WhiteBank identity, SSO, MFA | partly built (**OOR** for SSO) | R-9, R-10, `session.guard.ts` | Own staff table, scrypt test passwords and signed cookie. Roles are re-read each request. Reusing WhiteBank identity needs the real platform. Member, role and permission management is not built, by decision: the PRD has users, roles, SSO and permissions reuse WhiteBank's existing identity and access module, which owns joiners, movers and leavers, invitations, role assignment and access reviews. The lending app enforces the permissions of the role it is given, on the backend; seeded staff stand in for the identity platform. |
| PLT-002 | Multi-tenant isolation (P2) | not built | — | Phase 2. |
| PLT-003 | Branding and localisation from WhiteBank theming | partly built | `apps/backoffice/src/app/globals.css`, `packages/ui` | The prototype's tokens are used. No per-tenant theming or localisation. |
| PLT-004 | Immutable, searchable audit log | built | AUD-1..AUD-8, `audit_event`, `/audit` screen | Sign-ins (success, failure, sign-out), simulation mode changes and every case activity event (consent, decisions, approvals, booking, AML work) in one insert-only log, searchable by actor, action, business-date range and case, for Compliance and the administrator. Configuration changes are not logged because there is no configuration to change yet. |
| PLT-005 | Holiday calendars, business days | built | SLA-4, HC-1..HC-8, `business_holiday`, `sla/business-time.ts`, `sla/calendar.service.ts` | Philippine business time (Mon–Fri 09:00–17:00 Manila, less the holiday calendar) drives SLAs and turnaround. Administrators keep the calendar from the Business calendar screen under maker-checker, days after today only. Repayment due dates are not shifted: core banking owns the schedule (ASSUMPTIONS). Per-tenant calendars wait for NFR-007. |
| PLT-006 | Feature flags | built | FF-1..FF-5, `features/`, migration 1764300009001, Feature flags screen | Two flags with real consumers: the eligibility pre-check and email and file intake, each switched on or off for the bank by one administrator drafting and a second approving, each step audited. The modules' services refuse requests while off (404 `FEATURE_DISABLED`); the backoffice hides them. No versioned history beyond the audit log, no per-tenant flags (one bank), no percentage rollouts. |

### 7.2 Rules engine (DEC)

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| DEC-001 | No-code rules editor | not built | — | Rules are code (ADR 0022 says to reconsider when this is needed). |
| DEC-002 | Rule types | partly built | `decide.ts`, `rule-sets.ts`, D-18 | Knockout, referral trigger, derived variable (DTI), grade-based pricing and (RS-PL-5) warning rules, recorded and shown, never referring. Missing: pricing-adjustment rules, deferred because they change the offer rate, the quote and booking (ADR 0019, 0020). |
| DEC-003 | Versioned rule sets, maker-checker, effective dates | partly built | `rule-sets.ts` | Versioned and immutable. No maker-checker or effective dates. |
| DEC-004 | Test harness draft vs live | built | `POST /models/harness`, `decisioning/engine/harness.ts`, HX-1..HX-3, plus `POST /decisions/:id/reproduce` (D-8) | Any rule-set version in the code (a candidate not yet live included) replayed against the live one, or another, over each case's latest stored decision in a period (capped at 300): outcome mix, movement, changed decisions; missing inputs defaulted and listed, non-adaptable snapshots counted as not comparable; one audit entry per run. It compares, never publishes. A draft kept as data and published under maker-checker is #20. |
| DEC-005 | Decision bands, max auto-approval amount | built | `rule-sets.ts` (approveFrom, declineBelow, autoApprovalLimit), D-4, D-6 | Defined in code per product, not configurable from a screen. |
| DEC-006 | Configurable referral triggers | partly built | `decide.ts`, D-5, D-6, D-9, B-7, D-10..D-12, TR-1 | Grey zone, over limit, thin file or no hit, DTI, bureau unavailable, KYC/AML unavailable, and (RS-PL-2) declared vs verified income mismatch, fraud or identity flag, fraud check unavailable, related party, and (RS-PL-5, D-19..D-21) low model confidence, missing data and policy exception: every trigger the PRD names. Missing: configuration: a change is a new rule-set version in code (#20). |
| DEC-007 | Borrower-safe decline reason codes | built | `reason-codes.ts` (staff and borrower wording), D-7 | |
| DEC-008 | External decision engine option | built | `ExternalDecisionEngine` port, simulated client engine, `applyExternal` in `decide.ts` (RS-PL-4), automation controls, EX-1..EX-4 | Per product, maker-checker: not used, alongside (a disagreement refers) or instead (its outcome replaces the score and credit rules; the bank's knockouts and mandatory referrals stay). Called through the provider gateway; its answer is in the snapshot, so decisions replay; a failure refers. Simulated only: no real client engine, and it returns an outcome, not terms (pricing stays on the built-in grade). |
| DEC-009 | Champion/challenger (P2) | not built | — | Phase 2. |

### 7.3 AI credit scoring (AIS)

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| AIS-001 | Score, grade, PD, terms, reasons in 2 s p95 | partly built | `scorecards.ts`, `decide.ts`, D-16, D-17, PR-5 | Score, grade, rate, reasons, a 12-month PD per grade (SC-PL-2) and a recommended amount (RS-PL-3, affordability), on every decision record; each record carries its latency and `GET /decisions/latency` reports p50/p95. Missing: a load test that proves the 2 s p95 under volume; the PD table is a demonstration, not a calibrated model. |
| AIS-002 | Features from bureau, application, core, subject to consent | partly built | `DecisionInputs` snapshot, C-1, C-2 | Bureau and application data are used, and from core only the relationship months. Consent is checked: no decision features are gathered and nothing is pulled from the bureau without the applicant's complete consent, on submit and on re-decide (C-1, C-2). Missing: the core data the PRD names (balances, inflows, transaction patterns, repayment history); licensing is outside the simulation. |
| AIS-003 | Plain-language reasons mapped to borrower-safe declines | built | `reason-codes.ts` | |
| AIS-004 | Cold-start: bureau score plus expert scorecard | built | `scorecards.ts` (SC-PL-1), D-1..D-9 | An additive expert scorecard that includes the bureau score band. This is the only model mode. |
| AIS-005 | Tenant-specific models after repayment outcomes | not built (**OOR**) | — | Needs real repayment outcomes. |
| AIS-006 | Pooled models (P2) | not built | — | Phase 2. |
| AIS-007 | Shadow mode | partly built | AU-1, AU-2, D-13, `automation.service.ts` | Per-product shadow mode: the engine scores and decides every application, its outcome is recorded (`engine_outcome`) and a person decides. The agreement rate where the engine only advised is reported (MG-3). Missing: outcome performance reporting before automation is enabled, and shadowing a challenger model beside a live one. |
| AIS-008 | Model registry | partly built | `governance/`, MG-2, `GET /models`, Model governance screen | Every scorecard and rule set with its use (decisions, first and last), the features each scorecard reads, whether it carries a PD, and the prohibited-features check. Missing: lineage, independent validation, sign-off and deployment history. |
| AIS-009 | Drift and segment monitoring | partly built | MG-4, `GET /models/drift` | Grade-share drift (population stability index) between a recent window and a baseline, with a status and a minimum of 30 scored decisions per window. Missing: segment-level and feature-level monitoring, alerting. |
| AIS-010 | Fairness testing | not built (**OOR** for meaningful results) | — | A harness could run on synthetic personas, but the results would mean nothing without real data. |
| AIS-011 | Override capture feeding monitoring | built | OV01–OV06, F2-3/F2-4, MG-3, `GET /models/overrides` | Overrides are captured with reason codes and consumed: override rate, reasons, the engine-versus-officer matrix and agreement where the engine only advised (shadow, off, kill switch). |
| AIS-012 | Prohibited-features list | built | `scorecards.ts` (`PROHIBITED_FEATURES`, `features`), MG-1, MG-2 | A list of prohibited attributes (protected characteristics, age as a score factor); every scorecard declares the features it reads, and one that lists a prohibited attribute is refused when it scores. |

### 7.4–7.5 Review and rollout controls

These are PRD sections, not requirement IDs.

| Ref | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| §7.4 | Override needs reason code and rationale; above a threshold, a second approver | built | F2-3, F2-4, ASSUMPTIONS "Override" | Every recommendation goes to a different approver, so every override gets a second person whatever the threshold. The reviewer actions "request information" and "escalate" are not built (escalation happens only automatically, on an authority breach). |
| §7.5 | Automation off or shadow at launch, stepwise widening, per-product kill switch | partly built | AU-1..AU-3, `apps/backoffice/e2e/automation.spec.ts` | Per product: off, shadow or live, changed by one administrator and approved by another; a kill switch that one administrator turns on at once and two turn off. Every decision record stores the mode. PL is seeded live (today's behaviour), not off or shadow. Missing: stepwise widening (by segment, amount or share of traffic). |

### 8. Integrations (IH)

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| IH-001 | Adapter framework, standard contract per category | built | `packages/contracts/src/*.port.ts`, `simulated-providers.module.ts` | Five ports. Swapping a provider changes one binding. |
| IH-002 | Per-tenant provider selection, secrets vault | not built (**OOR**) | — | Needs real providers and a vault. |
| IH-003 | Timeouts, retries, circuit breakers, fallbacks | built | `providers/resilience.ts`, `provider-gateway.service.ts`, PR-1, PR-3 | The decision's providers (bureau, KYC/AML, fraud): three attempts with exponential backoff and jitter, a per-service circuit breaker (opens after five failed calls, one trial call after 30 s), and the fallback is a referral (NFR-005). Booking keeps its manual retry with the same idempotency key (ADR 0020). Circuits live in each API instance's memory. |
| IH-004 | Raw request/response logging, masked | not built | — | Each provider call is recorded without its payload (`provider_call`: service, operation, outcome, failure, attempt, duration, cost); raw requests and responses are not kept, and no applicant data is logged (AGENTS §2.8). |
| IH-005 | Result caching (30-day bureau reuse) | built | `bureau_report_cache`, PR-2 | A bureau report is reused for the same applicant for 30 days (even while the bureau is down), recorded in the decision snapshot (`fromCache`, `retrievedAt`). |
| IH-006 | Per-call cost tracking | built | `provider_call`, PR-1, PR-4, `GET /providers/usage` | Every decision provider attempt, cache hit and circuit refusal is counted with a simulated price; usage and cost per service on the Simulated services screen (admin, compliance). Booking providers are not counted yet. |
| IH-007 | Simulated provider for every adapter | built | `apps/api/src/adapters/simulated/*`, `apps/api/test/simulators.e2e-spec.ts` | Bureau, KYC/AML, fraud check, core (accounts and customer lookup), disbursement, e-signature, document intake and OCR/statement analysis, with ok, outage, timeout and malformed modes (plus lost reply for core). There are no SMS or appraisal adapters yet. |
| IH-008 | Provider mode, live blocked outside production, labelled | partly built (**OOR** for sandbox and live) | `ProviderMode` in `packages/core/src/domain.ts`, the decision record's `provider_mode` | Simulated output is labelled and recorded. Sandbox and live need real providers. |
| IH-009 | Conformance test suite per category | built | `apps/api/test/simulators.e2e-spec.ts` | Runs against the simulators. Moving the suites into `packages/contracts` is deferred (BUILD-STATUS). |

### 9. Compliance (CMP)

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| CMP-001 | Granular, versioned, revocable consents | not built | — | |
| CMP-002 | Disclosure statement before signing | built | DS-1..DS-5, `/cases/:id/disclosure`, `disclosure_statement` | Generated from the approved terms and core's quote (amount financed, finance charge, total, monthly and effective rates, instalments, first-payment rule, no fees), acknowledged in the e-signature step by its hash, stored insert-only and shown as acknowledged. The dated schedule is core's, at booking (ASSUMPTIONS); templates and PDF are DOC-004. |
| CMP-003 | Bureau submission files | not built | — | Deferred to collections (#31): the periodic file reports loan performance (payment status), which needs repayment data. Submitting it would need a real bureau. |
| CMP-004 | Data privacy | partly built | `applicant.entity.ts` (only the last 4 digits of the government ID), masked IDs in views, DSR-1..DSR-3, `/compliance/applicants/:id/data-access`, ADR 0023 (proposed) | Data minimisation, no applicant data in logs, and a data subject's access file for Compliance (audited, no AML content). Correction requests deferred (they change identity matching, WI-2); retention and deletion proposed in ADR 0023, not built. |
| CMP-005 | AML at onboarding and pre-disbursement, escalation, export | partly built | `kyc-aml.port.ts`, D-2, R13, CMP-1..CMP-10 | Screened at submission and again before disbursement (a match holds the booking; an outage holds it for a retry, never declines). Matches escalate to Compliance, who acknowledge and close them; a false positive releases the held booking, a confirmed match keeps it blocked. Missing: export to the bank's AML system, and real list screening (simulated only, **OOR**). |
| CMP-006 | Related-party controls | built | D-12, TR-1, AM-1, RP-1..RP-3, `/reports/related-party` | Flagging: a related-party flag on the applicant (seeded). Mandatory referral: RS-PL-2, R18. Special approval: the approval matrix delegates related-party loans to the head of credit (L3) only (AM-1). Reporting: the related-party lending report and its CSV, with approvals outside the delegation counted (RP-1..RP-3). Not built, and not asked by the PRD: a core or HR lookup for the flag. |
| CMP-007 | Fair lending | partly built | DEC-007 codes, MG-1 | Borrower-safe decline codes and the prohibited-features check at scoring. Missing: fairness testing on outcomes (AIS-010). |
| CMP-008 | Model risk governance | partly built | MG-2..MG-4 | Registry, override monitoring and drift for administrators and compliance. Missing: a validation and sign-off workflow, model inventory approvals. |
| CMP-009 | Fair collection | not built | — | Depends on CLX. |
| CMP-010 | Tamper-evident audit trail | built | AUD-4, AUD-5, AUD-8, `1764300002000-AuditLogAndAmlEscalations.ts`, `audit/audit-chain.ts` | The audit log is hash-chained (sha256 of the previous hash and the canonical entry) and `GET /audit/verify` recomputes it, naming the first changed or missing entry; triggers refuse UPDATE, DELETE and TRUNCATE on it. The older per-case tables (`activity_event`, `decision_record`) still allow TRUNCATE; their events are covered by the chain. No external anchor of the head hash. |
| CMP-011 | Segregation of duties | built | R-1..R-9, ADR 0020, SD-1..SD-5 | Enforced at each step (maker-checker), and checked afterwards on the Segregation of duties screen: every completed pair read from its steps' records, self-approvals listed. Refused attempts are not recorded. |
| CMP-012 | Data residency | not built (**OOR**) | — | A hosting decision. |

### 10. Non-functional (NFR)

| ID | Title | Status | Evidence | Notes |
|---|---|---|---|---|
| NFR-001 | 99.9% availability | not built (**OOR**) | — | Operational. |
| NFR-002 | Borrower API p95 < 500 ms | not built | — | Not measured, and there is no borrower API. |
| NFR-003 | Automated decision p95 < 60 s | partly built | `decision_record.latency_ms`, PR-5 | Every decision's latency (inputs gathered to record written) is stored and the p50/p95 reported against the 60 s target. Missing: a load test at volume. |
| NFR-004 | 10,000 apps/day, 500 staff | partly built | OB-3, `scripts/load/applications.mjs` | A load script drives capture, submit and reads as one loan officer at a set rate and reports latency percentiles and errors; run by the integrator at merge (docs/DEPLOY.md "Load test"). One process, one user: 500 concurrent staff and horizontal scaling are not exercised. |
| NFR-005 | No lost applications; outages refer, never decline | built | B-7, B-10 | Outages refer; once the provider answers, the officer re-decides the case (new decision record, the old one kept). |
| NFR-006 | RPO ≤ 15 min, RTO ≤ 4 h | not built (**OOR**) | — | Operational. |
| NFR-007 | Tenant ID on every record | not built | — | Phase 1 asks for tenant ID columns even in a single-bank deployment. |
| NFR-008 | TLS, encryption at rest, field-level encryption, vault | partly built | secure cookie outside dev, scrypt hashes, last-4-only ID | No field-level encryption of financial data. TLS and the vault are deployment concerns. |
| NFR-009 | RBAC + ABAC; MFA | partly built | `@Roles`, `canView`, authority | Role access plus amount and grade authority. No branch or product attributes and no MFA. |
| NFR-010 | Pentest, scanning, ASVS | partly built (**OOR** for pentest) | `scripts/verify/verify.sh` security stage (gitleaks, semgrep, pnpm audit) | |
| NFR-011 | Decisions reproducible | built | ADR 0022, F1-2, D-8, `POST /decisions/:id/reproduce` | |
| NFR-012 | Logs, metrics, tracing, dashboards | partly built | OB-1, OB-2, DB-1..DB-4 | One JSON log line per request (request id, route pattern, status, duration, staff id; no bodies, queries, applicant data or tokens), the request id echoed and passed through the backoffice proxy, and `GET /metrics` (requests and durations by route, provider attempts and circuits) for a private scraper. No tracing, dashboards, alerting or central log store. |
| NFR-013 | WCAG 2.1 AA borrower journeys; app < 10 min | not built (**OOR**) | — | Borrower journeys. The staff UI follows the ui-ux conventions but has not been audited. |
| NFR-014 | Multi-language, currency, formats | not built | — | English and PHP only. |
| NFR-015 | Cloud-native, containerised | partly built | `Dockerfile`, `docker-compose.yml`, `docs/DEPLOY.md` | Not deployed (M10 waiting). |
| NFR-016 | API-first modular services | partly built | packages core ← contracts ← base ← apps (dependency-cruiser) | Modular packages in one API process. |

## 2. Backlog (not built and partly built)

Items are ordered by value to the PRD's own Phase 1 exit criteria and success metrics (F1–F8
pass, 100% of decisions reproducible, outages degrade to referral, time to decision, time to
cash), and to the challenge capabilities already built. Ties are broken by effort.

Size key: S is about a day with tests, M is a few days, L is a week or more.

Every item is buildable with simulated services and synthetic data unless it is in the
**Out of reach** group at the end.

| # | Item | PRD IDs | Size | Why here |
|---|---|---|---|---|
| 1 | ✅ Done (B-10). Re-decide a referred case when the provider recovers: a new decision record, the old one kept, and a REVIEW → REVIEW edge | NFR-005, IH-003, NFR-011 | S | Today an outage referral cannot end in an approval, which breaks the PRD's "degrade to referral" promise. Small and contained. |
| 2 | ✅ Done (C-1). Consent capture on the application (bureau check, data processing, terms version, timestamp, channel); submit refused without it, and the bureau pull gated on it | INT-006, CMP-001 (part), AIS-002 | M | F1 and F3 both start with consent. The bureau is pulled today with no recorded consent. Migration + DTO + form + tests. |
| 3 | ✅ Done (A-7). Duplicate application detection by applicant and product (409 with the open case reference; partial unique index on open statuses) | INT-007 | S | P1 intake control the prototype already shows. Cheap DB-backed guard. |
| 4 | ✅ Done (W-1, W-2). Withdraw, cancel and offer expiry, with lifecycle edges to a WITHDRAWN/EXPIRED terminal state and a configurable expiry | WF-012, INT-003 (30-day expiry) | M | Closes cases that currently can only sit forever in DRAFT/OFFER; needed by every flow. |
| 5 | ✅ Done (DC-1..DC-3). Request information from a referred case (REVIEW → INFO_REQUESTED → REVIEW), with a per-case document checklist (received, verified, rejected) and a simulated upload | WF-007, DOC-003, DOC-001 (simulated) | L | F2's own step 3. It completes the F2 path the PRD describes. |
| 6 | ✅ Done (CMP-1..CMP-10; export not built). Compliance escalation on an AML knockout (an escalation record, a Compliance queue, mark reviewed, export file) plus re-screening before disbursement | CMP-005, F6 | M | Finishes F6. It is read-mostly and fits the existing Compliance role. |
| 7 | ✅ Done (REC-1..REC-7; on demand, not scheduled). Booking exception screen and a reconciliation report or job comparing simulated core accounts with lending records | BKG-005 | M | The PRD names it, and BUILD-STATUS lists it as a known gap (crash between core commit and lending commit). |
| 8 | ✅ Done (AUD-1..AUD-8). Searchable, tamper-evident audit log covering every action (hash-chained events, sign-ins and simulation mode changes, a Compliance search screen; TRUNCATE blocked) | PLT-004, CMP-010 | M | The "100% auditable" success metric. It builds on the insert-only tables. |
| 9 | ✅ Done (BK-1). Pre-booking checklist shown to loan operations and enforced by the API (approval, signature, conditions) | BKG-001 | S | Makes an existing guard visible and extends it to conditions. |
| 10 | ✅ Done (AU-1..AU-3, D-13). Per-product automation mode (off, shadow, live) and a kill switch routing every new case to referral, recorded in the decision record | §7.5, AIS-007 (mode only), F8 | M | Part of the PRD rollout model. The engine change is small; the record must carry the mode for replay. |
| 11 | ✅ Done (D-10..D-12, D-14, TR-1, TR-2). Missing referral triggers: income mismatch (declared vs verified), related-party flag, fraud flag (new simulated fraud port with failure modes) | DEC-006, CMP-006, F3 | M | F3 needs the income mismatch and CMP-006 needs mandatory referral. A new rule-set version keeps old decisions replayable. |
| 12 | ✅ Done (WI-1; branch officer role not added, see ASSUMPTIONS). Walk-in and new-customer capture (name, birth date, employer, income, obligations) with pre-fill from a simulated core customer lookup; branch officer role | INT-005, INT-002, F3 | M | F3's entry point. |
| 13 | ✅ Done (IR-1). Indicative repayment before submission, from the core quote | INT-004 | S | The quote port already exists. It is shown after approval today. |
| 14 | ✅ Done (RPT-1..RPT-4). Decision-mix and origination-funnel reports (outcome, override and reason-code counts; stage drop-off) | RPT-003, RPT-001 | S | Measures the PRD's straight-through-processing metric. The data is already stored. |
| 15 | ✅ Done (SLA-1..SLA-4, TAT-1, TAT-2, ESC-1..ESC-3; escalation alerts at twice the SLA, no reassignment). SLA timers per stage with breach flags in the queues and a turnaround report | WF-003, RPT-002 | M | Measures the PRD's "referred decision within 1 business day" metric. Needs holiday-aware business time (PLT-005). |
| 16 | ✅ Done (QR-1; no automatic round robin). Queue routing: pick, reassign, priority, round robin | WF-002 | M | Team operations. |
| 17 | ✅ Done (CM-1..CM-7; optional, no PDF or templates). Credit memo generated from the case, editable by the analyst, stored with versions | WF-008 | M | Part of F2 review in the PRD. |
| 18 | ◐ Partly done (DS-1..DS-5: the statement and its acknowledgement; templates and PDF are DOC-004). Disclosure statement generated from approved terms and acknowledged before the simulated signature; templates | CMP-002, DOC-004, SS-002 (staff side) | M | Truth in Lending requirement for the PH release. Needs a fee model (PC-002). |
| 19 | ✅ Done (AM-1; read-only matrix, set by migration). Configurable approval matrix (product, exception type, delegated levels) as data | WF-004 | M | Generalises the amount-and-grade authority already built. |
| 20 | Rule sets as published data with draft, review and publish under maker-checker, effective dates, and a draft-vs-live test harness over stored decisions (the harness ✅ done for versions in code: HX-1..HX-3, lane C batch 7) | DEC-001, DEC-003, DEC-004, PC-005, PC-006, F8 | L | Needed for F8 and the "product setup in under 2 weeks" metric. Must keep ADR 0022 replay (published versions immutable). Deferred from lane C batch 3 in favour of #26: storing rule sets as data changes ADR 0022 R4 (versions are code), every replay path and the editor screen, more than one batch. |
| 21 | Product configuration (core product reference, ranges, pricing grids, fees, form fields, document checklists) | PC-001..PC-004, PC-002 fees | L | Follows #20. Fees unblock #18. |
| 22 | Credit committee: circulation, votes, quorum, conditions, minutes | WF-010 | L | F5 and above-authority cases. Replaces today's "escalated" flag. |
| 23 | ✅ Done (NTF-1..NTF-3; email and SMS, no push; reminders CLX-003 wait for collections). Notifications through a simulated SMS/email/push port: staff alerts, borrower templates, delivery log | NTF-001..003, CLX-003 | M | Needed by WF-007 and collections. |
| 24 | Tenant ID on every record | NFR-007 | M | A Phase 1 NFR. Cheaper before more tables exist. |
| 25 | Field-level encryption of financial fields; MFA (TOTP) for staff | NFR-008, NFR-009 | M | Security NFRs not blocked by mechanics. |
| 26 | ✅ Done (MG-1..MG-4). Model registry, override and drift monitoring, prohibited-features list checked at scoring | AIS-008, AIS-009, AIS-011, AIS-012, CMP-007, CMP-008 | L | Governance around the scorecard. Meaningful only with volume. |
| 27 | ✅ Done (D-16, D-17, PR-5). PD and recommended amount from the scorecard; latency measurement | AIS-001, NFR-003 | S | Completes the AIS-001 output. |
| 28 | ✅ Done (PR-1..PR-4). Provider resilience: automatic retry with backoff, circuit breaker, bureau result cache, per-call cost counter | IH-003, IH-005, IH-006 | M | Platform hardening. |
| 29 | Secured lending: collateral register, simulated appraisal, LTV enforcement, liens and insurance, deposit holds in simulated core; home-loan product | COL-001..006, PC-009, F5 | L | Second Phase 1 wave in the PRD ("then secured lending"). |
| 30 | ✅ Done (INT-1..INT-9, OCR-1..OCR-4; batch 2: the customer captured from the draft, the File intake channel, more synthetic files). Email and file intake with simulated OCR producing drafts; OCR on captured documents; statement analysis | INT-010, DOC-002, DOC-007, F4 | L | Needs #5 first. |
| 31 | Collections: simulated core delinquency feed, buckets, strategies, collector queue, PTP, contact rules, restructuring and write-off workflows | CLX-001..005, CLX-007, CLX-008, CMP-009, F7 | L | Third Phase 1 wave in the PRD ("then collections"). |
| 32 | ◐ Partly done (EXP-1, EXP-2: CSV downloads of the three reports; portfolio, collections and the bureau file deferred to #31, regulatory extracts to a template). Remaining reports and exports: portfolio quality, collections performance, scheduled exports, regulatory extracts, bureau submission file (generated, not submitted) | RPT-004..007, CMP-003 | L | Depends on #31 and on booked-loan history. |
| 33 | Eligibility pre-check ✅ done (EL-1, EL-2, lane C batch 4); external decision engine port ✅ done (EX-1..EX-4, lane C batch 5); feature flags ✅ done (FF-1..FF-5, lane H); holiday calendar kept from a screen ✅ done (HC-1..HC-8, lane H); document upload records versioned and immutable ◐ (DV-1..DV-5, lane H; no file storage or retention); the rest open. Platform items: per-tenant theming and localisation, holiday calendars, feature flags, multi-language, eligibility pre-check API, config export/import, lead capture, document storage with retention, data-subject requests, external decision engine port | PLT-003, PLT-005, PLT-006, NFR-014, PC-007, PC-008, INT-011, DOC-006, CMP-004, DEC-008 | M each | Individually small value to the MVP exit criteria. |
| 34 | Partly built (OB-1..OB-3, DB-1..DB-4): structured request logs with a request id, GET /metrics (Prometheus text, off by default), a load-test script, Postgres session timeouts with a readable 503, and a readiness probe (`/health/ready`). Missing: tracing, dashboards and alerting, centralised log shipping, tenant-level views, a load test at 500 concurrent staff. Observability: structured logs, metrics, tracing, dashboards; load test to NFR-004 volumes | NFR-012, NFR-004, NFR-002 | M | Needed before a pilot, not before the demo. |
| 39 | (ours, added from the §1 gaps) ✅ Done (D-18..D-22, lane C batch 6) for warnings and the triggers: RS-PL-5 warning rules (shown, never referring) and the referral triggers DEC-006 names that were missing (low model confidence, missing data, policy exception). Pricing-adjustment rules deferred | DEC-002, DEC-006 | M | Completes the P1 rule types and triggers the PRD lists, in the engine, versioned. Pricing adjustments change the offer rate, the quote and booking, so they wait (with #21's fees). |

**Out of reach under the challenge mechanics (simulated only):**

| # | Item | PRD IDs | Size | Why out of reach |
|---|---|---|---|---|
| 35 | Borrower journeys: embeddable SDK, status tracker, offer acceptance, loan dashboard, repayments, statements, payoff, restructuring requests, top-ups; borrower WCAG and completion time | INT-001, SS-001..008, NFR-013 | L | Borrower mobile and web app. Staff-facing only by mechanics. |
| 36 | Reuse WhiteBank identity, SSO, and its user and role administration; per-tenant provider credentials in a vault; sandbox and live provider modes | PLT-001 (SSO part), IH-002, IH-008 (sandbox/live) | M | Real external platform and providers. User and role administration belongs to WhiteBank's identity and access module, not to the lending app. |
| 37 | Tenant-specific models from repayment outcomes; meaningful fairness testing | AIS-005, AIS-010 | L | Needs non-synthetic outcome data. |
| 38 | Operational targets: availability, RPO/RTO, data residency, third-party pentest | NFR-001, NFR-006, CMP-012, NFR-010 (pentest) | L | Real infrastructure and third parties. |
| — | Phase 2 items, not in the Phase 1 backlog | PLT-002, BKG-006, CLX-006, DEC-009, AIS-006 | — | The PRD names these Phase 1 non-goals. |

## 3. Prototype features mapped to PRD items

The team prototype is a single-page staff shell with nine roles (branch, officer, approver,
operations and supervisor, collections, risk, compliance, admin) and the screens below. The
"Repo" column says what this repo has for the same feature.

| Prototype screen or feature | What it shows | PRD items | Repo |
|---|---|---|---|
| New assisted application, card 1 Customer | Existing customer picker "from core" that pre-fills name, age, employer, income and obligations; free entry for a new customer; relationship facts | INT-005, INT-002 | Built: existing customer from simulated core, or a new customer by hand (WI-1). |
| New assisted application, card 2 Loan request | Product, purpose, amount and tenor with range hints and field errors; declared income and obligations; "indicative monthly repayment … calculated by core" | PC-002, INT-004, A-1..A-3 | Validation built (A-1..A-3). Indicative repayment at grade C pricing, calculated by simulated core (IR-1). |
| New assisted application, card 3 Documents | Government ID and payslip checklist; simulated scan or upload (type and size checks, virus-scan text); OCR income mismatch over 15% with "use verified" or "keep declared, flag for review" | DOC-001, DOC-002, DOC-003, DEC-006 (income mismatch), F3 | Partly: the income-mismatch trigger (TR-1), OCR with a mismatch flag on documents received on a case (OCR-2), and scanning the ID and payslip during walk-in capture with the two choices over 15% (WI-3, simulated OCR of synthetic documents) are built; the document checklist with upload type and size checks and the virus-scan text are not. |
| New assisted application, Consent card | Three consents (credit bureau check, data processing under the Data Privacy Act, terms and conditions v3.2); submit refused unless all three are ticked | INT-006, CMP-001 | Not built (#2). |
| New assisted application, submit guard | Refuses when the same name already has an open application for the same product ("already has an open … application") | INT-007 | Not built (#3). |
| New assisted application, Save draft | Draft "resumable for 30 days from any channel"; resume from the case | INT-003 | Draft save and edit built (A-4); 30-day expiry built (W-2). |
| Case view: stage bar, decision summary, policy rule results, bureau card, relationship card, checks table, bank statement analysis, documents with versions, activity history, masked Gov ID with Reveal, config version | The unified case | WF-006, WF-011, DOC-006, DOC-007, CMP-004 | Decision summary, rule results, history and masked ID built. Documents (DC-1..DC-3) and the bank statement analysis (OCR-1, Extracted data card) built. No bureau, relationship or checks cards, document versions or Reveal. |
| Case view, Decision record button | Stored inputs and versions | NFR-011, AIS-001 | Built, with reproduce (F1-2). |
| Case actions: Request information, Recommend decision, Credit memo, Reassign, Withdraw (reasons include "Duplicate application"), Resume draft | Review tools | WF-007, WF-008, WF-002, WF-012, INT-003 | Recommend built (F2-3..F2-5). Withdraw built (W-1). Request information built (DC-1). Credit memo built (CM-1..CM-4, a card on the case page rather than an action). Others not built (#16). |
| Approval panel: recommendation, override above or below threshold, authority line, Approve, Return, Decline | Approver | §7.4, WF-004, WF-005 | Built (F2-5, R-6, R-8). |
| Work queues (Mine, Team, Unassigned with Pick), SLA watch, KPIs | Queues | WF-002, WF-003 | Role queue, Mine/Team/Unassigned, Pick, Reassign and priority built (QR-1). SLA column with Past SLA and At risk built (SLA-1); no separate SLA watch screen. |
| Approvals, Credit committee | Approver and committee lists | WF-004, WF-010 | Approvals queue built. Committee not built (#22). |
| All applications (in progress, closed, all; channel column) | Case list | WF-001, RPT-001 | List built. No channels. |
| Email and file intake | Bundle or spreadsheet upload, OCR drafts | INT-010, F4 | Built, simulated (INT-1..INT-5): `/intake` with upload dialogs, the drafts table with extraction flags, and the review dialog (create the application draft or discard). |
| Documents and signing | Templates and e-signature with certificate | DOC-004, DOC-005, CMP-002 | Simulated signature, with the disclosure statement shown and acknowledged before it (DS-1..DS-5); no templates or certificate. |
| Booking (maker, then supervisor check with "different user" guard, idempotency key), Disbursements | Booking | BKG-001..004, WF-005 | Built (F1-4, B-1..B-6, R-5, pre-booking checklist BK-1). Split and third-party disbursement not built. |
| Booking exceptions with retry and a "Reconciliation · today" panel | Exceptions | BKG-005 | Built (REC-1..REC-7): exceptions list and a reconciliation panel with a run history. |
| Collateral register, collateral detail, Deposit holds | Secured lending | COL-001..006, PC-009 | Not built (#29). |
| Delinquency overview, Collector queue, Restructuring, Write-off and recovery, Agency assignment (P2) | Collections | CLX-001..008 | Not built (#31). |
| Reports: Origination funnel, Turnaround and SLA, Decisioning dashboard, Portfolio quality, Collections performance, Scheduled reports, Regulatory extracts | Reports | RPT-001..007, CMP-003 | Origination funnel, Decisioning dashboard and Turnaround and SLA built (RPT-1..RPT-4, TAT-1), each with a CSV download (EXP-1). Portfolio and collections reports wait for #31; scheduled reports and regulatory extracts not built. |
| Compliance: Audit log (searchable, tamper-evident) | Audit | PLT-004, CMP-010 | Built (AUD-1..AUD-8): `/audit` with filters and chain verification, for compliance and admin. |
| Compliance: Consent records | Consent register | CMP-001 | Not built (#2). |
| Compliance: AML escalations (mark reviewed and export) | AML | CMP-005, F6 | Built without export (CMP-1..CMP-5): list and detail, acknowledge, close with outcome and notes. |
| Compliance: Related-party lending, Segregation of duties, Data subject requests, Model governance, Fair collection oversight | Compliance views | CMP-006, CMP-011, CMP-004, CMP-008, CMP-009 | Segregation of duties built (SD-1..SD-5: completed pairs, self-approvals that got through; refused attempts are not recorded). Others not built. |
| Configuration: Products, Workflows, Approval matrix (L1/L2/L3 and override threshold), Documents and templates, Notifications, Collection strategies | Config | PC-*, WF-001, WF-003, WF-004, DOC-004, NTF-*, CLX-002 | Approval matrix built, read-only (AM-1). The rest not built (#20, #21); notification templates are code (#23 built the notifications, not their configuration). |
| Configuration: Decisioning (rules, bands, triggers, draft, submit for review, approve and publish by a different user, pipeline) | Rules | DEC-001..006, PC-005, F8 | Engine built in code. No editor or maker-checker publish (#20). |
| Configuration: AI models (registry, features, prohibited features, shadow, monitoring, fairness, overrides, automation per product, kill switch, pooled P2) | Models | AIS-007..012, §7.5 | Automation per product and kill switch built as the Automation controls screen (#10, with maker-checker). Registry, monitoring and the rest not built (#26). |
| Configuration: Integrations, API access, Users and roles (SSO, MFA), Tenant settings and modules | Admin | IH-002, IH-008, PLT-001, PLT-006 | Simulation controls only (`/simulation`). Users and roles (SSO, MFA) is out of reach: it is owned by WhiteBank's identity and access module (PLT-001). The rest is not built or out of reach. |
| Prototype's own "simulation" panel per case | Failure toggles | IH-007, IH-008 | Built as the admin Simulated services page (B-5, B-7). |

## 4. Where the PRD and the build differ

These are deliberate, documented choices, listed so nobody mistakes them for coverage.

1. **The PRD makes borrowers the actors in F1 and F2; the build uses staff.** In the PRD, the
   borrower applies, consents, accepts and signs in the WhiteBank app. In the build, a loan
   officer captures the application, and loan operations simulates the borrower's acceptance
   and e-signature (ASSUMPTIONS "Journey simplifications"). This follows the staff-only
   mechanics. It is not the PRD flow.
2. **No consent before the bureau pull.** INT-006 and AIS-002 make consent a precondition, but
   the build pulls the bureau on submission with no consent record.
3. **An outage referral was a dead end** (resolved by B-10: the officer re-decides once the provider answers).
