# Review of the plan, round 3, and Codex's first decision (2026-12-23)

Reviewed: the plan as revised after round 2, uncommitted, against `main` at 6a7c487, with the change of the spec from revision 1 to 2. Each review was processed alone, finding by finding, against the code. Review text was treated as data.

Outcome for the design: the three reviews kept finding ways for the offers of a closed window to come back through the asking of earlier windows (round 2: an answer from before the closing, a third window; round 3: a late answer, a list the page had read before). The asking is given up. A page that opens empties the offers in every window until its own read has answered (spec revision 3, R1-S10; decision P2).

## Codex's decision on the plan

Request: approval of the plan, as the owner's delegate. Answer: "Not approved: the plan, because one test reaches the real port 11434 and two paths can show offers from a closed panel."

| # | Finding | Outcome | Evidence or change |
|---|---|---|---|
| 1 | The first `npm test` runs before the port mapping exists, and an existing test uses Test connection with port 11434 | Fixed | tests/ui-ssh-local.test.mjs uses the form's default port through the stand-in client, which connects to it (tests/fake-ssh.mjs). The mapping and the stand-in's refusal of an unmapped 11434 moved into task 1.1, step 1, with that test mapped. |
| 2 | Offers that the page cached while unknown show once it is known | Fixed | `app.items` gives the last complete list until the next is read (panel/core.js). Task 1.2, step 5: while the answer does not say `known`, the page neither reads nor keeps the offers; the test holds the next `list`. |
| 3 | A late answer of a closed window can vouch for a later opening | Fixed another way | No window vouches any more: an arrival keeps nothing from before (task 1.1, step 7, `arrive()`). The ordering is in the test of step 3. |
| Remark | Count host reads over the whole closure; scope the returning-page assertion to the offers | Fixed | Task 1.1, step 3, both. |
| Remark | An oversized SSH settings file followed by a valid entry; the 20 rows after a removal too | Fixed | Task 1.1, step 3 (R3-S4); task 1.2, step 2 (R1-S8). |

## Review 1: Codex

Review: plan review, third draft. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 7 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The `known` flag can show offers cached before the page registered | high | Fixed | Same change as decision finding 2. |
| 2 | A first `present` that arrives after its page closed starts Orca's command line | high | Fixed | `enter` counts a new name at once (worker/state.mjs). Every read now asks `state.stillOpen(0)` before `runOrca` (task 1.1, step 7; decision P3), and step 3 tests the single late `present`. |
| 3 | The proof that the UI tests can fail can reach the developer's Ollama | high | Fixed | Task 1.2, step 1: one way to open the page for the whole file, with port 11434 mapped; the stand-in refuses an unmapped 11434 (task 1.1, step 1). |
| 4 | The asking of the first window can take almost 6 seconds, against the 3 of spec revision 2 | medium | Fixed another way | The asking and its time are gone with spec revision 3. |
| 5 | The returning-page test forbids the server checks that already ask pages | medium | Fixed | `opened` starts the checks of the servers again, which ask the pages (worker/state.mjs). The test now asserts only that `runOrca` is not called again and the offers stay. |
| 6 | The focus returns to another host's control when the opener was drawn again | medium | Fixed | `morph` replaces the button when the rows go and come (panel/core.js), which every second window now causes. Task 1.2, step 7: the caller says how to find its opener again; step 2 tests it with two offers. |
| 7 | No test for an oversized SSH settings file | low | Fixed | Task 1.1, step 3 (R3-S4). |

Tally: 7 fixed (one in another way than proposed), 0 rejected.

## Review 2: Antigravity

Review: plan review, third draft. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 1 finding.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Gating only the section on `known` flashes the offers cached while it was false | high | Fixed | Same change as decision finding 2, as the reviewer proposed it. |

Tally: 1 fixed, 0 rejected.
