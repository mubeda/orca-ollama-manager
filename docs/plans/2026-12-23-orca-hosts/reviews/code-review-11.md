# A test that failed now and then: its cause, the fix, and the review, round 11 (2026-12-23)

The test: `tests/ssh.test.mjs`, "no process starts for a panel that was just closed". It failed with `4 !== 3`, one process more than expected, four times that are on record: twice on the author's Mac, once in GitHub's macOS run of commit 6a7c487 and once in GitHub's Windows run of commit 38882b2, which changed records only. The change is to this one test. No file of the product changed.

## The cause

Diagnosis: a flaky test. Root cause: confirmed on the author's Mac, a race in the test. The worker did what the spec allows.

- Rate before the change, the test run alone on the idle Mac: 4 failures in 110 runs.
- What the test did: it waited until no SSH process of the test was alive, closed the page, and required that no further process starts within 1 s.
- What a trace of the worker showed for a failing run, in times from the closing of the page: the worker asked whether a page is open and was told yes at -8 ms, began to prepare a connection, and wrote its log line right before its call that starts the SSH process at +126 ms. In the passing runs that were traced, the last question before the closing was more than 100 ms earlier and belonged to a reading over the connection that was still open.
- Why the closing fell there: a connection is ended when it was idle for 100 ms after its last answer, and its processes are gone shortly after that, which is what the test waited for. The next reading is due 300 ms after the last one began, when that one took less than 300 ms. A reading that needs a new connection took 200 to 215 ms on this Mac. So the end of the connection and the next reading fall within some 10 ms of each other. Mostly the next reading still finds the connection and uses it. When the connection has just ended, the reading begins to prepare a new one in the moment in which the test closes the page.
- The spec allows a process then, in R22 of the first release's spec: "An SSH connection that was being prepared at the closing can still open, and deliver a request that was given to it before the closing. No later request goes through it". The test above this one, "a connection that was being prepared when the panel closed carries no request", is about that case.
- Proof: a probe that forces the order (no process alive, then the next question of the SSH program for its configuration, then the closing) failed 5 of 5 with the old test; in each the preparation began 66 to 74 ms before the closing and the process started 59 to 67 ms after it.
- GitHub's two failures were not traced. They show the same assertion with the same numbers, which fits this cause; that it was this cause there is not shown.

Another explanation that was looked at: that the stand-in SSH program writes its log line late, so that a process from before the closing is counted after it. Refuted by the trace of the worker: in the failing run that was traced, the worker's log line right before its call that starts the process came 126 ms after the closing. An earlier probe fits it without proving it: the stand-in wrote into its log line when its own Node process had begun, which was 219 ms after the closing in the failing run of that probe. That number leaves out the time before Node began, so it is an estimate.

## The fix

The test keeps the order of the old test's passing runs and no longer leaves the closing to chance:

1. The last request of a round of reading, the one for the list of models, waits for its answer, which the test's Ollama holds back for longer than a pause. So the next round is due a whole pause, 300 ms, after the answer.
2. The answer is let go while the page is open. The connection idles out 100 ms later.
3. The page closes 200 ms after the test let the answer go. The worker's pause of 300 ms begins later, when it has the answer, so the next round is due 100 ms after the closing plus the time the answer took to arrive. Both are timers in one process, and the one that is due first runs first also when that process is held up, though less time can then lie between the two. The closing no longer waits for "no process alive".
4. The test counts every start of the SSH program so far, the questions for its configuration included, and requires the same count 1 s later. Then it requires that no process of the test is alive, which the old test required before the closing.

What changed in the test's numbers: its rounds are whole checks every 300 ms (`memoryMs`, which was 300 ms, is out of the way). The limit of 1 s is the old one. In the passing runs of the old test that were traced, the next reading was due some 190 ms after the closing; here it is 100 ms and what the answer takes to arrive.

- On the unchanged product, alone on the idle Mac: 0 failures in 100 runs.
- Six changes to the worker were tried on the old test and on this version. This version fails on all six in every run. Nothing is claimed for a change that was not tried.

| Change to the worker | Old test | This version |
|---|---|---|
| No question to the pages at all (`may` in `worker/ollama.mjs` says yes) | fails 3 of 3 | fails 5 of 5 |
| No question before a connection is made, the one before a request is sent stays | fails 3 of 3 | fails 5 of 5 |
| No question in the regular reading of the lists (`read` in `worker/state.mjs`), the one for the version stays | fails 3 of 3 | fails 5 of 5 |
| Before a connection is made, a page's word counts for 600 ms | fails 3 of 3 | fails 5 of 5 |
| Before a connection is made, a page's word counts for 250 ms | fails 4 of 5 | fails 5 of 5 |
| In the regular reading, a page's word counts for one pause between two checks | fails 5 of 5 | fails 5 of 5 |

