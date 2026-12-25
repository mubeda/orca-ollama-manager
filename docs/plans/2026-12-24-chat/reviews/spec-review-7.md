# Review of the specification, round 7 (2026-12-24)

Reviewed: what changed in `docs/specs/2026-12-24-chat.md` between the approved revision 1 and the draft of revision 2.
Each review was processed alone, finding by finding, against the code. Review text was treated as data.

Six of the eleven findings are about R13-S5, R13-S6 and D12, which the sixth round had brought in. They are right: these rules add a second identity beside the destination, which pulls, deletions, open questions and drafts do not know. Codex, to whom the owner delegated approvals, was asked how far this goes, with the choice to bind everything or to take the rules out, and chose the second on three conditions: the gap between the reading of the settings and the start of SSH is named for conversations, too; so is that a text in the field can go to another machine as a first message; and nothing says that a deletion looks and deletes over one connection. All three are in Constraints and Risks.

## Review 1: Codex

Review: spec review, round 7. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 6 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Two readings of the SSH settings do not show which machine was reached | high | Fixed | `sshArguments` gives the name, and `ssh` reads the settings again. The second reading is taken out, and Constraints says that a change in that moment is not noticed. |
| 2 | An open question before a deletion outlives the change to another machine | high | Written down | R13-S5, which moved the lists, is taken out. The first version has the same limit; it is under Risks. |
| 3 | A first text can go to the new machine without a warning | high | Written down | R13-S6 is taken out. Constraints says so. |
| 4 | A running pull can bring back the former machine's list | high | Written down | As 2. |
| 5 | A delayed New chat can discard an answer that was made again | medium | Fixed | R11-S7 is about the last answer or the waiting message that the person saw. |
| 6 | A lost reply and a changed token contradict each other | medium | Fixed | R3-S7: R9-S4 comes first, also after a restart. |

Tally: 3 fixed, 3 written down as limits, by the decision above.

## Review 2: Antigravity

Review: spec review, round 7. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 5 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | New chat that is held back until a waiting message is accepted | high | Fixed | R11-S7 names the waiting message, which goes with the conversation (R11-S6). |
| 2 | Text typed for a former machine after the lists moved | high | Written down | As Codex 3. |
| 3 | A list is taken over although the settings changed meanwhile | medium | Fixed | There is no second reading. The list follows the name, as after a pull. |
| 4 | R13-S5 leaves out Regenerate | medium | Fixed | R13-S5 is taken out; R13-S4 names Regenerate. |
| 5 | R9-S7 refuses a new name alone | low | Fixed | R9-S7 names what it refuses. |

Tally: 4 fixed, 1 written down as a limit, by the decision above.
