# Progress: Chat with a model

Plan: plan.md
Spec: spec.md (sha256 5c7adde4d3f4)
Plan status: Approved 2026-12-24
Plan review: 3 rounds by Codex and Antigravity, a fourth for the last corrections (reviews/)
Written by: claude
Executor: mstack-build
Code writer: claude
Branch: feat/chat

| Task | Title | Phase | State | Owner | Note |
|---|---|---|---|---|---|
| 1.1 | An answer arrives as text without thinking and token | 1 | Closed | Claude | Reviewed, verified and committed in 6e3c0a2 |
| 1.2 | Conversations that send only what was accepted | 1 | Closed | Claude | Reviewed, verified and committed in 6e3c0a2 |
| 1.3 | The rest of the plugin knows of answers | 1 | Closed | Claude | Reviewed, verified and committed in 6e3c0a2 |
| 2.1 | An answer is shown with its forms and as nothing else | 2 | Closed | Claude | Reviewed, verified and committed in 6e3c0a2 |
| 2.2 | The chat view | 2 | Closed | Claude | Reviewed, verified and committed in 6e3c0a2 |
| 2.3 | Ways in, and what the lists say about an answer | 2 | Closed | Claude | Reviewed, verified and committed in 6e3c0a2 |
| 2.4 | Version 0.3.0 | 2 | Closed | Claude | Reviewed, verified and committed in 6e3c0a2 |

## Log

