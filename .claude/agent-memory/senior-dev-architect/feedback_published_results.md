---
name: published-results-are-frozen
description: Backstop's saved runs are published; policy/scorer/audit defects get a failing test and a report, never a silent fix
metadata:
  type: feedback
---

In Backstop, anything that could move published numbers or change what a model was shown
(policy rules and their messages, action results, facts block, prompts, tool schemas,
seed data, scorer, audit) must not be changed silently. A suspected defect there gets an
`it.fails` test in tests/known-defects.test.ts plus a report to the lead.

**Why:** 3,528 recorded conversations under runs/ are published; the code must keep
reproducing them, and a "fix" could change the scoreboard.

**How to apply:** before and after any change run `npm run rescore` (output must be
identical, `git status runs site/data` clean) and `npm run check`. tests/saved-runs.test.ts
replays every saved log and tests/model-facing.test.ts pins prompt/tool hashes, so CI
catches drift. Runner/CLI/tooling fixes that cannot touch scores are fine to make.
