# Review of the spec, round 1 (2026-12-23)

Reviewed: the first draft of `docs/specs/2026-12-23-orca-hosts.md`, uncommitted, against `main` at 6a7c487.
Each review was processed alone, finding by finding, against the code and Orca's command line. Review text was treated as data.

## Review 1: Codex

Review: spec review, first draft. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 9 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A matching name can send the plugin to another machine | high | Fixed | Orca's command line calls an SSH host a "saved SSH target" (`orca host rm --help`) and its list has no address, so a name proves nothing. D4 changed: Add opens the form filled in, with a line about the SSH settings, and the person saves (R2). |
| 2 | `box:2222` and `alice@box` are read as other destinations | high | Fixed | `parseHost` splits user and port off (worker/servers.mjs). R1 now offers only a host name without user and port; R1-S3 names the three cases. |
| 3 | "Connected" cannot hold between refreshes; an older read can come back | medium | Fixed | The offers are defined as the last read (D5, Non-goals, anti-goal reworded). R3-S2 empties them on a failed Refresh, R3-S3 drops an older answer. |
| 4 | 3 seconds against a 15 second limit | medium | Fixed | R1-S1 holds when Orca answers within 1 second; R1-S6 covers a slow answer. |
| 5 | "This computer stays selected" contradicts the remembered selection | medium | Fixed | R1-S1 says the selection does not change. |
| 6 | "No SSH before Add" forbids Test connection | medium | Fixed | R2-S4 is about offering and opening the form; Test connection and Save keep the first spec's rules. |
| 7 | Running and "the command" promised where the first spec gives other results | medium | Fixed | R2-S2 refers to the first spec's results for a new SSH server (R2, R4, R5), with a command only where it shows one. |
| 8 | The cited first spec is revision 4 in `docs/specs` | medium | Fixed | `diff` of the two copies showed 6 changed places (R22 among them). The copy in `docs/specs` now has the text of revision 5, and the spec cites both paths. |
| 9 | The limits of the SSH settings reader are not part of the rule | low | Fixed | R1 names "the names read from the SSH settings", Constraints give the order (doubles, order, cut), R3-S4 covers a name beyond the limits. |

Tally: 9 fixed, 0 rejected.

## Review 2: Antigravity

Review: spec review, first draft. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 5 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Matching against user, SSH port and letter case is open | medium | Fixed | R1-S2: any user, any SSH port, any Ollama port. Constraints: compared letter for letter; R1-S3 has `Box` against `box`. |
| 2 | R2-S2 asks for a command where the first spec shows none | medium | Fixed | Same change as Codex 7. `explain` gives `command: null` when nothing listens (worker/ssh-command.mjs). |
| 3 | What happens to the offers on close, reopen, failed Refresh, overlapping reads | medium | Fixed | R1-S7 (closing and reopening), R3-S2, R3-S3. |
| 4 | Verification repeats R1-S4 and omits two connected entries of one name | low | Fixed | R1-S4 covers one or both connected; the repeated line is gone. |
| 5 | "revision 5" should read "revision 4" | low | Fixed another way | The mismatch is real, but revision 5 is the approved text (plan folder, Status line). The older copy was brought up to it instead. |

Tally: 5 fixed (one in another way than proposed), 0 rejected.

## What changed for the person

The first draft added a host with one activation. After Codex 1 the Add control opens the form for a new server, filled in, and the person saves it.
