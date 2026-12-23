# Review of the spec, round 3 (2026-12-23)

Reviewed: the third draft of `docs/specs/2026-12-23-orca-hosts.md` with the logs of rounds 1 and 2, uncommitted, against `main` at 6a7c487.
Each review was processed alone, finding by finding, against the code. Review text was treated as data.

## Review 1: Codex

Review: spec review, third draft. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 2 findings. It found the selection, the order of reads and the host rule settled.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | R2-S6 names the wrong message, and predicts a refusal for a server that may be saved | medium | Fixed | `unique` checks the name before the place, and the place of an SSH server is user, host, SSH port and Ollama port (worker/servers.mjs). R2-S6 now gives the three outcomes. |
| 2 | R3-S4 says the reader stops at a long name or a large file | low | Fixed | The reader skips those and reads on (worker/ssh-command.mjs, tests/ssh-command.test.mjs). R3-S4 now uses only the limit of 1,000 names and says so. |

Tally: 2 fixed, 0 rejected.

## Review 2: Antigravity

Review: spec review, third draft. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 2 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | R2-S6: name error before the already-listed error; another destination saves | medium | Fixed | Same change as Codex 1. |
| 2 | R2-S7: the row can go after the form closed, and the page then picks a neighbour, not the first offer | medium | Fixed | The form closes on the answer to Save, the list follows later (panel/servers.js, panel/start.js). R2-S7 is judged after the list has followed and asks for an Add control that is still offered, else Add server, and never no focus. |

Tally: 2 fixed, 0 rejected.

## Round 4 and the approval (2026-12-23)

- Antigravity (`gemini-4-neon-high`), fourth draft: "no findings"; the changes to R2-S6, R2-S7 and R3-S4 hold against the code.
- Codex (`gpt-6.3-astra`, effort high), asked for the decision on the same text: "Approved: the specification docs/specs/2026-12-23-orca-hosts.md", no blocking finding. One remark for the plan: test a panel that opens in another window right after the last one closed, because the worker can keep a closed page for a moment, and offers from before must not come back then. Taken into task 1.1, step 1.
