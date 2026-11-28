# security lessons — log

Full narratives, newest first. **Not loaded** by any skill or agent: the loaded, path-tagged
one-liners are in `lessons.md`. Read one entry with `pnpm lessons show <id>`, or every entry a
rule enforces with `pnpm lessons show house/<rule>`. A `Gate:` line means a machine enforces it.

## security-20261129-typeorm-logs-query-parameters

Gate: house/no-typeorm-query-logging

The shared `dataSourceOptions` had `logging: ["error"]`. TypeORM then prints every failed query
to stdout as `query failed: <SQL> -- PARAMETERS: [...]`, so a unique violation on an applicant
write puts the applicant's name and identifiers in the log (AGENTS.md §2.8). It surfaced when the
database session timeouts landed (lane H): a lock timeout printed the case query and its
parameters, and timeouts make failed queries a normal event. The problem filter already logs one
redacted line per unexpected database error (class, SQLSTATE, message with quoted values
removed), so TypeORM's own logging added only the leak. Fix: `logging: false` everywhere (the
API's pool, the migrate and seed scripts, the test harness all share the options), and the
database CLIs log the same redacted line. `maxQueryExecutionTime` would log slow queries with
their parameters the same way, so the rule forbids it too. Test: DL-1 forces a unique violation
with a distinctive synthetic name and asserts the captured output holds neither it nor any
`PARAMETERS`.

## security-20261129-borrower-output-allowlists-actions

When a file or message goes to the data subject (the CMP-004 access file, borrower notices),
choose which case events it includes from an explicit list of borrower-safe action codes.
Do not include everything except a known-sensitive prefix, and drop an action the list does
not know instead of printing its raw code. Why: lane B's data access export filtered history
with `isAmlEvent` (`AML_*` or `PRE_DISBURSEMENT_*`) and fell back to the raw action code when
no label existed. A future AML or screening action named differently (`SCREENING_HOLD`,
`SANCTIONS_RECHECK`) would reach the borrower: tipping-off, with nothing to stop it. Not
lint-shaped: whether an action is borrower-safe is a judgement. Nearest gate: a unit test
that every action code written anywhere (or every key of `AUDIT_ACTION_LABEL`) is classified
borrower-visible or hidden, so an unclassified new action fails the test.

## security-20261128-compliance-findings-stay-out-of-case-history

Before a Compliance action writes free text or match details into `ActivityService.record`
`details`, decide who reads `/cases/:id/activity`: every role that can view the case (loan
officer, approver, loan operations) gets `details` verbatim. Why: lane B #6 closed AML
escalations with `details: { notes }` and opened pre-disbursement ones with `matchedList`, so
Compliance's investigation notes ("Name, birth date and ID match the list entry") and the list
name reached the front-line staff who talk to the borrower: a need-to-know and tipping-off
exposure. The audit log is the right home for the full record (Compliance reads it); the case
history needs only "an AML review is open / closed, booking held / released". Not lint-shaped:
which fields are sensitive is a judgement. Nearest gate: an integration test that closes an
escalation with notes and asserts `/cases/:id/activity` as a loan officer carries no `notes`
or `matchedList`.

## security-20261127-precondition-rechecked-under-the-lock

When a service checks a precondition before calling a provider outside the transaction (the
consent gate before the bureau pull in `submit`), re-check it inside the transaction after
`lockOrFail`, or make every writer of that precondition bump the case `version` the optimistic
check already compares. Why: C-1 read the latest consent before `gatherInputs` and then only
compared `c.version` under the lock; a consent-only `PATCH /cases/:id` inserts a consent record
without touching the case row, so a withdrawal that lands between the check and the commit
leaves a decision recorded on a case whose latest consent says no. Nearest gate: an integration
test that withdraws consent between the gate and the commit (a paused bureau simulator, or a
spy on `gatherInputs`) and asserts 400 or 409 and no decision record.

## security-20261127-validate-nested-declares-its-shape

Gate: house/require-shape-with-validate-nested

`@ValidateNested()` accepts an array as readily as one object (class-validator walks each
element), and without `@Type(() => X)` the nested body is never built into the DTO class, so
its whitelist has nothing to check. C-1 added the first nested DTO (`consent`) with `@Type` but
no `@IsObject()`: `consent: []` passed the pipe and reached the service as an array. It failed
closed only because the service compared `termsVersion`; the next nested field may not have a
service-side check. The rule requires `@Type` and `@IsObject()` or `@IsArray()` on the property.

