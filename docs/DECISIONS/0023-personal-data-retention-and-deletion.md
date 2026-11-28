# ADR 0023 — Personal data retention and deletion (proposal)

## Status
Proposed (29 Nov 2026). Not built. Needs a decision by WhiteBank's Data Protection Officer
and Compliance before any code.

## Context
PRD CMP-004 asks for "configurable retention and deletion per data category". The lending
records that hold applicant personal data are not all ordinary tables:

- `applicant`, `consent_record`, `loan_case`, `case_document`, `notification_delivery`,
  `intake_draft`, `document_extraction`: rows that could be updated or deleted.
- `decision_record` is insert-only (ADR 0022): its input snapshot holds the applicant's name,
  birth date, income and bureau figures, so the decision can be reproduced.
- `activity_event` is insert-only (one history per state change, non-negotiable 5).
- The free-text `summary` (and `details`) of `activity_event` and `audit_event` entries can
  name the applicant or quote figures (e.g. a booking's amounts, a document's file name): a
  retention design has to treat them as personal data too, not only the structured columns.
- `audit_event` is insert-only and hash-chained (PLT-004, CMP-010): every entry's hash covers
  the previous one, so changing or removing an entry breaks verification. Entries carry case
  references and, for some actions, applicant ids.

Philippine rules pull both ways. The Data Privacy Act (RA 10173) keeps personal data only as
long as the purpose needs it; bank record-keeping (BSP, the AMLA's five-year rule for
transaction and identification records) and credit reporting require credit records to be
kept for years after a loan closes. A declined or withdrawn application has a much weaker
case for long retention than a booked loan.

## Options

### A. Per-applicant key destruction (crypto-shredding)
Encrypt every personal field with a key per applicant (held in a key store, never in the
lending database). Deleting an applicant's data means destroying their key; the rows, the
decision snapshots and the audit chain stay intact, but the personal fields can no longer be
read.
- Keeps the insert-only and hash-chain guarantees: no row changes.
- Reproducing a decision after deletion is no longer possible for that applicant (the
  snapshot cannot be read), which must be accepted as the point of deletion.
- Needs: a key store (a simulated one here, a KMS in production), field-level encryption in
  every entity holding personal data, re-encryption on key rotation, and search on encrypted
  fields (name search would need a blind index).
- Large change touching most tables and the seed.

### B. Retention exemption for credit records, deletion only where no exemption applies
Classify data categories with a retention period and a legal basis. Booked loans (and the
applications behind them) are kept for the regulatory period and then archived out of the
system; declined, withdrawn and expired applications past their (shorter) period have their
ordinary-table personal fields replaced by a tombstone, and their insert-only snapshots are
kept only under the documented exemption, or redacted by a controlled, logged maintenance
procedure that the audit chain records as a new entry (not by editing old ones).
- Small to build: a retention policy table, a sweep like the expiry sweep, a tombstone.
- Leaves personal data in insert-only snapshots for the exemption period, which the DPO must
  accept and document.
- Redacting a snapshot weakens decision reproducibility for that case.

### C. Do nothing in lending; rely on core banking's retention
Rejected: lending holds its own copies (snapshots, intake drafts, messages), so core's
retention does not cover them.

## Proposal
B now, A later if the DPO requires deletion inside the regulatory period:
1. A retention policy per data category (application declined/withdrawn/expired, booked
   loan, intake draft, borrower messages), with period and legal basis, changed by an
   administrator under maker-checker like the automation controls.
2. A retention sweep (API timer, like the expiry sweep) that tombstones the ordinary-table
   personal fields of records past their period, one case per transaction with an activity
   event and an audit entry, never touching insert-only rows.
3. Insert-only snapshots and the audit chain are kept under a documented exemption; the
   access file (CMP-004, DSR-1) continues to list what is kept.
4. Revisit A when a key store exists (it is also what production secrets need).

## Consequences
- Until this is decided, nothing is deleted: synthetic data only, so no real exposure.
- Correction requests (deferred, see ASSUMPTIONS) interact with retention: a corrected
  identity field changes who matches whom (WI-2), so both need the same identity design.
