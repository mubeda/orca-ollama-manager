# Review of the plan, round 3 (2026-12-24)

Reviewed: what changed in the plan since the second round, uncommitted, against `main` at 0315312 and the approved revision 2 of the spec.
Each review was processed alone, finding by finding, against the code and against a draft of the feature, which is outside the repository. Review text was treated as data.

"Draft right" means that the draft did it already and only the words of the plan were wrong or missing.

## Review 1: Codex

Review: plan review, round 3. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 11 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The closing of the panel can end an accepted answer | high | Fixed, draft right | Task 1.2, step 6 names two signals. The test of R7-S1 waits for `state.pages()` to be 0. |
| 2 | Accepting does not name the checks for chat and Remote | high | Fixed, draft right | Task 1.2, step 6. The tests of step 1 had them. |
| 3 | A completed answer that arrives in parts stays at its first part | high | Fixed | Seen in the draft: a page that was made anew showed a third of 256 KB of control characters. `data-made` has the length, too. Task 2.2, steps 1 and 5. |
| 4 | Lines of a stack can be text of the message | high | Fixed | First only names of a fixed list of files with numbers were logged, and since the approver's objection nothing of the stack. Task 1.2, steps 3 and 6. |
| 5 | A token that is added and removed gives the earlier `to` | medium | Fixed, in another way | Seen in worker/servers.mjs: `dest` stays and the name of the token goes. A server gets a new `dest` with the removal of its token, which holds across a restart and needs no second number. Task 1.2, steps 1 and 7. |
| 6 | The protocol asks without a pause while `sent` is unknown | medium | Fixed, draft right | plan.md, `chat.read`. |
| 7 | A token that is a part of `completion` hides a chat model | medium | Fixed | The word is compared as the mask leaves it. Task 1.1, step 2; task 1.2, step 7. |
| 8 | One line of thinking text proves only the limit of a line | medium | Fixed | Task 1.2, step 3: lines below 1 MB, one test at the limit and one beyond it, and the exact text that is kept. |
| 9 | Page tests for closing, a pending Stop, a list that fails and a stopped answer are missing | medium | Fixed | Task 2.2, step 1. |
| 10 | `tests/servers.test.mjs` is not owned, and `to` breaks a comparison in it | low | Fixed | Phase 1, Owns; file map; task 1.2, step 7. |
| 11 | The stand-in for SSH can do already what the plan wants to add | low | Fixed | `set` in tests/fake-ssh.mjs. The file is out of the plan. |

## Review 2: Antigravity

Review: plan review, round 3. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 5 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A completed answer that arrives in parts stays at its first part | high | Fixed | As finding 3 of the first review. |
| 2 | A list of servers that is behind takes a text that was typed after a new token | high | Fixed, draft right | The page keeps the `to` that the list gave last beside that of the conversation. Task 2.2, step 4. |
| 3 | **Chat** beside **Pull** is too wide at 280 pixels | medium | Fixed | Measured: 256 pixels are enough for 12 models of 55 GB, but 130 of 1.27 TB need 263 and 1,500 of 133 TB need 270. Below 320 pixels both buttons are without their icons. The margin was right in the draft. Task 2.3, steps 1 and 3. |
| 4 | The protocol asks without a pause while `sent` is unknown | low | Fixed, draft right | As finding 6 of the first review. |
| 5 | `tests/servers.test.mjs` is not owned | low | Fixed | As finding 10 of the first review. |

## Approval, first request: Codex withheld it

Record: decision of the approver (`gpt-6.3-astra`, effort high), who read the corrections after the third round.

| # | Objection | Outcome | Evidence or change |
|---|---|---|---|
| 1 | A message with `chat.mjs:127:43` in it still reaches the log | Fixed | The log gets a fixed sentence and nothing of the stack. Task 1.2, steps 3 and 6. |
| 2 | A list with the change before the last one takes a text that was typed after the last one | Fixed | Only `chat.read` says that the destination changed, and it comes in order. Task 2.2, steps 1 and 4, with the test. This replaces the correction of finding 2 of the second review. |

## Found while the reviews ran

- A word of 250,000 letters took 8 seconds to lay out in the system font of a Mac, 1.4 seconds with 50,000, because of kerning. Without it 12 ms. Task 2.2, step 5.
- More than about 100,000 elements in one call ended in "Maximum call stack size exceeded" in `el` of panel/core.js. They are appended one by one.
- Between the reply to a message and the conversation with it the page offered **Send** for a moment. `chat.send` now gives the version that has the message. plan.md; task 2.2, steps 1 and 4.