## security-20261127-re-entry-clears-earlier-actors

Gate: test: apps/api/test/booking-and-failures.e2e-spec.ts ("re-deciding after a recommendation, a return and recovery clears the earlier actors")

When a transition lets a case leave a state it may have re-entered (REVIEW after RETURN), and
the new outcome is not made by a person (an automated decision), clear the actor fields an
earlier pass set (`approvedBy`, `recommendedBy`, `recommendation`, `isOverride`) or the view
names someone as the approver of a loan they never approved. Why: the PRD NFR-005 re-decide
(`POST /cases/:id/redecide`) copies `submit`, which runs from DRAFT where those fields are
always null. From REVIEW they are not: an ungraded outage case can be recommended, then
returned by an approver (`returnToReview` sets `approvedBy` to that approver); re-deciding it
to AUTO_APPROVE then shows `approved.by` = the approver who returned it, alongside a stale
recommendation, and keeps the case in that approver's list. In a segregation-of-duties record,
"who approved" must be exactly the person who did. The previous values belong in the
activity event's details, not on the case. Nearest gate: an integration test that recommends,
returns and re-decides an outage case and asserts `approved.by` is null and `recommendation`
is null.

## security-20261127-gitleaks-allowlist-literal-must-be-anchored

When `.gitleaks.toml` allowlists one published, non-secret value, write the regex anchored
(`'''^Password123!$'''`), not as a bare literal. Why: M9c published one shared test password
and allowlisted it as `'''Password123!'''`. Gitleaks' allowlist `regexes` match against the
extracted secret by default and are unanchored, so the entry also waives any real secret that
merely contains the string (`Password123!prod`, `xPassword123!y`), which is wider than "exactly
that value". The pre-existing `(your-secret-here|changeme|example|placeholder|dummy)` entry has
the same hole at a larger scale. Not made a house check yet: whether the anchored form still
matches depends on what each default detector captures as the secret (quotes, backticks),
which only a gitleaks run can confirm, and review tooling cannot run gitleaks. Nearest gate: a
`check:gitleaks-allowlist-anchored` once the security stage has confirmed the anchored forms
pass.

## security-20261127-throttle-key-needs-a-per-source-cap

When a throttler tracker folds a client-chosen value (username, email, case id) into the key,
keep a second limit keyed on the source address alone for the same route. Why: M9b keyed
`POST /auth/sign-in` on `address|username` so one account's typos would not lock out the
office behind the shared backoffice proxy address. With `@Throttle({ default: … })` overriding
the only throttler, that left no per-source bound at all: rotating the username gives a fresh
bucket every request, so one caller can drive unlimited password-spraying attempts across the
public persona list and unlimited scrypt computations (16 MiB, libuv threadpool) for unknown
usernames. The fix is a second named throttler (e.g. `signInSource`) keyed on the address with
a generous office-wide cap, alongside the per-username one. The test is a loop of distinct
usernames from one address that must eventually get 429.

## security-20261128-disbursement-account-from-system-of-record

