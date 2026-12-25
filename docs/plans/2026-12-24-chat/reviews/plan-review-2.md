# Review of the plan, round 2 (2026-12-24)

Reviewed: what changed in the plan since the first round, uncommitted, against `main` at 0315312 and the draft of revision 2 of the spec.
Each review was processed alone, finding by finding, against the code. Review text was treated as data.

"Taken out" means that the finding is right about R13-S5 or R13-S6 of the draft, which the seventh review of the spec took out by a decision of the approver (`spec-review-7.md`). `former`, `renew`, `state.place` and the second reading of the SSH settings are gone from the plan with them.

## Review 1: Codex

Review: plan review, round 2. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 16 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Two equal readings of the SSH settings do not name the machine | high | Taken out | The spec names the moment between the reading and the start as a limit. |
| 2 | An answer of a connection does not say where the list comes from | high | Taken out | `state.place` is gone. |
| 3 | A first message can go on after the machine changed | high | Taken out | A first message goes to the machine that gives the list (spec, Constraints). |
| 4 | A deletion can be made over a new connection after its look | high | Written down | It is so in the shipped version. Spec, Risks. |
| 5 | The check of a server change cannot see the confirmation | high | Fixed | `turn` in worker/servers.mjs queues changes. Task 1.3 owns the file, and `mark` gets the check. |
| 6 | The new `to` can arrive before the refusal and take the draft | high | Taken out | `to` changes with the destination and the token only. |
| 7 | A restart takes a text that has to stay | high | Fixed | `to` is made from `dest` and the name of the token's place in the store, so it outlives a restart. |
| 8 | The last 20 accepted ids can be too few | high | Fixed | One for each window, which sends nothing more until it knows. Tested with 30 messages of another window. |
| 9 | Step 4 still holds white space back | high | Fixed | Task 1.1, step 4. |
| 10 | The test of the worker's end cannot reach an accepted message | medium | Fixed | Its server has no model and never answers. Task 1.2, step 4 has one that runs, and waits for the first text. |
| 11 | The error does not say which of the two limits ran out | medium | Fixed | `chat` in worker/ollama.mjs gives the reason, because it sets the limits. |
| 12 | A finished turn that is not drawn again keeps **Regenerate** | medium | Fixed | `morph` leaves out what has the same `data-made`. Only the text of an answer has it. |
| 13 | The traffic is measured with simulated pages only | medium | Fixed | Task 2.2, step 1, with two real pages. |
| 14 | A lost reply to New chat has no test, and `act` hides which failure it was | medium | Fixed | Task 2.2, steps 1 and 4. |
| 15 | R2-S2 and R2-S3 are not tested on the page | medium | Fixed | Tasks 2.2 and 2.3. |
| 16 | The README does not say what is pending | low | Fixed | Task 2.4, step 2. |

Tally: 11 fixed, 4 taken out, 1 written down as a limit, 0 rejected.

## Review 2: Antigravity

Review: plan review, round 2. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 7 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A restart takes drafts, can hide the notice, and can leave a read waiting | high | Fixed | `worker` in `chat.read`, both ways, and `to` as in Codex 7. |
| 2 | `state.place` is set too early, and nobody wakes the readers | high | Taken out | As Codex 2. |
| 3 | The check of a server change is not in one tick | high | Fixed | As Codex 5. |
| 4 | An `InputError` becomes `failed` and is logged | high | Fixed | It has a field and no kind. One about `dest` becomes `moved`. |
| 5 | Step 4 of task 1.1 contradicts step 1 | medium | Fixed | As Codex 9. White space behind the mark counts as hidden. |
| 6 | A field keyed by `to` loses the focus and what was typed | medium | Fixed | `render` in panel/start.js moves the focus when its element is gone. This takes back the answer to Codex 11 of round 1: the field keeps its key, and its value is set. |
| 7 | **Chat** is missing while lists are read or cannot be read | medium | Fixed | An error 500 leaves the server Running, and `modelSection` then shows no head. Task 2.3. |

Tally: 6 fixed, 1 taken out, 0 rejected.
