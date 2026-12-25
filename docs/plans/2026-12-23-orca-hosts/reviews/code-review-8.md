# Review of the code, round 8 (2026-12-23)

Reviewed: only what changed since commit a6a49c5, after GitHub's second run of the pull request failed on Windows and macOS: the helper `row` of `tests/ui-operations.test.mjs` and the log. No file of the worker or the panel changed. Review text was treated as data.

## Review 1: Codex

Review: code review, round 8. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 3 findings (1 medium, 2 low); "The helper addresses the observed rendering race and looks up the current row on every retry".

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A test that a word is absent still passes when the row never becomes readable, is missing, or is empty | medium | Fixed | True for all three. The helper now fails when a row has text that is never drawn (a probe with the rows hidden: it failed after 2,002 ms and named the row's text). The four reads that a word is absent, and the same condition inside one wait, now require the row and its name: `/^one(?!.*Loading)/` in place of `!/Loading/`. A missing row answers null, which `assert.match` refuses. |
| 2 | The log gives a likely rendering race as a proven diagnosis of GitHub's failure | low | Fixed | True. The log now says what the failure shows (a row that is there without drawn text), that reading it before its frame is the likely reason and was not seen on GitHub's machines, and what speaks against it: no empty read in 971 during the page's own redraws, and the committed test passed in every local attempt to reproduce the failure. |
| 3 | The limit of two seconds is not kept: 400 timers of 5 ms can take longer | low | Fixed | True. The helper compares the clock with a deadline 2,000 ms after it began. |

Tally: 3 fixed, 0 rejected.

## Review 2: Antigravity

Review: code review, round 8, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 3 findings (1 medium, 2 low); "The change addresses the real `content-visibility: auto` paint race".

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The wait counts 400 timer ticks, which can take far longer than 2 s | medium | Fixed | The same as Codex's finding 3, with the same change. |
| 2 | At the limit, and for any error of the page, the helper answers '' or null, which a test that a word is absent takes as a pass | low | Fixed | True. The helper fails at the limit, and the `.catch(() => null)` is gone: a row that is not there is answered by the helper itself, so the catch only hid errors. With it gone `tests/ui-operations.test.mjs` passed three times in three, so no test relied on it. |
| 3 | The log says more than '' proves, and counts seven further reads where there are six | low | Fixed | Both true. The sentence on the cause is the one of Codex's finding 2, and the count is six. |

Tally: 3 fixed, 0 rejected.
