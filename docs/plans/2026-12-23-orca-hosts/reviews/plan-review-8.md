# Review of the plan, round 8, and Codex's approval (2026-12-23)

Reviewed: the plan after round 7, uncommitted, against `main` at 6a7c487. The spec was approved at revision 6 and not part of this round. Review text was treated as data.

## Codex's decision

Answer: "Plan: Approved", with the note that the previous blocker is resolved, that all 21 scenarios of revision 6 have planned coverage, and that no blocker remains.

| Remark for the build | Outcome | Change |
|---|---|---|
| The test of a read's version has to exercise the comparison itself, with an answer of another version while its request is still the page's current one | Taken into the plan | Task 1.2, step 2: the case with `ahead`. |
| Assert that the page asks for the list of the new opening before the older answer is released | Taken into the plan | Task 1.2, step 2 (R1-S10). |

## Review 1: Codex

Review: plan review, eighth draft. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 3 findings, none high.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The two-Refresh test forbids the request that shows the newer offers | medium | Fixed | `update` starts no second read while one is under way and starts it when that one ends and the state went on (panel/core.js). Task 1.2, step 2: exactly one request for the new version follows, and the rule against further requests has a case of its own, with the state unchanged. |
| 2 | An Add control that survives can stand for another host | medium | Fixed | `morph` reuses children without a key by their place (panel/core.js). Task 1.2, step 5: each row has a `data-key` made of its exact name; step 2 has the case with three offers in two pages. The plan's constraint on names from Orca now says what the first spec's R24 says: text, never markup. |
| 3 | The fixture for the held removal of a token removes no token | low | Fixed | An SSH server has no token (worker/servers.mjs). Task 1.1, step 3 arranges a token left to remove as the existing test of the servers does. |

Tally: 3 fixed, 0 rejected.

## Review 2: Antigravity

Review: plan review, eighth draft. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 1 finding, medium. The reviewer judged that the plan covers every scenario and that the changes of round 7 match the code.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The test of a read's version asserts no further `list` where the page has to send one | medium | Fixed | Same change as Codex 1, split into the two cases the reviewer proposed. |

Tally: 1 fixed, 0 rejected.

## After this round

The changes above are to four tests and one step, after the approval. Codex was asked to confirm the approval for the plan with them; its answer is recorded in `progress.md`.
