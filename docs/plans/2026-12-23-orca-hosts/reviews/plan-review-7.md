# Review of the plan, round 7, and Codex's fifth decision (2026-12-23)

Reviewed: the plan after round 6, uncommitted, against `main` at 6a7c487, with the change of the spec to revision 6. Review text was treated as data.

## Codex's decisions

Answers: "Spec revision 6: Approved" and "Plan: Not approved, because the new opening guard can delay valid offers beyond R1-S1's two-second deadline."

| # | Finding | Outcome | Evidence or change |
|---|---|---|---|
| 1 | On a new opening the page dropped its offers and was also told to read none, so a list that was there already waited for the next state, up to 25 seconds | Fixed | The sentence of round 6 put the opening under "starts none" (`stateMs` is 25 s, worker/state.mjs). Task 1.2, step 5 and the Page protocol now have two rules: what is dropped, and when no read starts (only without `known` or with an empty list). Step 2 holds every further state and wants the row within 2 seconds; step 9 proves that test. |

## Review 1: Codex

Review: plan review, seventh draft. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 3 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A changed opening keeps the page from reading a list that is filled already | high | Fixed | Same change as the decision's finding. |
| 2 | The status bar's runs of the command line have no end with the worker | medium | Fixed | `findKey` and `openPanel` run `plugin list`, `plugin logs` and `plugin open` one after the other, and `close()` only clears timers (worker/status.mjs). Task 1.1, steps 2 and 5: each run gets a signal that `close()` aborts, and none starts after it; a `runOrca` that takes only arguments keeps working. |
| 3 | Nothing tests the rule about the version of a read by itself | medium | Fixed | Task 1.2, step 2: one page, two Refreshes, the older list released first; step 9 proves it. Step 5 says that such a read is read again only when the state went on, so that no request follows an answer the state does not name yet. |

Tally: 3 fixed, 0 rejected.

## Review 2: Antigravity

Review: plan review, seventh draft. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 2 findings. The reviewer judged that revision 6 of the spec matches the worker's code.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Holding the read back on a new opening stalls the offers | high | Fixed | Same change as the decision's finding, split as the reviewer proposed. |
| 2 | A page that comes back raises the count of openings, so the other windows drop offers that did not change | low | Recorded, as the reviewer's second option | `opened` calls `startOver` for every page (worker/state.mjs). The rows of the other windows are away for the time of one `list`. It needs a page that Orca kept from the worker for 3 seconds. A counter of its own for the offers was not added for it. Task 1.1, step 7 says so. |

Tally: 1 fixed, 1 recorded as accepted, 0 rejected.
