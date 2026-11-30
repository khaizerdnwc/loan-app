# Roadmap: what is not built yet, why, and how to build it

This explains the gaps listed in `docs/PRD-COVERAGE.md` (47 built, 39 partly built, 53 not
built, of the PRD's 139 requirement IDs). For each kind of gap it says what is blocking it, what
would unblock it, and the steps to build it. The numbers in brackets, like #20, are the
backlog items in PRD-COVERAGE §2.

The MVP the challenge asks for is complete and tested (`docs/ACCEPTANCE.md`). Everything here
is the rest of the PRD.

## 1. The five kinds of blocker

### 1.1 No borrower app

The PRD describes two kinds of user: **bank staff**, who use a back-office workspace, and
**borrowers**, the customers who apply for loans. Borrowers would use WhiteBank's mobile app
(iPhone and Android) and its customer website. That is where they apply, track their
application, accept an offer, see their loan and pay it.

The challenge allowed only a staff-facing web app, so this repo has no borrower app at all,
mobile or web. Where a flow needs the borrower, staff simulate their step instead. For
example, loan operations clicks "borrower signs" in place of the borrower accepting on their
phone.

Affected: INT-001, INT-003 (borrower channels), INT-004 (borrower calculator), NTF-001
(push), NFR-002, NFR-013, SS-001 to SS-008.

**What unblocks it:** a decision by the bank on how borrowers reach the service. Either it is
embedded in WhiteBank's existing mobile and web apps (the PRD's INT-001, an SDK or embedded
screens), or it is a new borrower web app. The bank's app team would also need to be
involved.

### 1.2 Synthetic files only

"Synthetic" means fake data made up for testing. The challenge forbids real customer data.
The document features (scanning an ID, uploading a payslip, reading a bank statement) work
on a fixed set of **made-up sample documents** that ship with the repo. Uploading a file is
simulated: the screen picks a sample, and the simulated scanner returns the details already
stored for that sample.

Two different things are missing here, and only one of them is blocked:

- **Real file upload and storage is not blocked.** Accepting a real file from the browser,
  checking its type and size, scanning it for viruses, storing it once with a content hash,
  and keeping each version can all be built now. They can be tested with synthetic PDFs and
  images. Affected: DOC-001, DOC-006, INT-010 (the upload part).
- **Reading real documents needs a real OCR provider.** Extracting a name or an income figure
  from a real scan needs a document-reading service. That is section 1.3.

### 1.3 Needs a real external provider

Every outside service is behind an interface (a "port") in `packages/contracts/src`, with a
simulated version in `apps/api/src/adapters/simulated/`. The challenge forbids calling real
providers, so only the simulated versions exist.

To unblock one, the bank needs a **signed contract with the provider**, **test (sandbox)
credentials**, and the provider's **API documentation**. A developer then writes a real
adapter that implements the same port and binds it in place of the simulator (one line in
`simulated-providers.module.ts`). The lending code does not change. The conformance suite
(`apps/api/test/simulators.e2e-spec.ts`) drives the simulators through their failure-mode
switch; a real provider has no such switch, so the suite would need extending to run against
a real adapter, with failures induced in the provider's sandbox.

| Service | Port | Example of a real provider (illustrative) | PRD IDs it unblocks |
|---|---|---|---|
| Credit bureau | `credit-bureau.port.ts` | A credit bureau accredited by the Credit Information Corporation (CIC) | AIS-002 (with core data), CMP-003 |
| Sanctions and AML screening | `kyc-aml.port.ts` | A screening vendor carrying UN, OFAC and AMLC lists | CMP-005 (real lists, export to the AML system) |
| E-signature | `e-signature.port.ts` | A commercial e-signature service that issues an audit certificate | DOC-005 |
| Document reading (OCR) | `document-extraction.port.ts` | A cloud document-OCR service | INT-010, DOC-002 on real files |
| Core banking | `core-banking.port.ts`, `customer-lookup.port.ts` | WhiteBank's own core banking system | AIS-002 (balances, inflows, repayment history) |
| Disbursement | `disbursement.port.ts` | WhiteBank's payments rails | BKG-003 (third-party and split payouts) |
| SMS, email, push | `notifications.port.ts` | An SMS gateway and an email service; push needs the borrower app | NTF-001 |
| Staff sign-in (SSO), with user and role administration | none yet | WhiteBank's identity provider (OIDC or SAML) and its identity and access module | PLT-001 |
| Secrets vault | none yet | A managed secrets vault | IH-002 |
| Sandbox and live provider modes | `ProviderMode` in `packages/core` | Any of the above, once one is real | IH-008 (simulated output is already labelled) |

