# Progress: Ollama Manager for Orca

Plan: plan.md
Spec: spec.md (sha256 6ff592be47e8)
Plan status: Approved 2026-12-21
Plan review: codex gpt-6.3-astra high (cross-vendor); antigravity gemini-4-neon-high (cross-vendor), two rounds, reviews/plan-review-1.md and plan-review-2.md
Written by: claude
Executor: mstack-build
Code writer: claude
Branch: feat/ollama-manager-plugin

| Task | Title | Phase | State | Owner | Note |
|---|---|---|---|---|---|
| 1.1 | Ollama client | 1 | Closed | claude | |
| 1.2 | Certificates are trusted as the computer trusts them | 1 | Closed | claude | |
| 1.3 | Server list, addresses and tokens | 1 | Closed | claude | |
| 1.4 | Worker that watches servers while a panel is open | 1 | Closed | claude | |
| 1.5 | Panel with servers and forms | 1 | Closed | claude | |
| 1.6 | Panel with models, details and models in memory | 1 | Closed | claude | |
| 2.1 | Pull models | 2 | Closed | claude | |
| 2.2 | Update and delete models | 2 | Closed | claude | |
| 2.3 | Load and unload models | 2 | Closed | claude | |
| 2.4 | Status bar and notifications | 2 | Closed | claude | |
| 3.1 | SSH command that nothing can loosen | 3 | Closed | claude | |
| 3.2 | SSH servers in the panel | 3 | Closed | claude | |
| 3.3 | Start and stop Ollama on this computer | 3 | Closed | claude | |
| 4.1 | README, images and tests on three systems | 4 | Closed | claude | |
| 4.2 | Seen working in Orca on three systems | 4 | Closed | claude | Every cell of docs/verification.md has its result or says why it is pending. Acceptance stays pending for macOS and Windows, see the log |

## Log

