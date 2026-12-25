# Review of the specification, round 9 (2026-12-24)

Reviewed: what changed in `docs/specs/2026-12-24-chat.md` between the approved revision 1 and the draft of revision 2, with the corrections of round 8.
Each review was processed alone, finding by finding, against the code. Review text was treated as data.

## Review 1: Codex

Review: spec review, round 9. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 3 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | R11-S5 and R11-S6 disagree about a message that waits unseen | medium | Fixed | R11-S6 holds only in a window that shows that it waits. R11-S5 names a message or Regenerate that is not accepted yet. |
| 2 | R3-S7 and R9-S4 disagree when a token was set and removed before a restart | medium | Fixed | R9-S4 names the one case in which the text stays: the page saw no change, and the server has the same address and token again. |
| 3 | R1 asks for Chat for a model beyond the 2,000 that are listed, R2-S6 forbids it | low | Fixed | R1 speaks of the models that the panel lists. |

Tally: 3 fixed, 0 rejected.

## Review 2: Antigravity

Review: spec review, round 9. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings.

After this round only the four sentences named above were changed. They were not reviewed again by both; the approver gets them as a diff of their own.