There were six versions before this one, and the review rounds below are why. All closed the page while an answer was held. What was tried on them and passed where the old test failed: the first version, which held the first request of a round, on the second to the fifth change; the third, which held the answer after the closing, on the fourth and fifth; the fourth, with the next round 300 ms after the closing, on the fifth; the sixth, with the next round a whole pause of 150 ms after the closing, on the sixth. The sixth change was tried on the old test, the sixth version and this one only. Each of the first five versions passed 100 of 100 runs on the unchanged product, the sixth 5 of 5.

- Under CPU load from ten busy processes the old test did not fail in 30 runs, and neither did the first version. Why was not measured. Likely a reading then takes longer than the pause, so that the two moments no longer fall together; against that stands one of the two failures on the Mac, which came while two virtual machines ran their suites on it. So runs under load say whether the changed test fails on a product that is right, not whether the old race is gone.
- This version under that load, on a Mac with 12 cores that had other work as well (load average 109 at the end): alone, 0 failures in 30 runs. The whole file, `tests/ssh.test.mjs`, 20 times: 17 runs passed. In two runs one test failed, "an SSH server whose regular reading times out while a second window opens is not asked again, and that is no old news". In one run at least five failed, all of them tests about a reading that times out; the script kept the first five lines of that run, so it is not known whether more failed, nor whether this test was among them. Every failure that was kept is a test that stands before this one in the file, and so ran before it, and each ran for 15 s, which is how long the tests wait for something. These failures were not looked into, and the file was not run under load on `main` to compare.
- Added on 2026-12-24, after pull request 4 was merged (49ffeab), about a run that ended before the merge; the test and the lines above are as they were. The whole file was run again under the same kind of load: the file as the branch of pull request 4 had it and the file as `main` had it before the merge, in turns, 20 times each, with every failing test kept. The ten load processes ended during run 18 of the branch's file, so the first 17 runs of each side were wholly under load: 12 of those 17 did not pass with the branch's file, 13 of 17 with the file of `main`. Run 18 of the branch's file did not pass; the five runs after it passed (two of the branch's file, three of the other). This test failed in none of the 40 runs, in its old form in the file of `main` and in this version in the branch's, and each run that did not pass counted 76 tests. The 87 failures are in twelve other tests, eight of them with the branch's file, eleven with the file of `main`, seven on both sides; 85 were waits of 15 s that ended in vain, 72 of them for a server to become running. So the file does not pass 20 times in a row under load, which the brief of this task had set as a measure, and it did not before this change either. Why those tests fail under load was not looked into. The run of 17 of 20 above kept only part of its output and says nothing against this one.
- `npm test` on the idle Mac, once: exit 0, 656 tests, 655 passed, 1 skipped, none failed.

## Round 11, review 1: Codex

Review: code review, round 11, of the first version of the fix, which held the answer of `/api/ps`. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 2 findings (1 medium, 1 low); "The traced failure fits R22 and supports the diagnosis of a race in the old test."

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The held request is the first of a round. After its answer the next request of the round goes over the connection that is still open, and waits there for the closed page. A worker that no longer asks before it makes a connection would pass | medium | Fixed | Reproduced: with that question taken out, the first version passed 3 of 3 and the old test failed 3 of 3. The second version held the last request of a round, and its answer ended the connection, as the finding recommends. With it, and with the last version, the test fails on that worker in every run. |
| 2 | The record says that the process began 219 ms after the closing by its own clock, and the measurements given to the reviewers hold only the worker's +126 ms | low | Fixed | Both numbers were measured, in two failing runs with two probes, and the record did not say so. It now names each run and how its number was taken (and since round 14, which of the two is the proof). |

Tally: 2 fixed.

## Round 11, review 2: Antigravity

Review: code review, round 11, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 2 findings (1 medium, 1 low); the diagnosis "is sound", and the changed test removes the race "without introducing a new false failure on a correct product".

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | After the held answer the round stops at its next request, the one for the version, for as long as the test waits. So the loop never comes to a new round, and a regular reading that no longer asks the pages would pass | medium | Fixed | Reproduced as the finding says: with the question taken out of `read` only, the first version passed 3 of 3 and the old test failed 3 of 3. Fixed in the second version with the first of the two ways the finding names (hold `/api/tags`, the last request, and end the connection with its answer). It, and the last version, fail on that worker in every run. The sentence of this record that the test "still catches the defect it is there for" rested on one change to the worker; the table above replaces it. |
| 2 | The +219 ms of the record contradicts its own +126 ms | low | Fixed | The same as Codex's second. |

