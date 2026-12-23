# Review of the plan, round 6, and Codex's fourth decision (2026-12-23)

Reviewed: the plan with the changes of rounds 4 and 5 in its files, uncommitted, against `main` at 6a7c487, with the change of the spec to revision 5. Review text was treated as data.

## Codex's decisions

Answers: "Spec revision 5: Approved" and "Plan: Not approved, because a fast second-window read can still leave obsolete offers visible in the first window." Codex confirmed that the changes of round 4 and the eight corrections of round 5 are present.

| # | Finding | Outcome | Evidence or change |
|---|---|---|---|
| 1 | The worker answers `state` after its pause, so a window can miss the empty list between two openings' offers and keep the old ones | Fixed | `wait` builds its answer after the pause (worker/state.mjs). Every list's head already has the count of openings (`opening`, which `startOver` raises for each page that begins to count). Task 1.2, step 5: the page also drops its offers and the read under way when the state names another `opening` than the answer before; a read that ends with another version than the state names is not kept. Step 2 has the case with an older `list` delivered afterwards. |

## Review 1: Codex

Review: plan review, sixth draft. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 4 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A fast second opening gets past the guard against stale offers | high | Fixed another way | Same change as the decision's finding. The reviewer proposed to drop the offers on every change of version; that would take the rows away for a moment on every change, also one that another window made, and with them the keyboard focus of a person who is on an Add control. Dropping is tied to what the spec wants empty: an opening. |
| 2 | A pause that began with many windows is not shortened when they close | medium | Fixed in the spec | `wait` sets the pause once from `pages.size` (worker/state.mjs). Spec revision 6, Constraints, says that such a pause runs to its end. |
| 3 | The end of the worker leaves a running command line behind | medium | Fixed | `orcaRunner` gives no way to end its program (worker/status.mjs). Task 1.1: a signal with each run, aborted by `close()` of the offers, which the worker calls when it ends; tests in steps 2 and 3. |
| 4 | The stand-in takes any command | low | Fixed | Task 1.1, step 3: the arguments of every call are asserted; step 10 has the wrong command among its proofs. |

Tally: 4 fixed (one in another way than proposed, one by a revision of the spec), 0 rejected.

## Review 2: Antigravity

Review: plan review, sixth draft. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings. The reviewer judged that the changes of rounds 4 and 5 are in place, that revision 5 of the spec matches the worker's code, and that the plan may go on to building.
