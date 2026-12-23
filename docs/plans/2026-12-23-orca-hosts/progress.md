# Progress: Hosts that Orca is connected to

Plan: plan.md
Spec: spec.md (sha256 f873ab7bdd87)
Plan status: Approved 2026-12-23
Plan review: codex gpt-6.3-astra high (cross-vendor); antigravity gemini-4-neon-high (cross-vendor), eight rounds, reviews/plan-review-1.md to plan-review-8.md
Written by: claude
Executor: mstack-build
Code writer: claude
Branch: feat/orca-hosts

| Task | Title | Phase | State | Owner | Note |
|---|---|---|---|---|---|
| 1.1 | The worker reads Orca's hosts and keeps the offers | 1 | Open | | |
| 1.2 | The panel offers the hosts and opens the form | 1 | Open | | |
| 1.3 | Version 0.2.0 and what the documents say | 1 | Open | | |

## Log

- 2026-12-23 10:35 Plan drafted in Claude Code, after the spec was approved at revision 1.
- 2026-12-23 11:55 Eight review rounds by Codex and Antigravity, every finding handled; the spec went to revision 6 on the way, each revision approved by Codex.
- 2026-12-23 11:55 Plan approved by Codex, delegated by the user ("Plan: Approved"), and confirmed with the test corrections of round 8 ("Plan: Approved").
- 2026-12-23 11:56 Codex's remarks for the build: for the token left to remove, use the HTTPS stand-in of the test at `tests/worker.test.mjs` (around line 629) and hold the deletion during the SSH save, after the first deletion failed; for the `ahead` case, intercept a pending request for the offers before its version is cached, because the page reads no version it has.
- 2026-12-23 11:56 A gate before the merge, from the second opinion: with the development copy loaded in the owner's Orca and its panel open, the list `offers` has to hold the hosts that Orca is connected to. No test proves that the worker inside Orca can run Orca's command line for the host list.