Live use of a real provider also needs the bank's security review. CMP-003 (the bureau
submission file) needs both a real bureau and the collections work in §1.5.

### 1.4 Needs real infrastructure or real data

- **Deploy access** (NFR-015) is the one item the challenge expects. It is waiting on the
  environment the organisers issue; `docs/DEPLOY.md` is ready.
- **Operations targets** (NFR-001 availability, NFR-006 recovery point and time, CMP-012 data
  residency, the NFR-010 pentest) need production hosting and third parties.
- **Load and volume** (AIS-001, NFR-003, NFR-004): the load script exists
  (`scripts/load/applications.mjs`), but proving 10,000 applications a day and 500 staff needs
  a production-sized environment.
- **Real outcome data** (AIS-005, AIS-007, AIS-010, CMP-007): calibrating a default
  probability, training bank-specific models or testing fairness needs real repayment history.
  On synthetic personas the results would mean nothing.

### 1.5 "Waiting on" another item

"Waiting on #20" means the requirement is a piece of a larger feature that has not been
built. Building that feature first finishes it. It is a build-order dependency, not an
outside blocker. For example, DEC-006 asks for referral triggers that can be **configured**.
Every trigger is built, but changing one today means a code change, because rule sets are
code. Once #20 stores rule sets as data with an editor, triggers become configurable, and
DEC-006 is done with no extra work.

| Waiting on | What that item is | PRD IDs it finishes or advances |
|---|---|---|
| #20 Rule-set editor | Rule sets stored as data, edited on screen, published under maker-checker with effective dates (its draft-versus-live harness, DEC-004, is already built) | Finishes DEC-001, DEC-003, DEC-006, PC-005, PC-006 |
| #21 Product configuration | Products, amount and tenor ranges, pricing grids, fees, form fields and document checklists set on screen | Finishes PC-001, PC-002, PC-003, PC-004, PC-007 |
| #39 Pricing adjustments, after #21's fees | Rules that change the offer rate; they touch the quote and booking (ADR 0019, 0020) | Finishes DEC-002 and WF-009 (counter-offer on pricing) |
| Configurable stages, with #21 | The case stages set per product instead of one fixed transition table | Finishes WF-001 (not in the backlog yet) |
| #22 Credit committee | Circulating a case to a committee, votes, quorum, conditions, minutes | Finishes WF-010 |
| #25 Security hardening | Field-level encryption of financial data; two-step sign-in (MFA) for staff | Advances NFR-008 (TLS and the vault stay deployment concerns) and NFR-009 (branch and product access attributes remain) |
| #29 Secured lending | Collateral, appraisal, loan-to-value, liens, insurance, deposit holds; a home-loan product | COL-001 to COL-006, PC-009 |
| #31 Collections | A daily arrears feed from core, buckets, collector queues, promises to pay, restructuring, write-off | CLX-001 to CLX-005, CLX-007, CLX-008, CMP-009, CMP-003, RPT-004, RPT-005 |

### 1.6 Not blocked, only deferred

Buildable today with simulated services and synthetic data. They were left out because the
challenge's required capabilities came first.

