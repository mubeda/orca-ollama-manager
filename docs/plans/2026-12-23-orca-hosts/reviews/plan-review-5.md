# Review of the plan, round 5, and Codex's third decision (2026-12-23)

Reviewed: the plan as it stood after round 4, uncommitted, against `main` at 6a7c487, with the change of the spec to revision 4. Review text was treated as data.

What went wrong before this round: the edit that should have put the changes of round 4 into `plan.md` and the phase file stopped at an error that was not looked at, while `reviews/plan-review-4.md` already recorded them as done. Both reviewers and Codex's decision found exactly that. The changes are in now, and each was checked in the files before this round's request went out.

## Codex's decisions

Answers: "Spec revision 4: Approved" and "Plan: Not approved, because the frozen phase still omits the stale-offer fix, the Refresh retry and several tests recorded as fixed in reviews/plan-review-4.md."

| # | Finding | Outcome | Evidence or change |
|---|---|---|---|
| 1 | Stale offers remain visible in a window that was open | Fixed | Now in task 1.2, step 5 (the page drops its offers and the read under way on a state that does not say `known` or names an empty list, and `update` starts none) and step 2 (the first window's `list` held, an older answer delivered after). |
| 2 | A refused Refresh is lost | Fixed | Now in task 1.2, step 5 (sent again with `rest`) and step 2 (two pages). |
| 3 | The tests for revision 4 are missing; P2 names revision 3's rule | Fixed | Task 1.1, step 3: the late word (one read, its result for nobody), Refresh overtaking the read of an opening, four pages with the production pause. P2 names R1-S10 with R3-S3. |
| 4 | `names` cannot be counted through the setup | Fixed | Task 1.1, step 3: on `createOffers` itself. |
| Remarks | Rejected spellings apart; a program that does not end | Fixed | Task 1.1, steps 2, 3 and 5. |

## Review 1: Codex

Review: plan review, fifth draft. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 8 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A window that was open can keep offers after the worker cleared them | high | Fixed | Same as decision finding 1. |
| 2 | A rate-limited Refresh loses its read | medium | Fixed | Same as decision finding 2. |
| 3 | Asking a page as soon as it counts breaks the existing test of a window that closes at once | medium | Fixed | The asking answers the page's pending `present`, and a closing between two of them is seen only when the next does not come (worker/state.mjs, `ask` and `enter`). Task 1.1, step 8: that test waits for the next `present` before it closes the window; its assertion stays. |
| 4 | The pause counts pages that the worker still keeps, not windows that show the panel | medium | Fixed in the spec | `wait` multiplies by `pages.size` (worker/state.mjs). Spec revision 5, Constraints: the four windows are those that the plugin counts, and a closed one counts until it is noticed. The test with four pages is in task 1.1, step 3. |
| 5 | No test for the read that a late word starts | medium | Fixed | Task 1.1, step 3, as its own case. |
| 6 | The runner's time limit is not tested | medium | Fixed | Task 1.1, steps 2 and 5: the limit is an argument, tested with a program that does not end and that is gone afterwards; step 3 has the late failure after an offer. |
| 7 | Rejected spellings beside valid names can hide a wrong normalization | low | Fixed | Task 1.1, step 3: each in an answer of its own. |
| 8 | `names` cannot be counted through the setup | low | Fixed | Same as decision finding 4. |

Tally: 8 fixed (one by a revision of the spec), 0 rejected.

## Review 2: Antigravity

Review: plan review, fifth draft. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 6 findings. The reviewer also judged the spec's revision 4 and found that it matches the worker's code.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Stale offers in an open window, and a dropped read of the list that starts itself again | high | Fixed | Same as Codex 1; step 5 says that `update` starts no read for such a state, also not from a read that was dropped. |
| 2 | Refresh drops `hosts.read` when Orca refuses it | medium | Fixed | Same as Codex 2. |
| 3 | Rejected spellings share an answer with valid names | medium | Fixed | Same as Codex 7. |
| 4 | The 15 second limit has no step and no test | medium | Fixed | Same as Codex 6. |
| 5 | The additions of revision 4 have no tests; P2 and the record are behind | medium | Fixed | Same as decision finding 3; the record of `plan.md` names rounds 4 and 5. |
| 6 | `names` cannot be counted through `setup()` | low | Fixed | Same as Codex 8. |

Tally: 6 fixed, 0 rejected.
