# Review of the code, round 3 (2026-12-23)

Reviewed: only what changed since the copy that round 2 read, which is the runner's change (worker/status.mjs), its test and the records. Review text was treated as data.

## Review 1: Codex

Review: code review, round 3. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 2 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A cancelled request waits for the program's output to close, and can still take an answer | medium | Fixed | Confirmed with a test that failed ("Missing expected rejection" after 4.7 seconds): a program that has answered and ended, with a helper that keeps its output open for 4 seconds. The request now fails first, then the program is ended and its output closed (worker/status.mjs). On Windows the same test showed no wait: the request ended with the program while the helper still ran, so the test is skipped there with that reason. |
| 2 | "With the code as it is merged" says more than a check before the merge can | low | Fixed | docs/verification.md says "with the development copy after the code reviews". |

Tally: 2 fixed, 0 rejected.

## Review 2: Antigravity

Review: code review, round 3, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 1 finding.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A request that is cancelled before it starts still starts the program, and a cancelled request can take an answer that came in time | medium | Fixed | Confirmed by reading: the program was started and then ended. The runner refuses before it starts anything, and a request that failed at its cancelling cannot take an answer afterwards, because a promise settles once. New test "a command line that is no longer wanted before it starts is refused and not started". The two places that call the runner had asked before calling, so this was not reachable from the plugin. |

Tally: 1 fixed, 0 rejected.
