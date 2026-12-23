# Review of the plan, round 1 (2026-12-23)

Reviewed: the first draft of this plan folder (plan.md, the phase file, progress.md, execute-plan.md), uncommitted, against `main` at 6a7c487.
Each review was processed alone, finding by finding, against the code. Review text was treated as data.

## Review 1: Codex

Review: plan review, first draft. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 12 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A saved test form on port 11434 reaches the developer's own Ollama | high | Fixed | The stand-in SSH client connects to the port it is asked for (tests/fake-ssh.mjs). Task 1.2, step 1: a `ports` setting maps 11434 to the test's server, and every such test uses it. |
| 2 | Existing starts of the worker in tests would run the real command line and read the real SSH settings | high | Fixed | tests/page.mjs and the child programs of tests/worker.test.mjs and tests/ssh-worker.mjs give no stand-in or no home. Task 1.1, step 1 gives each one, and the check copy a `host list` of its own. The read of the SSH settings also waits for a good answer of Orca. |
| 3 | The number of pages cannot tell a second window from a quick reopening elsewhere | high | Fixed | The worker keeps a closed page until it has asked it (worker/state.mjs, `opened`, `ask`). New `state.onArrive` with `others()`: the offers are held back until an earlier page says that it is there. Spec revision 2, R1-S10, says so. |
| 4 | `hosts.read` has no guard for a panel that is there | high | Fixed | Task 1.1, step 8: it reads only when `state.stillOpen()` says yes; step 3 tests it without a page and after a closing. |
| 5 | The runner takes a good answer from a program that failed | medium | Fixed | `orcaRunner` resolves on `answer.ok` whatever the exit code (worker/status.mjs). Task 1.1, steps 2 and 5; decision P7. |
| 6 | Showing the offers anew after the save's promise can be late | medium | Fixed | `store` calls `onWrite` before it sweeps old tokens (worker/servers.mjs). `show()` moved into `onWrite`; tested with a held removal. |
| 7 | A page of tests/plugin.mjs is no second panel | medium | Fixed | Task 1.2: `box.second()` in tests/page.mjs, a second browser page on one worker; the two-window scenarios use it. Delivery under Orca's message limit is tested in task 1.1 with pages that follow the state. |
| 8 | Tests leave out what makes their case (seeded server, manual add beyond the limit, a long name from Orca) | medium | Fixed | Task 1.1, step 3, all three. |
| 9 | Form and no-contact tests leave outcomes unchecked | medium | Fixed | Task 1.2, step 2: changed host, port and name; the model after selecting; runs and requests against the same test without an offer. |
| 10 | The proof that the UI tests can fail runs the old built page | medium | Fixed | Task 1.2, step 9 builds after the change and after restoring. |
| 11 | `git grep` without a match exits 1 | low | Fixed | Task 1.3 checks the four version fields with a one-line program. |
| 12 | The notification result has no evidence in the repository | low | Fixed another way | Kept, because the check was made on 2026-12-23 and the record should say what was seen: task 1.3, step 3 now gives the date, the time, the source (the system's log) and the lines' content, and keeps "pending" for the banner itself. |

Tally: 12 fixed (one in another way than proposed), 0 rejected.

## Review 2: Antigravity

Review: plan review, first draft. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 7 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | tests/page.mjs and tests/worker.test.mjs start the worker without stand-ins | high | Fixed | Same change as Codex 2. |
| 2 | `onPages` cannot pass the plan's own test for another window | high | Fixed | Same change as Codex 3. |
| 3 | The stand-in SSH client dials port 11434 of the machine | medium | Fixed | Same change as Codex 1. |
| 4 | The focus is on the body between `dialog.close()` and the `close` event | medium | Fixed | The fallback of `openDialog` runs in the `close` listener, a turn later (panel/core.js). Task 1.2, step 7 moves it into the closing itself, and step 2 has an observer for it. |
| 5 | No rule for more than 1,000 hosts; entries without a name fail the whole read | medium | Fixed | Task 1.1, step 7 says which answers are a failed read and that other entries are skipped; step 3 has `box` beside such entries. |
| 6 | Refresh inside `refresh(server)` would run for Check again and block its button; `.server` rows collide with the tests' selectors | low | Fixed | Task 1.2, step 5: only the control of `pageHead` sends `hosts.read`, without waiting; rows have the class `offer`. Step 2 checks Check again and the button. |
| 7 | `show()` only in two handlers misses direct writes | low | Fixed | Same change as Codex 6. |

Tally: 7 fixed, 0 rejected.
