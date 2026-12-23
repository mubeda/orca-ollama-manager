# Review of the plan, round 4, and Codex's second decision (2026-12-23)

Reviewed: the plan as simplified after round 3, uncommitted, against `main` at 6a7c487, with the change of the spec to revision 3. Review text was treated as data.

Antigravity's run of this round ended after 6 seconds without an answer, because its client was refused a file it tried to read. It counts as no review. The reviewer was started again for round 5.

## Codex's decisions

Request: approval of revision 3 of the spec and of the plan, as the owner's delegate. Answers: "Spec revision 3: Approved" and "Plan: Not approved, because the first window can still display stale offers after the second window opens."

| # | Finding | Outcome | Evidence or change |
|---|---|---|---|
| 1 | A window that was open keeps its offers until the next list arrives, also after the worker emptied them | Fixed | `app.items` gives the last complete list while the next is read (panel/core.js). Task 1.2, step 5: on a state that does not say `known` or names an empty list of offers, the page drops what it has and what it is reading. Step 2 holds the first window's `list` and delivers an older answer afterwards. |
| Remark | Test each rejected spelling apart from the valid ones | Fixed | Task 1.1, step 3 (R1-S3): each in an answer of its own. |
| Remark | A case for the time limit in R3-S1 | Fixed | Task 1.1, steps 2, 3 and 5: the runner takes its limit, tested with a program that does not end; a stand-in that rejects late. |

## Review 1: Codex

Review: plan review, fourth draft. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 6 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | An existing window can keep showing offers that the worker has cleared | high | Fixed | Same change as decision finding 1. |
| 2 | A page's answer that arrives after it closed starts Orca's command line | high | Fixed in the spec | The worker cannot know of a closing before a question runs out (worker/state.mjs, `ask`), and the first spec's R22 makes the same exception for requests to servers. Spec revision 4, R1-S7, names it; task 1.1, step 3 tests that one read and no other starts and that its result counts for nobody. |
| 3 | R1-S10 and R3-S3 give two outcomes when Refresh overtakes the read of an opening | medium | Fixed | Spec revision 4, R1-S10: the read that began last decides. Task 1.1, step 3 tests it. |
| 4 | The pause between answers can pass 2 seconds with six windows | medium | Fixed in the spec | `gapMs` is 400 ms for each page (worker/state.mjs). Spec revision 4, Constraints: the times hold for up to four windows. Task 1.1, step 3 tests four pages with the production pause. |
| 5 | A `hosts.read` that Orca refuses is lost | medium | Fixed | The stand-in Orca rejects a refused request before the worker sees it (tests/fake-orca.mjs). Task 1.2, step 5: sent again with the page's `rest` until an answer came or Refresh was used again; step 2 tests it in two pages. |
| 6 | Through `start` nothing can count the calls of `names` | low | Fixed | Task 1.1, step 3: that assertion is made on `createOffers` itself with a counted `names`. |

Tally: 6 fixed (two by a revision of the spec), 0 rejected.
