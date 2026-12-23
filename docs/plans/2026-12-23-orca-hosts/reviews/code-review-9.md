# Review of the code, round 9 (2026-12-23)

Reviewed: everything since commit a6a49c5, for what changed after round 8: the helper's limit and its failure, the reads that a word is absent, and the records. Review text was treated as data.

## Review 1: Codex

Review: code review, round 9. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 3 findings (1 medium, 2 low).

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | In the test of two servers the load on the other server can show before the local list of models is there, and the read that now requires the row then fails on a page that is right | medium | Fixed | Reproduced: with the local list 400 ms late the test failed at that read. The test now waits for the local row first, as ten other tests of the file do, and passes with the late list. Before round 8 the read passed there without a row, so it proved nothing. |
| 2 | A row that becomes readable just after the limit is still answered | low | Rejected | The limit is when the helper gives up, not a time the page has to keep. A row that has its text when it is looked at is read rightly, and failing it would fail a page that is right. `until` in tests/panel.mjs counts the same way, with the same clock. |
| 3 | The log says that '' after the fix would mean a row without drawn text for 2 s, but the helper now fails at the limit and answers '' only for a row without any text | low | Fixed | True since round 8 changed the helper. The sentence now names both outcomes. |

Tally: 2 fixed, 1 rejected.

## Review 2: Antigravity

Review: code review, round 9, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 1 finding (medium); the limit by the clock, the errors that are no longer swallowed, the other four reads and the records "hold up".

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The read at the test of two servers does not wait for the local list of models | medium | Fixed | The same as Codex's finding 1, with the wait the reviewer named. |

Tally: 1 fixed, 0 rejected.
