# Review of the spec, round 2 (2026-12-23)

Reviewed: the second draft of `docs/specs/2026-12-23-orca-hosts.md` with the log of round 1, uncommitted, against `main` at 6a7c487.
Each review was processed alone, finding by finding, against the code. Review text was treated as data.

## Review 1: Codex

Review: spec review, second draft. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 8 findings. It found the form, the host rule, the selection, the doubles and the revision reference of round 1 settled.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Save promises a reason and a command that the panel shows only for the selected server | medium | Fixed | Saving does not select (worker/main.mjs, `server.save`), and the reason is drawn for the selected server (panel/servers.js, `serverProblem`). R2-S2 now says so, and the check in Orca selects the server. |
| 2 | A Refresh that answers before a slow opening read conflicts with the rule for reopening | medium | Fixed | One rule in Constraints: the read that began later counts, whatever the earlier one brings; closing every window voids all. R1-S7 and R3-S3 rewritten on it. |
| 3 | The 3 seconds leave out the page counting as there, the SSH settings and Orca's message limit | medium | Fixed | R1-S1 counts 2 seconds from Orca's answer, R1-S9 holds without delay of messages and says the change is not lost otherwise; Constraints name the conditions. |
| 4 | An open form when another window saves the host | medium | Fixed | New R2-S6: the form stays, saving shows the first spec's message, closing adds nothing. R2-S3 says "offered as before". |
| 5 | "No SSH process for `box`" fails when an added server jumps through `box` | medium | Fixed | R2-S4 has that case apart: as many processes and requests as without the offer. |
| 6 | Focus cannot return to an Add control that is gone | medium | Fixed | New R2-S7, the order the page's dialogs already follow (panel/core.js, `openDialog`): the same control, else the first offer, else Add server. |
| 7 | "None of these names appears in the panel" forbids rows that must be there | low | Fixed | R1-S3 speaks of offers only, with entries that have no qualifying double, and keeps added servers' rows. |
| 8 | No rule for the order that decides the 20 | low | Fixed | R1-S8: lower-case form by code units, then own spelling; worked out again when servers change. |

Tally: 8 fixed, 0 rejected.

## Review 2: Antigravity

Review: spec review, second draft. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 5 findings. It found the safety issue of round 1 resolved.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The host rule does not explain `[::1]`, a name with spaces, or `::1` | medium | Fixed | R1: the form takes the name as an SSH host without user, without port and without changing its spelling. Tried with `parseHost`: `[::1]` and a padded `box` change, `::1` does not. R1-S3 names all three. |
| 2 | Whether closing clears what a finished read gave; what a second window does | medium | Fixed | R1-S7 (nothing read before the closing counts) and new R1-S10 (the first window keeps its offers until the new read decides). |
| 3 | A late failure of an older read could empty newer offers | medium | Fixed | R3 says "the latest read"; R3-S3 covers both orders and both kinds of end. |
| 4 | The order behind the 20 | low | Fixed | Same change as Codex 8. |
| 5 | The reader's limits are not in the first spec | low | Fixed | R3-S4 names them as the plugin's own (worker/ssh-command.mjs). |

Tally: 5 fixed, 0 rejected.
