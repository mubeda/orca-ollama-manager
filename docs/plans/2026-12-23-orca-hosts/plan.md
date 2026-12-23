# Hosts that Orca is connected to

Status: Approved 2026-12-23 (by Codex `gpt-6.3-astra`, approvals delegated by the user)
Spec: spec.md (Status line: Approved 2026-12-23, sha256 f873ab7bdd87)
Repository: this repository
Base: main
Scenario coverage: v1

## Goal

1. A person whose Orca is connected to an SSH host sees that host offered in the panel and has it as a server after saving a form that is filled in already.
2. Offering a host contacts no machine.

## Global constraints

- Everything of the first plan (`docs/plans/2026-12-21-ollama-manager/plan.md`, Global constraints and Page protocol) holds. This plan adds one list, one request, and one field each to the input and the answer of `state`, and changes nothing else of that protocol.
- No new capability in the manifest, no new dependency.
- Orca's hosts are read with the command line that the worker already uses for the status bar (`runOrca`, 15 s limit), only after a page has said that it is there, and never on a timer (spec, Constraints).
- A name from Orca reaches the page as text only: through `textContent` and through attribute values that the DOM sets, never as markup (first spec, R24).
- Every visible text is in the one object in `panel/core.js`, in English.
- No test touches the Orca, the SSH settings or the servers of the person who runs it. Orca's command line and the SSH settings are stand-ins of the test.
- No name of a real host, user or path in any file of the repository.

## Page protocol, added

- The list `offers` joins `servers`, `running`, `operations`, `models` and `memory`. Its items are `{ name }`, in the order of their names. It reaches the page like every list, with `state` and `list`.
- `hosts.read {}` has the worker read Orca's hosts again and answers `{ ok: true }` when that read has ended, whatever came of it. Every read first has a page say anew that it is there, and without one starts nothing. Of all reads the one that began last counts (spec, Constraints). The page sends it with Refresh, and again while Orca refuses it. The read when a panel opens needs no request: the worker starts it when a page begins to count as there.
- `state` takes the page's name beside `worker` and `since` (`page`, the name that `present` uses), and its answer has `known`: whether that page counts as there. When an answer does not say `known`, names an empty list of offers, or names another `opening` for the offers than the answer before it (every list's head has the count of openings already), the page drops the offers it has and the read of them that is under way. It starts no read of them while the state does not say `known` or names an empty list; otherwise, a new `opening` included, it reads the version that the state names at once. So a page whose `present` is late shows none of what an earlier window was offered, and a window that was open shows none of what the worker has emptied, also not from an answer that arrives late.

## Review focus

1. A way in which a read of Orca's hosts starts while no panel is open, or in which what was read before goes on being shown after the last one closed, also to a panel that opens in another window right after. Pinned by task 1.1, step 3.
2. A name that the form reads as another destination than the entry of the SSH settings (`box:2222`, `alice@box`). Pinned by task 1.1, step 3.
3. Anything that connects to an offered host before the person saved or tested the form. Pinned by task 1.2, step 2.
4. A test that starts the real command line of Orca, reads the SSH settings of the person who runs it, or reaches port 11434 of their machine. Pinned by task 1.1, step 1, and task 1.2, step 1.

## Out of scope

- Checking offered hosts for Ollama, adding without the form, hosts that the SSH settings do not hold, paired Orca servers, following Orca's connections on a timer, hiding an offer: spec, Non-goals.
- A migration of the servers of a development copy: spec, Non-goals.

## Sources

- Repository docs: `docs/specs/2026-12-23-orca-hosts.md` (the approved spec, copied to `spec.md`), `docs/specs/2026-12-21-ollama-manager.md` (the first spec, revision 5), `docs/plans/2026-12-21-ollama-manager/plan.md` (protocol and conventions).
- Orca 1.4.317 on this machine: `orca host list --json` gives `{ hosts: [{ kind, name, id, selector, connected?, connectionStatus? }] }` with kind `local`, `ssh` or `environment` (read 2026-12-23).