NFR-007 tenant ID (#24) · DOC-004 document templates and PDFs · CMP-001 revocable consents ·
INT-011 lead capture · NFR-014 more languages and currencies · BKG-003 split payouts (with the
simulated rails) · CMP-008 and AIS-008 model validation and sign-off · RPT-006 scheduled
exports · WF-006 full bureau report and notes · NFR-012 tracing and dashboards · AIS-009
segment and feature drift monitoring with alerts (grade drift is built) · WF-002 and PLT-003
branch, product and tenant variants.

No further work is planned for NFR-016 (API-first modular services): the code is modular
packages with enforced dependency direction in one API process, on purpose; splitting it into
separate services would add operational cost with no gain at this scale.

Two items are deferred for a stated reason. IH-004 (raw provider logs) clashes with "no
applicant data in logs", so it needs a masking design first. RPT-007 (regulatory extracts)
waits for the bank to name the regulator's template. One decision belongs to the bank:
retention and deletion (CMP-004) waits on the DPO and legal team (ADR 0023).

From the UI refresh (ADR 0024, frontend only): period-over-period change on KPI cards (needs a
prior-period figure from the API); the audit log's filters kept in the URL like the other list
screens (UX-8 leaves them as a server-side form applied by its Search button); StatCard figures sized by the card's own width with container queries (`@container`), replacing the length heuristic (`STAT_LONG_VALUE`) R6 uses.

Phase 2 items, which the PRD itself puts outside Phase 1: PLT-002, BKG-006, CLX-006,
DEC-009, AIS-006.

## 2. Next steps: build order

The order follows the PRD's own Phase 1 sequence: finish personal loans, then secured
lending, then collections. Within that, the cheaper and more foundational items go first.
Every step goes through the usual loop: acceptance criteria in `docs/ACCEPTANCE.md`, tests,
role reviewers, stamp, commit and the verify gate. Sizes: S is about a day, M a few days,
L a week or more.

### Step 0: before submission (the challenge)

1. Deploy once environment access arrives (NFR-015), following `docs/DEPLOY.md`.

### Step 1: foundations (do first, because they get more expensive later)

| # | Item | Size | How |
|---|---|---|---|
| 1 | Tenant ID on every record (#24, NFR-007) | M | One migration adding `tenant_id` to every table, with a default for WhiteBank. Set it from the session in the transaction runner, filter every repository query by it, and add a house check that fails when a new table has no `tenant_id`. |
| 2 | Field-level encryption and staff MFA (#25, NFR-008, NFR-009) | M | Encrypt income, obligations and account numbers in the application layer with a key from the environment (a vault later). Add TOTP enrolment and a second step at sign-in, with the seeded test accounts pre-enrolled or exempt in development. |
| 3 | Real file upload and storage (DOC-001, DOC-006) | M | Upload endpoint with type and size checks, a virus scan (an open-source scanner in a container), object storage with a content hash, and a version row per upload. Keep the simulated OCR. |

### Step 2: finish personal loans

| # | Item | Size | How |
|---|---|---|---|
| 4 | Document templates and PDFs (DOC-004) | S–M | Render the disclosure statement, loan agreement and credit memo from versioned templates to PDF. Store each PDF with its hash and link it to the e-signature envelope. |
| 5 | Rule-set editor (#20) | L | Store rule sets as immutable published rows: draft, review by a second person, publish with an effective date. Replay reads the stored version, so ADR 0022 needs an update. Reuse the existing harness for draft-versus-live. |
| 6 | Product configuration (#21), then pricing adjustments (#39) | L | Products, ranges, pricing grids and fees as published data under the same maker-checker as #5. Fees then flow into the disclosure statement; pricing-adjustment rules (DEC-002) and pricing counter-offers (WF-009) follow, since they change the quote and booking. Stages per product (WF-001) can be configured in the same work. |
| 7 | Credit committee (#22) | L | A committee stage after approval for above-authority cases: members, votes, quorum, conditions that feed the pre-booking checklist, and minutes. Replaces the "escalated" flag. |
| 8 | Smaller deferred items | S each | Revocable consents (CMP-001), scheduled CSV exports (RPT-006), case notes and the full bureau report (WF-006), split disbursement on the simulated rails (BKG-003), model validation sign-off (CMP-008, AIS-008). |

### Step 3: secured lending (#29)

| # | Item | Size | How |
|---|---|---|---|
| 9 | Collateral and home loans | L | A home-loan product (needs #21), collateral register, a simulated appraisal port, loan-to-value checks in the engine, liens and insurance with expiry alerts, and deposit holds in simulated core. Completes flow F5 with #7. |

### Step 4: collections (#31)

| # | Item | Size | How |
|---|---|---|---|
| 10 | Collections module | L | A simulated daily arrears feed from core, delinquency buckets, strategies, collector queues with contact logs and promises to pay, contact rules, restructuring and write-off under approval. Completes flow F7. |
| 11 | Reports that need repayment data | M | Portfolio quality (RPT-004), collections performance (RPT-005) and the bureau submission file, generated but not submitted (CMP-003). |

### Step 5: when the bank provides real services

| # | Item | What the bank provides first |
|---|---|---|
| 12 | Real adapters, one per provider (section 1.3) | Contract, sandbox credentials, API documentation, security review |
| 13 | Staff SSO (PLT-001) | Access to WhiteBank's identity provider |
| 14 | Borrower channels (section 1.1) | A decision on embedded journeys or a new borrower app, and the app team |
| 15 | Production operations (section 1.4) | Production hosting, a recovery plan, a pentest vendor |
| 16 | Models on real data (AIS-005, AIS-010) | Repayment history with the right consents |
