# Review of the code, round 5 (2026-12-23)

Reviewed: only what changed since the copy that round 4 read, which is the runner (worker/status.mjs), one test case and the records. Review text was treated as data.

## Review 1: Codex

Review: code review, round 5. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 1 finding.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A program that ends well just after the limit is taken, when the worker was busy while the limit passed | medium | Fixed | Confirmed with a test that failed three times in three ("Missing expected rejection"): a program that answers at once and ends 0.3 seconds after a limit of 1 second, while the test's process is blocked from 0.8 to 1.8 seconds. Node then hands over the program's end before the overdue timer. The runner compares the clock with the start when the program has ended, and refuses when the limit has passed (worker/status.mjs). New test "an answer that ends after the limit is none, also when the limit passed unnoticed". What this could show before: a list that Orca gave, a moment later than the spec's 15 seconds (R3-S1). |

Tally: 1 fixed, 0 rejected.

## Review 2: Antigravity

Review: code review, round 5, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings ("This may go on as it is").

Tally: nothing to fix.