Tally: 2 fixed.

## Round 12, review 1: Codex

Review: code review, round 12, of the second version of the fix. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 3 findings (2 medium, 1 low); "Holding `/api/tags` removes the traced race, and the worker handles the complete closing response normally."

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | An answer that ends the connection takes another way through the worker than a connection that idles out, which is what the old test had before its next reading | medium | Fixed | True: `worker/ssh.mjs` reports the first as closed and the second as ended. Since the third version the answer no longer ends the connection. It is held longer than a pause, so the next round is due a whole pause after it and the connection idles out first, as the finding recommends. That the connection is gone by then shows in the second row of the table: a worker that does not ask before it connects starts a process, in every run. |
| 2 | The old test had waited for the idle time before its second of watching, so on a slow machine the new one can end before a process that should not start has written its log line | medium | Fixed | Since the third version the test counts every start of the SSH program, as the finding recommends. The question for the configuration comes first when a connection is prepared, so a wrong start shows earlier than its process did. The limit of 1 s stays. |
| 3 | The record gives a reason for the runs under load that was not measured, and one failure on record came under load | low | Fixed | True. The sentence now says that it was not measured, what is likely, and what stands against it. |

Tally: 3 fixed.

## Round 12, review 2: Antigravity

Review: code review, round 12, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings; the change and the record "may go on as they are".

Tally: no findings. The test changed after this review, for Codex's first two findings; round 13 read that.

## Round 13, review 1: Codex

Review: code review, round 13, of the third version of the fix. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 2 findings (1 medium, 1 low); "The revised test removes the traced race", and no new false failure on the unchanged worker was found by inspection.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The answer was held after the closing, so the next connection was due 700 ms after it. A worker that lets a page's word count for 600 ms before it connects would pass, and the old test caught it | medium | Fixed | Reproduced with the change the finding names (`may(options, 600)` before a connection): the third version passed 3 of 3, the old test failed 3 of 3. In the fourth version the answer was held while the page was open, and the closing and the release were one step, as the finding recommends. That version failed 3 of 3. The sentence that the test catches what the old one caught now names the four changes that were tried. |
| 2 | The record takes the idle limit of 100 ms for the moment at which no process is alive. The processes can live on after it, on Windows above all | low | Fixed | True: the limit starts the ending, and the test polled every 10 ms for the processes to be gone. The sentence says so now. |

Tally: 2 fixed.

## Round 13, review 2: Antigravity

Review: code review, round 13, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings; the change and the record "may go on as they are".

Tally: no findings. The test changed after this review, for Codex's first finding; round 14 read that.

## Round 14, review 1: Codex

Review: code review, round 14, of the fourth version of the fix. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 4 findings (1 medium, 3 low); "The held answer removes the traced race, and I found no new false failure on the unchanged worker by inspection."

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The next connection is due 300 ms after the closing, and in the old test it was some 190 ms. A worker that lets a page's word count for 250 ms before it connects would pass | medium | Fixed | Reproduced with `may(options, 250)` before a connection, five runs each: the fourth version passed 5 of 5, the old test failed 4 of 5. In the fifth version the rounds of the test came every 150 ms, which is still more than the idle time, as the finding recommends. It failed 5 of 5, and so does the last version, where the next round is due 100 ms after the closing. Not taken: a fresh word of the page right before the closing. The page is asked every 100 ms in this test, and the five runs did not need it. |
| 2 | The old test required that the SSH process and its helper are gone, and the new one only counts starts | low | Fixed | Since the fifth version the test requires it again, after its second of watching. |
| 3 | The +219 ms of the first probe is taken from the stand-in's own running time and leaves out what came before its Node began, so it is no second proof | low | Fixed | True: the stand-in is started through a shell. The record now calls the number an estimate and gives the worker's trace as the proof. |
| 4 | The record says that the test counts and then closes; the test closes and then counts | low | Fixed | The sentence had the test's order from then on; the description of the last version has its own. |

Tally: 4 fixed.

## Round 14, review 2: Antigravity

Review: code review, round 14, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings; "This change may go on as it is."

Tally: no findings. The test changed after this review, for Codex's first two findings; round 15 read that.

## Round 15, review 1: Codex

