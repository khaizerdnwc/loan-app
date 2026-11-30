---
name: review-worktree-write-limits
description: The PreToolUse hook blocks security-reviewer writes to any path under .claude/worktrees/** (including .claude/.review/security.report.md and eslint-house); house rules go in the main checkout, reports go back in the handback
metadata:
  type: feedback
---

When I review lane worktrees (`.claude/worktrees/agent-*`), the reviewer write hook refuses
every path under that worktree: product files, `packages/eslint-house/**`, and also
`<wt>/.claude/.review/security.report.md`, even when the caller asks me to write there.
Python via Bash is denied too.

**Why:** the hook's allow-list is matched relative to the main repo root, so a worktree prefix
never matches. Seen on 2026-11-28 (lanes U and A).

**How to apply:** write new house rules in the main checkout (`packages/eslint-house/**` at the repo root, not under a worktree,
and `eslint.config.js`), verify them with `pnpm --filter @loan/eslint-house test` and `pnpm lint` there,
and tell the caller to carry them into the lane. Put each report's full text in the
SubagentHandback message so the main session can write `security.report.md`. Don't try the
worktree write first. See also [[review-staged-vs-worktree]].