- Lane A #12 let a loan officer type a new-to-bank walk-in's WhiteBank account, checked only by pattern.
- The BKG-001 checklist item tests the same pattern and reads "the applicant's own … account on record", so a loan could be disbursed into any customer's account, with the checker shown a green item.
- An account is "verified" only when it comes from the system of record (core's customer file).
- Not lint-shaped: it depends on where a value came from, across files.
- Nearest gate: an e2e test that captures a walk-in with a seeded customer's account and asserts a 400, or a 409 at booking.

## security-20261128-delegated-decline-needs-every-provider

- Lane C batch 5 (DEC-008) added an "instead" role: the external engine's outcome replaces the score and credit rules.
- `applyExternal` gates an external APPROVE on `bankControls`, which include screening or fraud not answering. An external DECLINE skips that gate and returns AUTO_DECLINE even when the bureau, screening or fraud check was UNAVAILABLE.
- With the bureau down the engine is sent `bureauScore: null`. The simulated client policy refers on a null score, so every test passed. A real client engine that declines on a missing score would auto-decline because of the bank's own outage, which breaks NFR-005 (non-negotiable 7).
- Rule: any outcome produced by delegating the decision away from the built-in engine must check that every provider input was answered before it declines; otherwise it refers.
- Not lint-shaped: it depends on how outcomes combine inside the engine.
- Nearest gate: an rs-pl-4 unit case per provider (bureau, screening, fraud) set UNAVAILABLE, with INSTEAD and an external DECLINE, expecting REFER.
## security-20261129-verified-figure-from-the-applicants-own-document

- Lane D batch 4 (counter scans, PRD F3) let `POST /applicants` take its verified `monthlyIncome` from any unused payslip scan by the same officer.
- The payslip reading names its employee (`fullName`), but nothing compared that name with the applicant's identity, whether it came from the ID scan or was typed.
- So Paulo Esguerra's ID scan plus Liza Navarro's ₱64,000 payslip captured Paulo with ₱64,000 recorded as verified income. The payslip's employer was also ignored in favour of the typed employer.
- Ownership and single-use checks on the scan prove who scanned it, not whose document it is.
- The rule: a document becomes "verified" evidence for an applicant only when its subject matches that applicant (name as compared by `normaliseName`). Where the name is unread, refuse it.
- Not lint-shaped: it depends on data relationships across stored rows.
- Nearest gate: an e2e test that pairs one person's ID scan with another's payslip and asserts a 400 on `payslipScanId` with no new rows.

## security-20261128-staff-completes-never-overrides-extracted-identity

- Lane D #30 let the confirm request's `governmentIdLast4` win over the ID digits OCR read (`typedId ?? draft.governmentIdLast4`). The field was meant for drafts where OCR could not read the ID.
- In batch 1 this only changed which existing record matched. Batch 2 captures a new applicant from the draft on a miss. An officer could then type other digits, miss the real customer, and capture a second "person" with the file's name and birth date but an ID the file never showed. With a customer number, they could also attach a core customer whose ID the file contradicts.
- The rule: a field the officer completes is accepted only where the extracted value is null. Otherwise refuse it (400), or ignore it.
- Not lint-shaped: it depends on how the request field relates to stored draft data.
- Nearest gate: an e2e test that confirms a draft with a read ID while sending other digits (with `newCustomer`, then with a customer number), and asserts a 400 and no applicant, case or audit row.

## security-20261128-registry-lookup-own-key-only

- DEC-004 (lane C) accepts `candidate` and `baseline` from the request body: strings of 1 to 20 characters, with no pattern.
- `GovernanceService.harness` checks them with `!RULE_SETS[v]`, and `ruleSet()` (rule-sets.ts) and `scorecard()` (scorecards.ts) use the same truthiness test.
- `RULE_SETS` is a plain object literal. So `"constructor"`, `"__proto__"`, `"toString"` and `"hasOwnProperty"` find inherited members, pass as "known", and reach `runHarness` with a function or `Object.prototype` as the rule set.
- What happens then: every row comes back "not comparable", the run answers 200, and an audit entry names a rule set that does not exist.
- No data leaks and no control is bypassed. But the registry is the thing that decides which policy a decision runs under, so it must not accept names it does not hold.
- Fix: `Object.hasOwn(RULE_SETS, v)` in `ruleSet()` and `scorecard()`, and callers use those functions; or a `Map`, or a null-prototype object. A DTO pattern such as `^RS-[A-Z]+-\d+$` adds a second guard.
- Nearest gate: a house rule against computed `RULE_SETS[...]` / `SCORECARDS[...]` access with a non-literal key outside a function guarded by `Object.hasOwn`, plus an e2e case where `candidate: "constructor"` gets 400.

## security-20261128-caught-engine-message-not-in-response

- DEC-004 round 2 wrapped each harness replay in try/catch. It returns `err.message` as the snapshot's `notComparable.reason`, next to its case reference, and the comment says engine messages "never" carry applicant data.
- Several do carry it:
  - scorecards.ts `band()` (`no band for ${value}`: bureau score or employment months);
  - `no utilisation band for ${bureau.utilisationPct}`;
  - `no delinquency band for ${bureau.delinquencies12m}`;
  - ratio.ts (`"${ratio}"`);
  - core `MoneyError` (`"${input}" is not an amount`: income, obligations, amount).
- The harness is open to administrators, who cannot view cases (`canView` → false). So any of these, if reached, hands an admin one applicant's figure tied to a case reference.
- With well-formed snapshots they are unreachable today. That makes it latent, not live, and the comment's guarantee rests on nobody adding an interpolated throw.
- Rule: map caught errors to a fixed vocabulary (e.g. "the engine refused this snapshot under RS-PL-5"). Keep the raw message out of the response; if it is needed, log a data-free summary.
- Not lint-shaped in general: whether a message carries data depends on the throw sites, across files.
- Nearest gate: a unit test that feeds a snapshot hitting a band error and asserts the reason is from the fixed list and contains no digits from the inputs.