Review: code review, round 15, of the fifth version of the fix. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 3 findings (2 medium, 1 low).

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Before it holds the answer, the test waits for two more starts of a process. With rounds every 150 ms, a round over the open connection that takes more than 50 ms keeps that connection from idling out, and the wait runs into its limit on a product that is right | medium | Fixed | The arithmetic holds, and the 100 runs on a fast, idle Mac could not show it. The wait is gone: the answer is held right after the setup, and the held round is what makes the next one need a new connection. The rounds come every 300 ms again. |
| 2 | The next round begins a whole pause after the closing, so a worker that takes the pause between two checks for the time a page's word counts would pass, and the old test caught it | medium | Fixed | Reproduced with the change the finding names (`within = timings.checkMs` in `read`): the old test failed 5 of 5, the sixth version passed 5 of 5. The page now closes inside the pause, at a set time before the next round, as the finding recommends. The guard it asks for is the order of two timers in one process (point 3 above) and a line that fails when the pause is not longer than that time. The last version fails 5 of 5. |
| 3 | "The next round comes sooner than in the old test" holds for the traced passing runs only; and 100 runs are given for each earlier version, which the measurements handed to the reviewers held for one | low | Fixed | The sentence names the traced passing runs. The earlier counts are true, each version was run 100 times, and the reviewers are told so now. |

Tally: 3 fixed.

## Round 15, review 2: Antigravity

Review: code review, round 15, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 1 finding (low); the change to the test "is sound".

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Three outcome notes of rounds 11 and 12 say "3 of 3" for the later versions, and the table says 5 of 5 for the last | low | Fixed | The three notes say "in every run" now. |

Tally: 1 fixed.

After round 15 the test is changed only for a failure on a product that is right that was reproduced, or for a change to the worker that the old test caught in every run. Anything else is recorded as not taken.

## Round 16, review 1: Codex

Review: code review, round 16, of the last version of the fix. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 2 findings (1 medium, 1 low); "The held answer removes the traced race under normal timer operation."

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A worker in which the selected server rests once its connection has idled out (`follow?.id !== entry.id` taken out of `onEnd` in `worker/state.mjs`) would pass, because the test no longer waits for two more connections | medium | Not taken | Tried, five runs: the test fails 5 of 5 on that worker, as the old test does. The output of one of those runs was read: there the test failed at its wait for the request that it wants to hold. Why the other four failed was not read. So the order of events that the finding traces from the source is not ruled out; it did not let the worker pass in five runs. In one run of the whole file with that worker, 5 of its 76 tests fail, this one among them. |
| 2 | The 100 ms between the closing and the next round are not exact: the test's timer begins when it lets the answer go, the worker's pause when it has the answer. And "nothing waits for no process alive" is not true of the last line | low | Fixed | Point 3 above gives both beginnings and says what holds when the process is held up. The sentence now says that the closing no longer waits. |

Tally: 1 fixed, 1 not taken.

## Round 16, review 2: Antigravity

Review: code review, round 16, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 1 finding (low); the change to the test "is sound", and "No regression in defect detection relative to the old test was found."

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | "Nothing waits for no process alive any more" contradicts the next point and the test's last line | low | Fixed | The same sentence as in Codex's second finding. |

Tally: 1 fixed. The test did not change after round 16.

## Approval

Codex (`gpt-6.3-astra`, effort high), delegated by the owner, read the frozen copy with the measurements above.

- First answer: "Not approved: commit, push and pull request, because `code-review-11.md:154` attributes all five failures to the held-request wait when only one failure’s output was inspected, and lines 11 and 17 report +126 ms as the process start when it was the log immediately before `spawn`." Those three sentences were changed, and nothing else.
- Second answer: "Approved: commit, push the branch fix/ssh-closed-panel-test and open a pull request against main". The merge was not asked for; it is the owner's.

## Round 17, after the merge: the line about the load run, and two other records

What was reviewed: the line added to "The fix" above about the load run of the night to 2026-12-24, one clause in `docs/verification.md`, and three lines appended to the log in `progress.md`. Records only; no code and no test.

Review 1. Review: code review, round 17. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 1 finding (low); "The load-run counts match the supplied output".

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The added line says it was added before pull request 4 was merged; the merged file does not hold it | low | Fixed | True: the run ended before the merge, the line was written after it. The line says so now. |

Review 2. Review: code review, round 17, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 2 findings (1 medium, 1 low).

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The same sentence as Codex's finding; and "this branch" and "here" against `main` no longer fit once `main` holds the merged test | medium | Fixed | True. The line names the file as the branch of pull request 4 had it and the file as `main` had it before the merge. |
| 2 | "The owner's measure", with a quote, is on record nowhere in the repository | low | Fixed | Searched `docs/` and `README.md`: the words stand in no record. The measure comes from the brief of this task, which the owner started; the line says that, without a quote and without giving it to the owner as a word of theirs. |

Tally of round 17: Codex 1 fixed; Antigravity 2 fixed.
