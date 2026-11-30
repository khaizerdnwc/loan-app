# How AI was used

```mermaid
flowchart LR
  subgraph Lanes["Parallel lanes (git worktrees, own test DB and ports)"]
    P[Plan + acceptance criteria] --> E[Edit]
    E -->|first edit of a file| L[Lessons shown]
    E -->|on save| LI[House lint rules]
    LI --> PF[review:preflight<br/>lint · types · tests · Postgres]
  end
  PF -->|green| R{Role reviewers<br/>security · data · architecture<br/>qa · ui-ux · devops}
  R -->|finding| F[Fix + test] --> PF
  R -->|repeatable| LS["/lesson: lint rule,<br/>check, test or prose"]
  LS -.-> L
  R -->|all clear| S[review:ack --stamp]
  S --> C[Commit lock:<br/>staged diff = stamped diff]
  C --> G[Pre-push + PR gate<br/>verify.sh stages]
  G --> H([Human merges])
```

## The workflow

Claude (Claude Code) wrote the code. A coordinating session split the PRD backlog across six
parallel lanes, each with its own git worktree, test database and ports [BUILD-STATUS].

Before an agent first edits a file, a hook shows that file's lessons. On every save, ESLint
runs with 32 house rules. `review:preflight` then runs lint, types, unit tests, and
integration tests when a test database is set. No reviewer starts until preflight is green.

Six role reviewers (security, data, architecture, qa, ui-ux, devops) read the staged diff but
cannot edit product code. Each finding is fixed and the loop runs again. A finding that could recur becomes a lesson: a lint rule, a house check, a test,
or a line of prose [docs/AGENT-WORKFLOW.md].

`review:ack --stamp` records that every lesson was answered and preflight passed for this
diff; the commit lock refuses any other. The pull request runs the full `verify.sh` gate [ADR 0015–0018, 0021].

## Defects the reviewers caught

- **F3, whose payslip.** Walk-in capture took "verified" income from any payslip the officer
  had scanned. One person's ID scan plus another person's ₱64,000 payslip recorded that income
  for the first person. Now the payslip must name the applicant [security lessons log; commit
  `1ced876`].
- **PLT-005, the seed undid approvals.** The seed re-inserted demo holidays on every container
  start. A removal approved by a second administrator came back on restart, and SLA due times
  moved with no audit entry. The seed now fills only an empty calendar [data lessons log;
  `2dc8187`].
- **CMP-004, tipping-off risk.** The data subject's access file filtered case history with a
  deny-list of AML action prefixes, and printed the raw code for any action it had no label
  for. A future AML action with another name could have reached the borrower. History is now
  an allow-list of borrower-safe actions, and unknown actions are dropped [security lessons
  log; `8311b41`].
- **DEC-004, "constructor".** Rule-set names were checked against a plain object, so
  `"constructor"` and `"__proto__"` passed as known rule sets. Lookups now read own keys only
  [security lessons log; `e1267f2`].

The AI also made process mistakes. Once, a failed stamp check was piped through `tail` and a
merge went in anyway. The data reviewer then judged that merge ✅, with no change needed, and
the stamp check is now run on its own with its exit status checked [run history, 28 Nov].

## Where humans decided

- The author set direction and pace, for example halving the lanes to two when the machine
  ran out of memory, then restoring full parallel with heavy jobs serialised [run history].
- Only the author decides a merge into `main`. The final merges ran on their explicit
  instruction. The coordinating session merges lane branches into `build/mvp`.
- `docs/ASSUMPTIONS.md` marks every answer the materials left open as "ours". Two calls are
  left to the bank: withholding AML records from the access file awaits the DPO and legal
  team, and data retention is only a proposal (ADR 0023).
- User corrections become tests or lessons: returning a case now clears its escalation, at
  the author's direction (criterion R-8, `08d1beb`).