## Stack and commands

- As in the first plan. Build: `node tools/build.mjs`, check: `node tools/build.mjs --check`. Tests: `npm test`, one file: `node --test --test-timeout=120000 --test-force-exit tests/<name>.test.mjs`. Manifest: `orca plugin validate .`.

## Phases

| Phase | File | Goal | Round | Depends on | Tier |
|---|---|---|---|---|---|
| 1 | phases/PHASE-01-offered-hosts.md | Offered hosts, from Orca to an added server | 1 | none | most capable |

One phase: three tasks that build on each other in one worker and one page.

## File map

| Path | Task | Change |
|---|---|---|
| `worker/offers.mjs` | 1.1 | create: reads Orca's hosts and keeps the offers |
| `worker/state.mjs` | 1.1 | modify: the list `offers` |
| `worker/main.mjs` | 1.1 | modify: wires the offers, `hosts.read`, and a new look at the offers whenever the servers are written |
| `worker/status.mjs` | 1.1 | modify: the runner rejects a program that failed |
| `tests/offers.test.mjs` | 1.1 | create |
| `tests/status.test.mjs` | 1.1 | modify: the runner |
| `tests/page.mjs`, `tests/worker.test.mjs`, `tests/ssh-worker.mjs`, `tests/check-copy.mjs` | 1.1 | modify: stand-ins for Orca's command line and the SSH settings in every start |
| `tests/page.mjs` | 1.2 | modify: a second browser page on one worker |
| `tests/fake-ssh.mjs`, `tests/ui-ssh-local.test.mjs` | 1.1 | modify: a port of the test in place of 11434, which the stand-in refuses otherwise |
| `panel/core.js` | 1.2 | modify: texts, and the focus when a dialog closes |
| `panel/servers.js` | 1.2 | modify: the section, Refresh, the form opened from an offer |
| `panel/start.js` | 1.2 | modify: the section's place |
| `panel/style.css` | 1.2 | modify: the row of an offer |
| `panel/ollama.html` | 1.2 | built |
| `tests/ui-offers.test.mjs` | 1.2 | create |
| `orca-plugin.json`, `package.json`, `package-lock.json` | 1.3 | modify: version 0.2.0 |
| `README.md`, `docs/verification.md` | 1.3 | modify |

## Traceability

| Requirement | Tasks |
|---|---|
| R1 | 1.1, 1.2 |
| R2 | 1.2 |
| R3 | 1.1, 1.2 |

## Scenario exclusions

| ID | Date | Reason | Approval |
|---|---|---|---|

## End-to-end verification

1. `npm test` exits 0 on macOS, Linux and Windows, from the repository's workflow.
2. `orca plugin validate .` exits 0.
3. In Orca on macOS, with the release installed and a real SSH host that Orca is connected to: the host is offered, Add opens the form filled in, Save adds it, and it shows Running with its models. The result goes to `docs/verification.md`, "pending" where a check was not run.
4. After all tests, no process and no port of theirs is left.

## Risks

- An Orca between 1.4.291 and 1.4.317 may not have `host list`, or give it another form -> every failure and every unknown form is a failed read, which shows the list as before (R3).
- Each read starts a program -> only on opening and on Refresh, and one read at a time counts (the newest).
- A name in the SSH settings that is another machine than Orca's -> the person sees the form and its line before anything is saved (spec D4).

## Decisions

