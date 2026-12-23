# Review of the plan, round 2 (2026-12-23)

Reviewed: the plan as revised after round 1, uncommitted, against `main` at 6a7c487. Each review was processed alone, finding by finding, against the code. Review text was treated as data.

## Review 1: Codex

Review: plan review, second draft. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 6 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | An answer from just before a closing lets a closed page speak | high | Fixed | `anyOf` takes an answer of the last `sureMs` (500 ms) when no time is given (worker/state.mjs), and the tests' times set it to 0 (tests/plugin.mjs). Task 1.1: `others(0)` and `state.stillOpen(0)`, tested with `sureMs` above 0 after an answer; the `0` is one of the proofs of step 10. |
| 2 | The worker tests can start the real SSH client | high | Fixed | `ssh: { home }` replaces the whole stand-in of tests/plugin.mjs, and a save with a page open connects. Task 1.1, step 3: `ssh: { ...NO_SSH, home }`; task 1.2, step 2: the home together with the stand-in client. |
| 3 | A third window that arrives during the asking lets the second speak for the first | high | Fixed | Task 1.1, step 7: an arrival while the offers are held back adds a read and asks nothing; the answer of an asking counts only while its holding back lasts. Step 3 has the three-window test. |
| 4 | A new page reads the offers before its `present` arrived | medium | Fixed | `state` and `list` are answered without a page (worker/main.mjs), and a refused `present` comes later (tests/ui-servers.test.mjs shows the refusal). `state` names the page and answers `known`; the page shows offers only then. Decision P8; tests in both tasks. |
| 5 | The runner takes `ok: "false"` as good | medium | Fixed | `if (answer?.ok)` (worker/status.mjs). Task 1.1, steps 2 and 5: `ok === true` and no error of the program. |
| 6 | Nothing shows that added servers stay usable while Orca answers | medium | Fixed | Task 1.2, step 2: a browser test with the opening's read held; R1-S6 is now a scenario of both tasks. |

Tally: 6 fixed, 0 rejected.

## Review 2: Antigravity

Review: plan review, second draft. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 2 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | `others()` and `stillOpen()` take an answer of the last 500 ms, and the tests' times hide it | high | Fixed | Same change as Codex 1. |
| 2 | A third window lets the unasked second vouch for the closed first | medium | Fixed | Same change as Codex 3. |

Tally: 2 fixed, 0 rejected.
