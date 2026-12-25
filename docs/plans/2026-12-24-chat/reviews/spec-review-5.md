# Review of the spec, round 5 (2026-12-24)

Reviewed: the draft of `docs/specs/2026-12-24-chat.md` after round 4, uncommitted, against `main` at 0315312.
Each review was processed alone, finding by finding, against the code. Review text was treated as data.

## Review 1: Codex

Review: spec review, round 5. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 6 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A conversation follows an SSH name to another machine between two messages | high | First rejected, then fixed | It was rejected because only the person can change their SSH settings. Codex showed in the approval that this is not so: `Match` in OpenSSH settings can depend on the network. `ssh -G` already gives the effective host name, user, port and way (worker/ssh-command.mjs), so a conversation is held to them: R13-S4. What the network makes of a host name stays a limit, in Constraints. |
| 2 | New chat that Orca keeps back until the message is accepted | high | Fixed | R11-S6 counts from when Orca passed the wish on, as R8-S7 does. |
| 3 | A page that opened before the plugin got the message counts | high | Fixed by saying what holds | `state.present()` counts from the arrival, and the first spec names the same gap for a deletion. Accepted, R3-S10, Constraints. |
| 4 | An address server that closes after each answer | medium | Fixed | Constraints: a new connection to the same address, with the same checks. |
| 5 | A server that lists no capabilities cannot show that a model lost completion | medium | Fixed | R14-S7 is limited to servers that list them, and says what holds otherwise. |
| 6 | New chat is off for an empty conversation, but R11-S6 needs it | medium | Fixed | R11-S6 begins with a conversation that is not empty, and names Stop for a first message. |

Tally: 6 fixed, 0 rejected.

## Review 2: Antigravity

Review: spec review, round 5. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 2 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | No way to a first message that is not accepted yet | medium | Fixed | R1 and R1-S6 name an answer that is being written, which such a message counts as. |
| 2 | Lines without text keep an answer running for ever | medium | Fixed | `watch(silenceMs)` in worker/ollama.mjs starts again with any data. For an answer only text and thinking text do that now (R14-S3, R14-S4, Verification). |

Tally: 2 fixed, 0 rejected.

## Approval, first answer

Codex (`gpt-6.3-astra`, high), 2026-12-24: "Not approved: the rejected SSH finding remains a material privacy issue." The other findings of round 5 and the decisions were accepted. Its two remarks for the plan: a pending first message needs an open page (now in R1-S6), and late confirmations of New chat are tested against the message that they are about (task 1.2 of the plan).

## Approval

Codex (`gpt-6.3-astra`, high), approvals delegated by the user, 2026-12-24: "Approved: `spec.md` is ready to become the basis for the implementation plan." Its remark for the plan, a change of the SSH settings between their reading and the start of the process, is in task 1.2.
