# Review of the plan, round 4 (2026-12-24)

Reviewed: what changed in the plan since the third round, with the corrections for the approver's two objections, uncommitted, against `main` at 0315312 and the approved revision 2 of the spec.
Each review was processed alone, finding by finding, against the code and against the draft of the feature. Review text was treated as data.

## Review 1: Codex

Review: plan review, round 4. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 6 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A list that is not taken can start a second SSH process before the connection is sealed | high | Clarified, draft right | The list that counts is always read by the process that then takes the message: with each new reading the former connection is closed and `own()` makes a new one, whose machine is compared again. Sealing the first one would only let the message fail. New test over SSH in tests/ssh.test.mjs, in which the first connection closes, too. |
| 2 | An error in a function that listens to the stream reaches no caller | high | Fixed | Seen in worker/ollama.mjs, for pulls since the first version: `onLine` was called from an event without a `try`. New test, which fails without the change. Task 1.1, step 5. |
| 3 | A new `dest` with the removal of a token ends the resuming of a pull | medium | Fixed | Right, a mistake of round 3. `dest` stays, and the list keeps a random value for the server beside `servers`. Task 1.2, step 7, with the test extended by `dest` and by a restart. |
| 4 | The version of the reply can be skipped | medium | Clarified, draft right | The draft compares with "or later". Task 2.2, step 4. |
| 5 | The test of the masked `completion` comes one task before its code | medium | Fixed | Moved to task 1.1, step 5. A server that has a capability with the literal name `comp[token]ion` is not told apart: it could as well name `completion`. |
| 6 | The correction for more than 100,000 elements is in no step | medium | Fixed | Task 2.1, step 4. |

## Review 2: Antigravity

Review: plan review, round 4. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 3 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The correction for more than 100,000 elements is in no step | high | Fixed | As finding 6 of the first review. |
| 2 | A new `dest` with the removal of a token ends the resuming of a pull | medium | Fixed | As finding 3 of the first review. |
| 3 | The test of the masked `completion` comes one task before its code | medium | Fixed | As finding 5 of the first review. |

## Found while the tests were tried with changes that should break them

- The test of a read that waits for a change passed without the notice, because the read ended by itself after 20 seconds. It has a limit of 10 seconds now.
