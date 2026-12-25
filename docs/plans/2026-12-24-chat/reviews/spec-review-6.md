# Review of the spec, round 6 (2026-12-24)

Reviewed: what changed in `docs/specs/2026-12-24-chat.md` between the fifth review and the approval of revision 1 (sha256 409ee884c16c). Codex had read these changes as approver only, and Antigravity not at all.
Each review was processed alone, finding by finding, against the code. Review text was treated as data.

## Review 1: Codex

Review: spec review, round 6. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 5 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The panel can list the models of one machine and delete on another | high | Fixed | `clientFor` in worker/state.mjs keeps the connection for reading by server and destination, which a change of the SSH settings leaves as they are, and the list of a message was to be taken over from its own connection. Now a message is accepted only on the machine whose models the panel lists, and otherwise the connection for reading is made anew (R13-S5, D12). |
| 2 | A text typed for the former machine can go to the new one after New chat | high | Fixed | R13-S6: it stays only in the window that has said that the name leads elsewhere. |
| 3 | A message that was accepted and then discarded, with its reply lost, looks as if it was not sent | medium | Fixed | R3-S7 asks whether the message was accepted, not whether it is still in the conversation. |
| 4 | Nothing says what happens when Orca refuses New chat | medium | Fixed | `act` in panel/core.js never sends an action again. R11-S7 has New chat passed on as Stop is, bound to the conversation that the person saw, and the table of changes names it. |
| 5 | R2-S6 takes Chat away while a first message waits | medium | Fixed | R2-S6 begins with a conversation without a waiting message and names R1-S6. |

Tally: 5 fixed, 0 rejected.

## Review 2: Antigravity

Review: spec review, round 6. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings.

## Found while the plan was reviewed

- Another model that is selected while a message waits (advice on the plan): R3-S9 says that the message is refused then.
- A form for a server that is open while a conversation begins (Codex on the plan, finding 8): R9-S7.
