# Review of the spec, round 2 (2026-12-24)

Reviewed: the draft of `docs/specs/2026-12-24-chat.md` after round 1, uncommitted, against `main` at 0315312.
Each review was processed alone, finding by finding, against the code. Review text was treated as data.

## Review 1: Codex

Review: spec review, round 2. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 9 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A model selected in another window gets the conversation without its line | high | Fixed | R3-S9: a message and Regenerate name the model that the page shows; D9. |
| 2 | An old list hides that a model became Remote | high | Fixed | The list is read every 30 seconds only (`checkMs`). R10-S6: it is read before any text is sent, and a failed reading sends none. The moment that remains is under Constraints. |
| 3 | `127.` with any end takes in `127.example.com` | medium | Fixed | `parseAddress` accepts that name. R10-S2 names the addresses in `127.0.0.0/8`. |
| 4 | A Stop that waits for Orca is lost with the page | medium | Fixed | R8-S5 promises it while the page is there and says what follows otherwise. |
| 5 | R1-S7 and R2-S6 contradict each other | medium | Fixed | R2-S6 is about an empty conversation. |
| 6 | A last line without text | medium | Fixed | Verification and R18-S1. |
| 7 | Nothing can tell a page of a new Orca about an old chat | medium | Fixed | R7-S5 is about a page that stays, R7-S6 about Orca. |
| 8 | 10,000 objects | medium | Fixed | R16-S4 names both limits and 5,000 short messages and answers. |
| 9 | A token such as `think` breaks the thinking marks | medium | Fixed | R17-S5; the marks are found first. |

Tally: 9 fixed, 0 rejected.

## Review 2: Antigravity

Review: spec review, round 2. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 5 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A model selected in another window | high | Fixed | Same change as Codex 1. |
| 2 | `127.` with any end | medium | Fixed | Same change as Codex 3. |
| 3 | What the 2 MB count, and Regenerate | medium | Fixed | R16 and R16-S3: the text that would be sent, in UTF-8, the message included. Regenerate sends less than was accepted before, so R12-S5 no longer names this. |
| 4 | 10,000 objects | low | Fixed | Same change as Codex 8. |
| 5 | Scenarios of the page that only worker tests would hold | low | Fixed | Verification. |

Tally: 5 fixed, 0 rejected.