- 2026-12-21 Plan drafted in Claude Code.
- 2026-12-21 Two review rounds by Codex and Antigravity, all findings handled.
- 2026-12-21 Plan approved by Codex, delegated by the user.
- 2026-12-21 Executor: mstack-build. Code writer: claude, one branch, tasks one after another.
- 2026-12-21 1.1 Closed. Executed by: claude. Evidence: node --test tests/ollama.test.mjs; reviewed by Codex and Antigravity, reviews/code-review.md. Commits: 0fe48d9.
- 2026-12-21 1.2 Closed. Executed by: claude. Evidence: node --test tests/trust.test.mjs, the Windows part also on Windows; reviewed by Codex and Antigravity, reviews/code-review.md. Commits: f29567f.
- 2026-12-21 1.3 Closed. Executed by: claude. Evidence: node --test tests/servers.test.mjs; reviewed by Codex and Antigravity, reviews/code-review.md. Commits: bd103c7.
- 2026-12-21 1.4 Closed. Executed by: claude. Evidence: node --test tests/worker.test.mjs, 68 pass; reviewed by Codex and Antigravity, reviews/code-review.md. Commits: bdd981b.
- 2026-12-21 1.5 Closed. Executed by: claude. Evidence: npm test, 182 pass; reviewed by Codex and Antigravity, reviews/code-review.md. Commits: 7a50201.
- 2026-12-22 1.6 Closed. Executed by: claude. Evidence: npm test, 212 pass; reviewed by Codex and Antigravity in two rounds, reviews/code-review.md. Commits: aa2cdf5.
- 2026-12-22 2.1 In progress.
- 2026-12-22 2.1 Closed. Executed by: claude. Evidence: npm test, 265 pass; reviewed by Codex and Antigravity in two rounds, reviews/code-review.md. Commits: d545dbb.
- 2026-12-22 2.2 Closed. Executed by: claude. Evidence: npm test, 285 pass; reviewed by Codex and Antigravity, reviews/code-review.md. Commits: f10505a.
- 2026-12-22 2.3 Closed. Executed by: claude. Evidence: npm test, 312 pass; reviewed by Codex and Antigravity, reviews/code-review.md. Commits: 56f5460.
- 2026-12-22 2.4 In progress.
- 2026-12-22 2.4 Closed. Executed by: claude. Evidence: npm test, 338 pass; orca plugin validate, exit 0; reviewed by Codex and Antigravity, reviews/code-review.md. Commits: 1bb14ea.
- 2026-12-22 3.1 In progress.
- 2026-12-22 3.1 Closed. Executed by: claude. Evidence: npm test, 378 pass; its tests also on Linux (31 pass) and Windows (25 pass, 6 need sshd or file modes); reviewed by Codex and Antigravity, reviews/code-review.md. Commits: 321d4e5.
- 2026-12-22 3.2 In progress.
- 2026-12-22 3.2 The part of the worker is done. Executed by: claude. Evidence: npm test, 438 pass; its tests also on Windows (46 pass, 7 need sshd; one test was corrected there and is run again with the next part); reviewed by Codex and Antigravity, reviews/code-review.md. Other than planned: Node's agent ends unused connections itself, so there is no use(); the connection is a Duplex of its own; Save starts a connection; the kind of a saved server cannot be changed. Commits: 5e075b7.
- 2026-12-22 3.2 Closed. Executed by: claude. Evidence: npm test, 461 pass; the SSH tests also on Linux (60 pass) and Windows (0 fail, those with the real server need sshd there); reviewed by Codex and Antigravity, reviews/code-review.md; the fixes of that review are read again with 3.3. Commits: 5e075b7, e817e25.
- 2026-12-22 3.3 In progress.
- 2026-12-22 3.3 Closed. Executed by: claude. Evidence: npm test, 500 pass; its tests also on Linux (66 pass with those of the SSH command) and Windows (27 pass, 5 for other systems); reviewed by Codex and Antigravity, reviews/code-review.md; the fixes of that review are read again with 4.1. Other than planned: the download address and the service's command use the field `command`, `canStop()` and `note()` are part of `about()`, and Stop names the start that it ends. Commits: dc6eb47.
- 2026-12-22 4.1 In progress.
- 2026-12-22 4.1 Closed. Executed by: claude. Evidence: npm test, 510 pass; its changed tests also on Linux and Windows, except the last fixes of Antigravity's review, which run there with the workflow; reviewed by Codex and Antigravity, reviews/code-review.md; the fixes of that review are read again with 4.2. The workflow and the script that changes trust run for the first time after the push. Commits: 3934bdc.
- 2026-12-22 4.2 In progress.
- 2026-12-22 4.2 Steps 1, 2 and the script of step 4 are done, and docs/verification.md is written with what is pending. Evidence: npm test, 512 pass; 20 pictures, judged met by both reviewers; the check copy passes orca plugin validate and was tried whole with Orca's Node. Open: the checks in Orca itself, which need the user's own yes (P12), and the first run of the workflow. Commits: 4759c1b.
- 2026-12-22 Spec revision 4 (R4-S9) approved by Codex, delegated by the user.
- 2026-12-22 The whole branch was reviewed in seven rounds by Codex and Antigravity, reviews/code-review.md, and the findings are closed. Evidence: npm test, 521 pass, also with three runs at once; the tests without a browser on Linux, all pass. 4.2 stays In progress: what is open needs the user's own yes (loading the plugin into Orca, starting a real Ollama, installing Orca on the two other systems). The workflow runs for the first time after the push. Commits: 164cc1c.
- 2026-12-22 The fixes of the whole-branch review are pushed, and the pull request is open. Commits: 5585583. The first runs on GitHub's machines: Ubuntu 522 pass and 1 fail, Windows 506 pass and 1 fail, both fixed in the next batch; no macOS machine was given.
- 2026-12-22 4.2 The plugin was seen working in Orca 1.4.317 on Linux and on Windows, in test profiles. It showed that Orca does not end the requests of a closed panel, so the worker asks the page before it acts: spec revision 5 and plan P2, approved by Codex, delegated by the user. Evidence: npm test, 598 pass; reviewed by Codex and Antigravity in 23 rounds and once more as a code review of everything with the spec and the plan, reviews/code-review.md; commit and push approved by Codex. Open: the last look at the closed panel in the machines with this code, docs/verification.md with the results, and the plugin in Orca on macOS with a real Ollama, which needs the user's yes.
- 2026-12-22 4.2 GitHub's run of 13b7997 was red on all three systems, and the first verification ended with "Issues found" because of it. Ubuntu: every step passed, npm test with 598 pass, and the job was cancelled, because tests/trust-system.mjs left the roots of a public authority as not trusted and GitHub's own program reports to hosts of that authority; the script puts back what it changed. Windows: npm test did not end and no log was kept; each test and each program that a test waits for has a time limit now, and the run ends when every test has ended. macOS: no machine was given. Evidence: npm test, 598 pass; reviewed in six rounds by Codex and Antigravity, reviews/code-review.md. Open: a run on GitHub with these changes, which names what waits on Windows.
- 2026-12-22 4.2 GitHub's run of aee6331 ended by itself on Ubuntu and on Windows. Ubuntu: npm test with 598 pass, and every check of tests/trust-system.mjs, which puts the roots back. Windows: npm test with 581 pass, 0 fail and 18 left out (12 need an SSH server), and every check of tests/trust-system.mjs, for the first time. macOS: the job waited 15 minutes for a machine and was cancelled, with GitHub's note that no machine of that kind took it, so the run as a whole counts as failed. docs/verification.md and the README have the results. Open: macOS on GitHub's machine; a connection to a real SSH host from Orca on Windows, of which only the way to an error was seen; the plugin in Orca on macOS and one start of a real Ollama, which need the owner's yes.
- 2026-12-22 4.2 GitHub's run of 727c707, which changed only documents, failed on Windows in one test of 599: an SSH server was not running after 15 seconds, in a test that gives SSH 0.8 seconds. The first reading of a server waits for a program to start, which can take longer on Windows. The five places in tests/ssh.test.mjs that shorten this limit to 0.8 or 1.5 seconds now give five times as long there. Evidence: on macOS the same error with a stand-in that is 1 second slower, and none with a limit of 4 seconds; the file whole on Windows, 69 pass, 0 fail, 7 left out, on a machine less busy than before; on macOS 76 pass. Ubuntu passed again, and macOS got no machine again. Open: as in the line before, and a run on GitHub with this change.
- 2026-12-22 4.2 GitHub's run of 6d4a528: Windows and Ubuntu passed, and the macOS job got a machine for the first time, with macOS 26. npm test passed there with 598. tests/trust-system.mjs failed at its first step on macOS: the right to change trust was refused, as macOS does since version 15 where nobody can answer a question. The script now goes on after that refusal and lets the first change decide; if macOS refuses that, too, the run says so with a warning and does not fail, and the check stays pending for macOS. Open: what that run shows.
- 2026-12-23 4.2 GitHub's run of 9c9914c: its macOS 26 machine refuses the right to change trust and changes trust all the same. The script's first change worked, and its reading back failed: macOS writes no result for a trusted root, and the script asked for one. The reading takes a setting without a result as a trusted root now, and the path that ended the run without failing is taken out again. Windows and Ubuntu passed. Open: what the rest of the macOS part does, which has never run.
- 2026-12-23 4.2 GitHub's run of 3004ec2 is green on all three systems, for the first time. macOS 26: npm test with 598 pass, and every check of tests/trust-system.mjs, also trust for one host only, with the roots put back. The macOS job got a machine in the second try. Windows: 581 pass, as in the two runs before. docs/verification.md and the README have the results. Open in 4.2: the plugin in Orca on macOS and one start of a real Ollama, which need the owner's yes, and a connection to a real SSH host from Orca on Windows.
- 2026-12-23 4.2 GitHub's run of d0d5bc7, documents only: Windows and Ubuntu passed, macOS failed in one test of the page, which looked at the Add server form in the moment between the new row and the answer that closes the form. The test waits for the form to close now. Open: what the next run shows.
- 2026-12-23 4.2 Closed, by its Done when: every cell of docs/verification.md has a dated result or says why it is pending. Executed by: claude. Evidence: with the owner's yes the plugin itself was seen in Orca on macOS with Ollama on the same computer, over SSH and by an address, each Running with its models; Ollama was started with the request that Start sends, and nothing was pulled, updated, deleted or loaded. The check copy showed Start and Stop, a pull with its progress, a saved token that the worker could read again after a restart and that is in clear text in no file of Orca's two folders, and no request in 45 seconds after its panel had closed but the one reading after the pull ended. No button was pressed: the requests went with orca plugin dev request. Step 6: the test servers and the token are removed, the copy is unloaded, and what the check had started is ended; the plugin itself stayed loaded. Pending, so acceptance stays pending there: on macOS a click on the status bar item and on Copy, the notification, the sidebar hidden and the light theme; on Windows a real SSH host. Open against point 6 of the end-to-end verification: three sshd of the tests' own helper had stayed behind and were ended; what left them is not found. GitHub's run of ece01eb was green on all three systems, macOS in the third try: one test with a time limit of 400 ms took 544 ms there once, and once GitHub had no machine. Reviewed by Codex and Antigravity, reviews/code-review.md. Commits: 4759c1b to ece01eb, and the one with this line.
- 2026-12-25 The wording about sources in the spec is shorter, at the owner's request. No requirement, scenario, limit or decision changed. sha256 44f4690cfe2f is df8c71c3451e now.
- 2026-12-25 The hours of these lines and details of the machines are left out, at the owner's request. In the spec that is two places about the machines of the checks; no requirement, scenario, limit or decision changed. sha256 df8c71c3451e is 6ff592be47e8 now.
