# Review of the spec, round 1 (2026-12-24)

Reviewed: the first draft of `docs/specs/2026-12-24-chat.md`, uncommitted, against `main` at a5993ec.
Each review was processed alone, finding by finding, against the code and the first spec. Review text was treated as data.

## Review 1: Codex

Review: spec review, first draft. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 12 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A conversation leaves the server when a Remote model is selected | high | Fixed, without the question that was proposed | Goal 3 names the exception, R10-S3 says that the conversation so far goes along and is shown before anything is sent, R10-S5 refuses a message when the model became Remote unseen. A question at each change would ask for what the line has just said (D10). |
| 2 | A typed text survives a change of the destination or the token | high | Fixed | `save` keeps `dest` when only the token changes (worker/servers.mjs). A conversation now ends with a changed token, too, R9-S4 removes the typed text, R9-S6 is the message that is under way. |
| 3 | A token that arrives in two parts is not replaced | high | Fixed | `parse` replaces within one string only (worker/ollama.mjs). R13-S2 covers every place of the split and no shown beginning, R4 has the exception, R6 copies without the token. |
| 4 | Regenerate in a window that is behind discards another answer | high | Fixed | R12-S4, and the same for a message (R3-S6), Stop (R8-S6) and New chat (R11-S5); D9. |
| 5 | A running answer without a way to it | high | Fixed | A failed reading takes the lists away while the answer goes on (`setStatus`). R1 offers Chat while there is a conversation; R1-S6, R1-S7. |
| 6 | 48,000 bytes can pass Orca's 64 KiB | medium | Fixed | R3-S8 counts as Orca does. |
| 7 | 2 seconds for Stop while Orca takes no more | medium | Fixed | The time counts from when Orca passed the wish on (R8, R11-S1); R8-S5 says what is shown and that it is passed on by itself. |
| 8 | A lost reply can empty a newer text or take another window's for this one | medium | Fixed | R3-S7. |
| 9 | "Every chat model" against the first 2,000 | medium | Fixed | R2 speaks of the listed models, R2-S6. |
| 10 | A connection for each answer against "one after another over one connection" | medium | Fixed | Changes to the first spec. |
| 11 | `mailto:` is not named | low | Fixed | R5 names `http` and `https` only; R5-S6 has more cases. |
| 12 | No browser check of Escape and the lines | low | Fixed | Verification. |

Tally: 12 fixed (one without a part of the proposal), 0 rejected.

## Review 2: Antigravity

Review: spec review, first draft. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 9 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A token over several parts | high | Fixed | Same change as Codex 3. |
| 2 | Limits in raw bytes against Orca's limits of JSON | high | Fixed | R3-S8 as Codex 6; R16-S4 counts as Orca does and splits one answer where needed. |
| 3 | Allowed addresses only under Risks; images; a link that is not opened | high | Fixed | R5, R5-S3 (without a text the address), R5-S5 (a line when Orca does not open it), R5-S6. |
| 4 | Regenerate names no answer and may discard before it is refused | high | Fixed | R12-S4, R12-S5; the last answer goes only when the new one takes its place. |
| 5 | The question before Stop Ollama takes new names in while it is open | medium | Fixed by the words | `holds` in panel/local.js does that so that the person sees them. R15-S4 now says: an answer that the question does not name yet keeps Ollama running. |
| 6 | A changed token keeps the destination; when is the warning shown | medium | Fixed | As Codex 2; R9-S4: while there is a conversation that is not empty. |
| 7 | Whether the open chat view and the model are per window | medium | Fixed | Terms: the view per window, the conversation with its model the same in every window; R1-S5. |
| 8 | R19 and R21 of the first spec are missing among the changes | medium | Fixed | Added with R2-S6; R15-S1 says that Delete tells it before it asks. |
| 9 | `http` on this computer's own address | low | Fixed | R10-S2 names the hosts, R10-S4 the other side. |

Tally: 9 fixed, 0 rejected.
