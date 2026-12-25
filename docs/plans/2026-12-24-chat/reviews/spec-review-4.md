# Review of the spec, round 4 (2026-12-24)

Reviewed: the draft of `docs/specs/2026-12-24-chat.md` after round 3, uncommitted, against `main` at 0315312.
Each review was processed alone, finding by finding, against the code. Review text was treated as data.

## Review 1: Codex

Review: spec review, round 4. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 7 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The list and the message can reach two machines behind one SSH name | high | Fixed | Each SSH process reads the SSH settings anew. Both now use one process (R13-S1, D11), and none takes its place for the text. |
| 2 | A list that a newer one has replaced lets a message through | high | Fixed | `publish` in worker/state.mjs already tells it. Accepted, R14-S8. |
| 3 | Stop that Orca keeps back before the message is accepted | high | Fixed by saying from when it holds | The worker cannot know a wish that Orca has not passed on, and R8-S5 holds from then. A second question to the page before each message would cost one message more of the budget and wait for a page that Orca keeps back, too. |
| 4 | A panel that was opened again lets the message of a closed one through | high | Fixed | As for a deletion, only pages that were open when it was sent count (`state.present()`). R3-S10. |
| 5 | A model that lost completion | medium | Fixed | Accepted, R14-S7. |
| 6 | A link whose address holds words of the conversation | medium | Fixed | Goal 3 names it, R5-S5 says that the address is shown in full and without the token. |
| 7 | The page's request ends before the first line | medium | Fixed | D5 has 25 seconds and what follows, and Verification has the check. |

Tally: 7 fixed, 0 rejected.

## Review 2: Antigravity

Review: spec review, round 4. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings.

Tally: nothing to process.

## Advice on the plan's design

The advisor, which reads this session, pointed out that the state between sending and accepting had rules for closing and Stop only. The term Accepted now says what holds in it, and R11-S6 is new.
