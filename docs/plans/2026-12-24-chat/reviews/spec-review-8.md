# Review of the specification, round 8 (2026-12-24)

Reviewed: what changed in `docs/specs/2026-12-24-chat.md` between the approved revision 1 and the draft of revision 2, without the rules that round 7 took out.
Each review was processed alone, finding by finding, against the code. Review text was treated as data.

## Review 1: Codex

Review: spec review, round 8. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 4 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A jump host that leads elsewhere is not named | high | Fixed | `sshArguments` reads its settings and puts only its alias into the proxy command. R13-S4 names it. |
| 2 | A token that was set and removed again leaves no trace after a restart | medium | Fixed, in another way | No revision is stored for this. The server then has the same address and token as when the message was sent, so nothing would go anywhere else, and the text can stay. R3-S7 compares with that moment. |
| 3 | A late New chat can end a newer message that waits | medium | Fixed | R11-S7 names what goes and what does not. |
| 4 | The table of changes leaves out the refusal of R9-S7 | low | Fixed | Row of R2 and R2-S6. |

Tally: 4 fixed, 0 rejected.

## Review 2: Antigravity

Review: spec review, round 8. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 4 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A jump host that leads elsewhere is not named | medium | Fixed | As Codex 1. |
| 2 | R11-S6 and R11-S7 disagree about a waiting Regenerate | medium | Fixed | Both name it. |
| 3 | The new sentence of R3-S9 leaves out Regenerate | low | Fixed | Named. |
| 4 | The table of changes leaves out the refusal of R9-S7 | low | Fixed | As Codex 4. |

Tally: 4 fixed, 0 rejected.
