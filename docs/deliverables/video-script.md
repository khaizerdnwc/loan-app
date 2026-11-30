# Demo video script (at most 10 minutes)

Draft for the author to review and own. Each step follows a browser journey that passes in
the repo, so what is shown on screen matches the tests:

- F1 follows `apps/backoffice/e2e/f1.spec.ts`;
- F2 and the authority refusal follow `apps/backoffice/e2e/f2.spec.ts`;
- the two failures follow `apps/backoffice/e2e/failures.spec.ts`.

The on-screen labels below are the ones those tests click and check.

**Setup before recording.** Run
`pnpm db:up && pnpm db:migrate && pnpm db:seed && pnpm dev` on a fresh database, then open
http://localhost:3100. Every account uses the password `Password123!`. These are published
test credentials for synthetic data [docs/TEST-ACCOUNTS.md]. All simulated services should
be in OK mode. To sign in as each persona, use "Sign out" and then the sign-in form. Total
running time is about 9:30.

| Time | Screen and action | Say |
|---|---|---|
| 0:00–0:30 | Title card, then the sign-in page | "WhiteBank Lending: a personal loan from application to disbursement, for bank staff. Every applicant is synthetic and every outside service is simulated. All the rules are enforced by the API; the screen only shows what the API allows." |

## F1: Maria, approved automatically and disbursed (0:30–2:45)

| Time | Screen and action | Say |
|---|---|---|
| 0:30 | Sign in as `paolo` (loan officer). Go to New application. Choose Maria Santos, amount 150000, tenor 24, purpose "Home improvement". Tick "Credit bureau check" and "Data processing under the Data Privacy Act". | "Paolo captures Maria's loan: ₱150,000 over 24 months. The bureau is not called until consent is recorded." |
| 1:00 | Click "Submit for decision", then confirm. The case page shows "Auto-approved.", score 742, grade A. | "The engine runs knockouts, then the scorecard and the bands. Maria scores 742, grade A, so she is approved without a person." |
| 1:20 | Click "Decision record", then "Reproduce". It shows "Match". Close. | "Every decision stores its inputs, the rule-set and scorecard versions, and every rule's result. Reproduce replays them and gets the same answer." |
| 1:45 | Sign out. Sign in as `marco` (loan operations, booking maker). Open the case. Click "Record borrower e-signature" (simulated), then "Submit booking for checker". Point out that there is no "Approve booking" button. | "Marco records the simulated e-signature and submits the booking. He made it, so he cannot approve it." |
| 2:10 | Sign out. Sign in as `ella` (supervisor, checker). Open the case. Click "Approve booking". The stage reads Disbursed; the "Repayment schedule" has 24 lines and is marked "Reconciled"; "Disbursed ₱150,000.00". | "Ella, a different person, approves. Simulated core banking creates the account, a 24-line schedule that adds up exactly, and one disbursement." |
| 2:35 | Scroll to "Activity history". | "Each step names who did it and when, and was written in the same transaction as the change." |

## F2: Joel, referred, counter-offer, approved by Rina (2:45–5:30)

| Time | Screen and action | Say |
|---|---|---|
| 2:45 | As `paolo`, submit Joel Reyes, 200000 over 36. The case shows "Referred to human review.", score 612, grade C, and the thin bureau file reason. | "Joel has a thin bureau file. He scores 612, grade C, in the referral band, so a person reviews him." |
| 3:15 | Click "Recommend a decision". Choose a counter-offer of 120000 over 36 with a rationale and no reason code. Click "Send to approver". It shows "Choose a reason code: this differs from the application." | "A counter-offer changes what was scored, so it is an override, and an override needs a reason code. The API refuses it without one." |
| 3:40 | Choose reason code OV04 and send. The stage reads "Awaiting approval", marked Override. | "With the reason code the case goes to an approver, and the override is recorded." |
| 4:00 | Sign in as `ben` (approver, level L1: up to ₱100,000, grades A–B). Open the case. It explains the amount is above his approval limit. Click "Approve". The refusal names the limit, and the header shows Escalated. Cancel. | "Control: authority. Ben's level covers ₱100,000 and grades A to B. The API refuses with 403 and flags the case as escalated." |
| 4:35 | Sign in as `rina` (level L2: up to ₱1,000,000, grades A–C, overrides). The case shows "Approval matrix: L2". Click "Approve". The stage reads Offer, approved amount ₱120,000.00, tenor 36 months. | "Rina's level covers it. The approved terms are the counter-offer." |
| 5:00 | Open "Approval matrix" from the menu: three levels, L1 to L3. | "Authority is data: product, amount, grade and exception type, with each approver holding one level." |
| 5:15 | Say the booking steps without showing them. | "Signing and booking then run exactly as for Maria: 36 lines, ₱120,000 disbursed." |

## Failures: an outage refers, a timeout retries once (5:30–8:00)

| Time | Screen and action | Say |
|---|---|---|
| 5:30 | Sign in as `leo` (administrator). Go to Simulated services. Set "Credit bureau (simulated)" to OUTAGE and confirm "Change mode". A "Simulated failure active" banner appears. | "Every simulator can be switched to an outage, a timeout or a malformed reply." |
| 5:50 | As `paolo`, submit Liza Ramos, 60000 over 12. The case shows "Referred to human review.", "Credit bureau unavailable", "Not scored". | "With the bureau down, the application is referred, never declined. The bank's own outage never turns a customer down." |
| 6:15 | As `leo`, set the credit bureau back to OK. | "Once the bureau answers, the officer can re-decide this case. That writes a second decision record and keeps the first." |
| 6:30 | As `paolo`, submit Grace Villanueva, 150000 over 24 (Auto-approved). As `marco`, sign it and submit the booking. As `leo`, set "Core banking (simulated)" to TIMEOUT. | "Now booking. Core banking will time out." |
| 7:05 | As `ella`, click "Approve booking". The alert says core "did not answer in time", and the stage reads Booking failed. Cancel. | "The booking fails safely. Nothing is booked, and the idempotency key is kept." |
| 7:25 | As `leo`, set core banking back to OK. As `lito` (the second supervisor), click "Retry booking". The stage reads Disbursed, with 24 schedule lines and the failed attempt in the history. | "The retry reuses the same key, so it books exactly once. If core had already created the account but the reply was lost, the retry gets back that same account." |

## How it was built with AI (8:00–9:30)

| Time | Screen and action | Say |
|---|---|---|
| 8:00 | Show the diagram in `docs/ai-evidence/ai-evidence.md`. | "Claude Code built it in parallel lanes. Six read-only reviewer agents, for security, data, architecture, QA, UI and DevOps, check every staged diff after lint, types and tests pass." |
| 8:30 | Show `docs/ACCEPTANCE.md`, then a lessons log entry. | "Each of the 247 acceptance criteria names a passing test. When a reviewer finding could recur, it becomes a lint rule, a check or a test. One example: the reviewers caught a payslip being accepted as verified income for a different applicant." |
| 9:00 | Show the commit lock refusing an ordinary unstamped commit (merge commits are exempt). | "A commit is refused unless the reviewed diff is exactly what is staged. The full gate runs on the pull request, and a person merges." |
| 9:20 | End card: repository link. | "Thanks for watching." |
