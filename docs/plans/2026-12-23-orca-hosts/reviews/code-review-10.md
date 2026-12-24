# Review of the records, round 10 (2026-12-23)

Reviewed: a change to records only, after release 0.2.0: what the checks in a real Orca on macOS showed (`docs/verification.md`) and the log (`progress.md`). No code and no test changed. Review text was treated as data.

## Review 1: Codex

Review: review of the records, round 10. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 5 findings (3 medium, 2 low); "No private name, address or path appears in the additions."

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Save is marked as seen although the check sent no press on Save and did not select the row that then showed its models | medium | Fixed | True: the check sent one press, on Add, and the tool reported it as not done. The row now says "seen as a result, not as a press of the check", and that neither a person's confirmation nor the unchanged selection of R2-S2 was seen. |
| 2 | The picture of the hidden sidebar is placed inside the 50 seconds, and it was taken after them; the last request can have come after the press | medium | Fixed | True by the times: press between 18:01:07 and 18:01:13, last request 18:01:10, log read at 18:02:03, picture after that. The row gives these times in their order and says that the moment the requests stopped is not known. |
| 3 | The unchanged clipboard is presented as the browser's refusal to copy | medium | Fixed | True: the page selects the command in both cases and the button says Copy again after 2 seconds, so the picture cannot tell them apart. The row now gives what was read (the hash one second after the press) and says that the reason is not known. |
| 4 | The task table still says that the form after Add is pending | low | Fixed | The cell of task 1.3 now says what was seen and what was not. |
| 5 | The log does not say that the macOS job of the merge commit was started once more | low | Fixed | Read once more: started again and cancelled after 15 minutes of waiting, with no step. The line says so. |

Tally: 5 fixed.

## Review 2: Antigravity

Review: review of the records, round 10, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 6 findings (1 high, 3 medium, 2 low).

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The record of Save leaves out that the check did not select the row either, and that the later Not connected and Running followed a hidden and shown sidebar and a press of the check | high | Fixed | The same as Codex's first, with two more details, all true. Both files now say that the check does not know what opened the form, saved it and selected the row; `docs/verification.md` also says when the later press on the row was sent, which the log does not record. |
| 2 | "The form was closed without saving" hides that the press aimed at Close was reported as a press on Pull; and the log explains the vanished form by `showModal`, while the page closes no dialog when another opens | medium | Fixed | Read `openDialog` in `panel/core.js`: it appends a dialog and calls `showModal`, and closes none. So the explanation in the log did not hold. Both files now say what the tool reported and that why the form was gone is not known. |
| 3 | The status bar check leaves out that the tool named no button and that the panel was in the second picture | medium | Fixed | Both are now in both files. |
| 4 | The README's short form and the task table still say "not yet" for what the record now says was seen | medium | Fixed | `README.md`, two cells of the table of checks, and the cell of task 1.3. The list of what stays pending now names the status bar item with a mouse click, too. |
| 5 | The picture of the hidden sidebar was taken after the 50 seconds; the log line leaves out that only the local server was measured | low | Fixed | The same as Codex's second; the log line now names the server and the 3 seconds around the press. |
| 6 | "The same files" pass in the run of a938e16, which has other records; the restart of the macOS job is missing; and the line of 16:06 says that the test also failed on main's macOS run, which was not checked | low | Fixed in two parts, rejected in one | "The same code and tests" for a938e16, and the restart with its result. Rejected: the failure on main's macOS run is real. Read again from the log of that run (commit 6a7c487): 597 pass, 1 fail, `tests/ssh.test.mjs:513` "no process starts for a panel that was just closed". The facts given to the reviewers said it was not checked, which was the author's error; the new line names the run. |

Tally: 5 fixed, 1 fixed in two parts and rejected in one.
