---
name: review-staged-vs-worktree
description: When reviewing `git diff --cached`, also run `git diff` — other reviewers' fixes often sit unstaged in the working tree during the same /review round
metadata:
  type: project
---

During /review the main session and other role reviewers (data, qa) apply fixes to the working
tree while the security review reads the staged diff. On 2026-11-28 (C-1 consent capture) the
submit consent race and the orphan-draft on capture-and-submit were already fixed unstaged.

**Why:** a finding reported against the staged diff alone can be stale; one only in the working
tree is not yet in the commit.
**How to apply:** after reading `git diff --cached`, run `git diff -- <same files>`; report the
finding against staged, and say "fixed in the working tree, not staged" where it applies.
Also: `pnpm review:roles` did not select security for a DTO-only change (nested ConsentDto) —
the caller had to add it, so DTO changes may arrive without the tool flagging them.
