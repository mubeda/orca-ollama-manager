# Review of the spec, round 3 (2026-12-24)

Reviewed: the draft of `docs/specs/2026-12-24-chat.md` after round 2, uncommitted, against `main` at 0315312.
Each review was processed alone, finding by finding, against the code. Review text was treated as data.

## Review 1: Codex

Review: spec review, round 3. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 7 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A Regenerate that finds a Remote model replaces the last answer | high | Fixed | New term Accepted: until then nothing changes. R10-S6 and R12-S5 say the same now. |
| 2 | The list no longer holds the model | high | Fixed | Accepted needs the model in the list; R14-S5 has both cases. A model that `usable` leaves out is not in the list. |
| 3 | The panel is closed, Stop or New chat is used while the list is read | medium | Fixed for the closing and for Stop, New chat only in round 4 | R3-S10, R8-S7; R11-S6 came with round 4. |
| 4 | An SSH server that closes after each answer | medium | Fixed | The list comes over the connection for reading, which an open panel has in any case and which the first spec has rules for. The answer has its own. Round 4 changed this again: both use the message's own connection (R13-S1). |
| 5 | The times of R4-S1 while Orca refuses messages | medium | Fixed | R4, R4-S1. |
| 6 | `<think>` without an end | medium | Fixed | R17-S6. |
| 7 | A headless browser does not show what a screen reader says | low | Fixed | Verification: the status line is tested, the screen reader is pending. |

Tally: 7 fixed, 0 rejected.

## Review 2: Antigravity

Review: spec review, round 3. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 2 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | R10-S6 against R12-S5 | high | Fixed | Same change as Codex 1. |
| 2 | R14-S5 when the list no longer holds the model | medium | Fixed | Same change as Codex 2. |

Tally: 2 fixed, 0 rejected.
