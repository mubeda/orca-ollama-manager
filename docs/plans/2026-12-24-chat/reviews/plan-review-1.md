# Review of the plan, round 1 (2026-12-24)

Reviewed: the draft of `plan.md`, `progress.md` and both phase files, uncommitted, against `main` at 0315312 and revision 1 of the spec.
Each review was processed alone, finding by finding, against the code. Review text was treated as data.

## Review 1: Codex

Review: plan review, round 1. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 17 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The last look whether the panel is open can take an answer that is half a second old | high | Fixed | `anyOf` in worker/state.mjs counts from `now - within`, 500 ms by default. Task 1.2 asks `present(0)`, with a test at the production time. |
| 2 | Stop and New chat can come while the pages are asked for the last time | high | Fixed | Nothing ended that wait. Every wait ends with the signal of the message, and after each the entry has to have this message still. |
| 3 | A message is accepted on a server that is not Running | high | Fixed | `clientFor` and `publish` do not look at the state. Task 1.2 asks `state.about` before and after the list. |
| 4 | Changes without text wake no reader | high | Fixed | One function, `told`, after every change of an entry. |
| 5 | The pause between answers makes long texts late | high | Fixed | A page that has not come to the end asks with `version: null`, without wait and pause. Tested with 256 KB of control characters. |
| 6 | White space without an end is held back without a limit | high | Fixed | White space before a mark is given at once, so the limit of the text counts it. |
| 7 | Hidden characters are counted, but the limit is in bytes | high | Fixed | `hidden` is a size in UTF-8. |
| 8 | A form that is open while a conversation begins does not warn | high | Fixed | `openServerForm` draws from the server as it was. Its dialog gets `holds`, as `confirmStop` has, and the worker refuses a change whose request does not say that the page warned (R9-S7). |
| 9 | The SSH stand-in goes to the same place whatever the settings say | high | Fixed | `play` in tests/fake-ssh.mjs looks only at the port of `-W`. Task 1.2 has it go where the settings lead, and owns the file. |
| 10 | A model after the first 2,000 can be accepted | medium | Fixed | `publish` cuts the list and gives only whether it took it. The model is looked up in `state.models`. |
| 11 | `morph` leaves the live value of a field alone | medium | Fixed | Read in panel/core.js. The field is keyed by `to`, and the `select` gets its value after each drawing. |
| 12 | A held model reaches the page as `input`, not `busy` | medium | Fixed | `InputError` has a field and no kind. The kind is given in worker/chat.mjs. |
| 13 | The test of the traffic is shorter than R4-S4, and its mutation proves nothing | medium | Fixed | 60 seconds, and a test of its own that text raises no revision. |
| 14 | Tests cannot reach `markdown`, the page is not built, and a test file does not exist | medium | Fixed | `reach` in tests/page.mjs, the build in each command, `tests/ui-ssh-local.test.mjs`. |
| 15 | The keyboard way of task 2.2 needs task 2.3 | medium | Fixed | R1-S4, R2-S1 and R19-S2 are in task 2.3. |
| 16 | No test finds that the redacting reader is used for a chat | medium | Fixed | R17-S5 against the HTTPS stand-in in task 1.1. |
| 17 | Several outcomes on the page have no step and no test | medium | Fixed | Steps 1, 4 and 5 of task 2.2. |

Tally: 17 fixed, 0 rejected.

## Review 2: Antigravity

Review: plan review, round 1. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 12 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A page waits 25 seconds between the parts of a long conversation | high | Fixed | As Codex 5. |
| 2 | A listener that aborts at `success` would change how a pull ends | high | Fixed | tests/ollama.test.mjs has that case. `onLine` gets a function that a pull calls first and a chat last. |
| 3 | Getting the client and the last question to the pages do not end with Stop | high | Fixed | As Codex 2. |
| 4 | The general handler logs an unexpected error with its message | high | Fixed | `report` in worker/main.mjs logs `error.stack`. worker/chat.mjs catches such errors itself, also before a message is accepted. |
| 5 | The numbers of an answer are on no page | high | Fixed | As Codex 17: R18 in task 2.2, and in `chat.read` in task 1.2. |
| 6 | `markdown` cannot be reached, no build, a file that does not exist | high | Fixed | As Codex 14. |
| 7 | Tests that the change breaks belong to no task | medium | Fixed | tests/ssh-command.test.mjs, tests/ui-models.test.mjs, tests/ui-operations.test.mjs. The arguments of `ssh` now stay as they are, so the exact comparisons there stay, too. **Delete** stays last. |
| 8 | What `waiting` holds and which ids are the same is not said | medium | Fixed | Page protocol. |
| 9 | New chat at rest does not tell the lists | medium | Fixed | `state.changed()` whenever what `about` gives changes. |
| 10 | A refused copy of an answer says that the text is selected when it is not | medium | Fixed | `copyButton` has two forms with a text each. |
| 11 | Scenarios of the spec without a browser test | medium | Fixed | As Codex 17. |
| 12 | Hidden characters and bytes; the end of the first filter goes past the second | low | Fixed | As Codex 7. A test with the token `thin`. |

Tally: 12 fixed, 0 rejected.

## Advice before the round was processed

- Another model that is selected while a message waits: a test in task 1.2, and R3-S9 says it. An address server that closes after the list: a test in task 1.2. The list `running` in the chat view: a test in task 2.2. The mutation about drafts moved to task 2.3.
- Naming the host name, user and port on the command line of `ssh` can change what the other settings resolve to. This is taken out. The settings are read once more before a message is accepted, and it is refused when they changed.