- P1. The offers are a list of the worker's state like the operations. Alternatives: an answer of a request that each page keeps, which lets two windows differ after one of them added the host. Decided by: agent's call.
- P2. The worker starts the read of an opening itself, when a page begins to count as there, and from that moment keeps no offer of before, in any window, until that read or one that began later has answered (spec, R1-S10 and R3-S3). With no page left it keeps none and drops every read. A page that only comes back under its name while others count is no arrival, so that refused messages cause no reads (spec, Constraints: reads on open and Refresh only). Alternatives: a request of the page on its start, which a page that Orca restores late would send before it counts; asking the earlier windows whether they are still there and keeping their offers meanwhile, tried in two revisions of this plan and given up, because a closed window's offers found three more ways back (a late answer, a third window, a list the page had read before). Decided by: agent's call, after three plan reviews.
- P3. Refresh sends `hosts.read` beside the refresh of the selected server. Every read, of an opening or of Refresh, takes its turn at once and then starts Orca's command line only when a page, asked anew, says that it is there. Alternatives: a guard for `hosts.read` alone, which lets a `present` that arrives after its page closed start the command line. Decided by: agent's call, after the plan reviews.
- P4. The page cuts the list to 20 rows and says how many more there are. The worker gives every qualifying name, which the reader of the SSH settings bounds to 1,000. Alternatives: an item of another shape for the rest, which every reader of the list would have to know. Decided by: agent's call.
- P5. Claude writes the code, and Codex (`gpt-6.3-astra`, high) and Antigravity (`gemini-4-neon-high`) review it. Decided by: user.
- P7. The runner of Orca's command line rejects a program that failed, also when it printed a good answer. It serves the status bar too, where a failed program so far counted when its text was good. Alternatives: a runner of its own for the hosts, which leaves two rules for one program. Decided by: agent's call, after the plan review.
- P8. The page names itself in `state` and shows offers only once the worker knows it. Alternatives: holding the offers back in the worker from the first `state` of a page, which the worker cannot tell from a request of a closed page; leaving it, which shows a new window for a moment what the closed one was offered when Orca refuses its first `present`. Decided by: agent's call, after the second plan review.
- P6. One branch `feat/orca-hosts` and one pull request, merged only when the three checks are green and Codex approved, then release `v0.2.0`. Decided by: user (release) and agent's call (order).

## Appendix: questions record

- 2026-12-23 Evidence: `worker/state.mjs` keeps lists by kind with `show(kind, items)`, and the page reads every kind the state names / Decision: P1.
- 2026-12-23 Evidence: `state.onPages` tells when the number of pages changes; `panel/models.js` sends `refresh` by itself when a model is gone / Decision: P2 and P3.
- 2026-12-23 Q: Plan review by Codex and Antigravity, 19 findings / Decision: see `reviews/plan-review-1.md`; spec revision 2 for R1-S10.
- 2026-12-23 Q: Second plan review, 8 findings / Decision: see `reviews/plan-review-2.md`; P2 and P3 ask anew, P8.
- 2026-12-23 Q: Fourth plan review (Codex; Antigravity's run ended without an answer) and Codex's second decision (spec revision 3 approved, plan not approved), 7 findings / Decision: see `reviews/plan-review-4.md`; spec revision 4.
- 2026-12-23 Q: Fifth plan review and Codex's third decision (spec revision 4 approved, plan not approved): the changes of round 4 had not reached the plan's files, because the edit failed unseen / Decision: see `reviews/plan-review-5.md`; the changes are in, with spec revision 5 for the count of windows.
- 2026-12-23 Q: Sixth plan review (Antigravity: no findings; Codex: 4) and Codex's fourth decision (spec revision 5 approved, plan not approved for one case) / Decision: see `reviews/plan-review-6.md`; spec revision 6.
- 2026-12-23 Q: Seventh plan review (Codex 3, Antigravity 2) and Codex's fifth decision (spec revision 6 approved, plan not approved for one rule that held a read back) / Decision: see `reviews/plan-review-7.md`.
- 2026-12-23 Q: Eighth plan review (Codex 3, Antigravity 1, none high) and Codex's sixth decision: "Plan: Approved", with two remarks for the build / Decision: see `reviews/plan-review-8.md`; the findings and remarks changed four tests and one step.
- 2026-12-23 Q: Third plan review and Codex's first decision (not approved), 11 findings / Decision: see `reviews/plan-review-3.md`; spec revision 3 for R1-S10, P2 without the asking, P3 with one guard for every read.