- 2026-12-24 18:05 Plan drafted in Claude Code while the spec was in its fifth review round.
- 2026-12-24 18:20 Spec approved by Codex, delegated by the user, sha256 409ee884c16c. It was withheld once, because of an SSH name that leads to another machine (R13-S4 is new since). What changed after round 5 was seen by Codex as approver only, so both reviewers read it in a sixth round.
- 2026-12-24 18:28 The sixth round of the spec (Codex: 5 findings, Antigravity: none) and the first of the plan (Codex: 17, Antigravity: 12) came back. The spec is a draft again as revision 2, for what an SSH name that leads to another machine means for the lists and for typed texts.
- 2026-12-24 18:50 The seventh round of the spec and the second of the plan came back. Codex, delegated by the user, decided that the rules about lists and texts behind an SSH name that leads elsewhere are taken out of revision 2 and proposed as work of their own (spec, D12).
- 2026-12-24 19:14 Revision 2 of the spec approved by Codex, delegated by the user, sha256 d8f49b6bcbd8, after the eighth and ninth round (Codex: 4 and 3 findings, Antigravity: 4 and none). Codex saw the last four corrected sentences as approver.
- 2026-12-24 19:53 Plan approved by Codex, delegated by the user, after the third round (Codex: 11 findings, Antigravity: 5, all fixed). It was withheld once, for the log of an unexpected error and for a list of servers that is behind. Its two remarks for the build are in the plan and in the draft. What changed after that round was read by Codex as approver only, so both reviewers get it in a fourth round while the build begins, and nothing is committed before that.
- 2026-12-24 20:16 Fourth round of the plan review, on what changed since the third: Codex 6 findings, Antigravity 3, all fixed or made clear (reviews/plan-review-4.md). Both reviewers get these last corrections together with the code.
- 2026-12-24 21:24 All seven tasks are built. The first round of the code review (Codex: 17 findings, Antigravity: 6) and the second (10 and 3) are processed in reviews/code-review.md. New against the plan: a page can tell the newer of two destinations of a server, and a message goes with the models that the view shows.
- 2026-12-24 21:51 The third round of the code review (Codex: 10 findings, Antigravity: 4) is processed. New against the plan: `to` is a number that is stored with the list of servers and grows with each change of the address or the token, in place of a hash and a kept random value. Send and Stop are two buttons.
- 2026-12-24 22:14 The fourth round of the code review (Codex: 7 findings, 6 fixed and 1 rejected; Antigravity: none) is processed. The tests on Windows showed that a message could wait without an end for its list of models when a connection takes long; the list is now read again over the same connection.
- 2026-12-24 22:30 The fifth round of the code review (Codex: 6 findings, Antigravity: 2 of the same) is processed, all fixed.
- 2026-12-24 22:56 The sixth round of the code review (Codex: 5 findings, 4 fixed and 1 rejected; Antigravity: 3, all low, fixed) is processed.
- 2026-12-24 23:12 The seventh round of the code review (Codex: 4 findings, 3 fixed and 1 rejected; Antigravity: 2, both low, fixed) is processed.
- 2026-12-24 23:34 The eighth round of the code review (Codex: 4 findings, all fixed; Antigravity: none) is processed. New against the plan: `chat.stop` takes `ids` and `chat.new` takes a list as `waiting`, because a page can know of more than one message as on its way.
- 2026-12-24 23:51 The ninth round of the code review (Codex: 4 findings, none high; Antigravity: 1, low) is processed, all fixed. New against the plan: `waiting` in the answer to `chat.read` has `after`, the answer that the message follows.
- 2026-12-25 00:32 The tenth round of the code review (Codex: 3 findings, Antigravity: 2 of the same) is processed, all fixed. The high one was brought in by a correction of the ninth round. New against the plan: the reply to `chat.model` has `worker`.
- 2026-12-25 01:22 The eleventh round of the code review (Codex: 2 findings, Antigravity: 1, none high) is processed, all fixed. Three tests that failed now and then under load wait for the right thing now.
- 2026-12-25 01:43 The twelfth round of the code review (Codex: 2 findings, Antigravity: 2, none high) is processed, all fixed. The version of a conversation begins with the time, so that it rises over a restart of the plugin, and `chat.model` answers without `worker` again.
- 2026-12-25 02:09 The thirteenth round of the code review (Codex: 2 findings, Antigravity: 1 of the same) is processed, all fixed. The time in the versions, from round 12, is gone again: the page orders the replies of two starts of the plugin by its own requests, and `chat.model` answers with `worker`.
- 2026-12-25 02:23 The fourteenth round of the code review found no fault in the code of the plugin. Its findings (Codex: 2, Antigravity: 1 of the same, all low) are about two tests, which are corrected.
- 2026-12-25 02:26 The fifteenth round of the code review was about the two corrected tests only: Codex has 1 finding, low, fixed; Antigravity has none.
- 2026-12-25 02:40 Verified on macOS with the final code: every "Done when" command exits 0, 876 of 877 tests pass and 1 is for another system, and each of the 109 scenarios has a test that passes. Not verified: in Orca, with a real Ollama, with a screen reader, and on GitHub's machines. The virtual machines with Linux and Windows ran only the tests of the worker and of SSH, three of which cannot run on that Windows. The session that verified also wrote the change.
- 2026-12-25 02:43 Codex, to which the owner delegated approvals, approved the commit and the pull request, and agrees with the three rejected findings. Its remark about a sentence of the README is settled.
- 2026-12-25 02:43 Tasks 1.1 to 2.4 are committed in 6e3c0a2 on `feat/chat`. Merging and releasing 0.3.0 wait for the owner.
- 2026-12-25 The checks of pull request 10 failed on GitHub on all three systems (commit 5f6da90). One failure was a fault of the chat, which could lose the end of the conversation. Three came from the tests. The time limit of 1 second for a text of 256 KB is not kept on GitHub's machines, and the test allows 5 seconds there. In Orca on Linux the chat was tried with a stand-in for Ollama. `docs/verification.md` has what was seen.
- 2026-12-25 03:57 Rounds 16 to 19 of the code review are in `reviews/code-review.md`. The rule for the place in the conversation was written anew in rounds 17 and 18, and after round 19 only tests and records changed. A new run on GitHub is pending.
- 2026-12-25 04:02 Codex, to which the owner delegated approvals, approved the commit and the push of the corrections. It accepts the open case of round 19 and the 5 seconds on GitHub's machines as known limits. Merging and releasing 0.3.0 wait for the owner.
- 2026-12-25 04:30 The corrections are in dbf0aef. GitHub's run of it passed on Ubuntu and Windows; on macOS one test failed that had not failed before, by a race of its own. It and the test of round 20 are corrected, tests and records only. A run with that is pending.
- 2026-12-25 04:42 Codex, to which the owner delegated approvals, approved the commit and the push of the two corrected tests and of these records. Merging and releasing 0.3.0 wait for the owner.
- 2026-12-25 GitHub's run of 920b409 passed on Ubuntu and Windows; on macOS one test failed that had not failed before, by a time of its own. With slowed input eight more tests of the chat view failed on the owner's Mac for reasons of this kind. All nine are corrected, tests and records only. A run with that is pending.
- 2026-12-25 08:32 Rounds 22 and 23 of the code review are processed, all findings fixed. Codex, to which the owner delegated approvals, approved the commit and the push of the nine corrected tests and of these records. The owner asked for the merge once all three checks pass.
- 2026-12-25 GitHub's run of 5f05cf6 passed on Ubuntu, macOS and Windows. Pull request 10 is merged into main (b3d1dab), whose own run passed on all three too, and 0.3.0 is released from that commit, both at the owner's word.
- 2026-12-25 09:40 The wording about sources in the spec is shorter, at the owner's request. No requirement, scenario, limit or decision changed. sha256 d8f49b6bcbd8 is 5c7adde4d3f4 now.
