# Tests of the SSH file that failed on a busy machine: the causes, the fix, and the review, round 18 (2026-12-24)

The tests: `tests/ssh.test.mjs`. On the author's Mac with ten busy processes beside its other work, runs of the whole file failed with "the server never became running" or "waited 15 s in vain", each after 15 s. In the night to 2026-12-24, of the 17 runs that were wholly under load, 12 did not pass with the file of that day's branch and 13 with the file of main; the line added to `code-review-11.md` on 2026-12-24 has those numbers. The change is to tests and their stand-ins. No file of the product changed.

"Under load" below means ten `yes` processes, each with its own time limit, on a Mac with 12 cores that had other work as well (macOS, Node 26.15, OpenSSH 10.6).

## The causes

Diagnosis: flaky tests, two causes, both in the tests. Root causes: confirmed on the author's Mac. In every failing run that was traced the worker did not ask an SSH server again by itself once it had failed, which is what the spec wants (R4-S8 of the first release's spec). No file of the worker had to change.

### 1. A limit that a test shortens also covers the making of a connection

Eight tests shorten the limit for an SSH server (`sshMs`, 20 s in the product) to 800 or 1500 ms, so that the time-out of their story comes soon. The worker's limit for a request begins before the connection is there, and a connection needs three starts of the SSH program: two `ssh -G` and one `ssh -W`. On a busy machine those three starts take longer than the shortened limit now and then, and then a request times out that the test's story needs answered. An SSH server that failed is not asked again by itself (R4-S8 of the first release's spec, and its risk "A hardware key asks for a touch for every new SSH connection"), so the test waits its 15 s in vain.

- Rate before the change: "a second window that opens while an SSH server is asked uses its connection, and one that times out is not asked again" alone under load failed 4 of 50 runs (2 of 20, then 2 of 30 with trace lines), all in the setup with "the server never became running".
- Trace of the two failing runs of the 30: the worker asked for the version with a limit of 800 ms and wanted a connection; the first `ssh -G` ran 647 and 464 ms later; the request timed out after 803 and 806 ms, before `ssh -W` had started; nothing was asked after that, and the server showed "Not answering: The server did not answer in time." In the 28 passing runs of the 30 the first reading was answered after 449 to 813 ms.
- One start of a newly written script that only starts Node, which is how the stand-in SSH program begins, on this Mac without added load: 225 to 246 ms for the first start of each of eight scripts, 61 to 71 ms for each later start.
- Probe, one variable: with the limit at 300 ms and no added load the test failed 5 of 5 in the same place. With the limit at 5000 ms under load it passed 30 of 30.
- The whole file, unchanged, under load on 2026-12-24: 4 of 10 runs failed, with 5 failing tests. Four were setups of the eight tests (three with 800 ms, one with 1500 ms). The fifth is cause 2. In those ten runs the worker made 1308 connections: from wanting one to its first bytes a median of 535 ms, 890 ms at the 90th percentile, 1982 ms at the 99th, 2387 ms at most. The longest were in tests whose stand-in host is slow on purpose. The 76 setups of the eight tests that were answered took 450 to 1254 ms.
- The same race inside a test's story: six of the eight tests, unchanged, 40 times under load with trace lines: 12 runs failed, with 15 failing tests. 13 were setups. Two were "waited 15 s in vain" at the last line of an "over SSH ... times out ... a pull" test, after a setup that worked:
  - "/api/tags times out before a pull ...": the refresh's reading timed out after 1502 ms as the test wants. A time-out ends the connection, so the reading that follows needed a new one: its two `ssh -G` ran 418 and 1177 ms after it was wanted, its `ssh -W` 1370 ms after, and the request timed out after 1505 ms. Probe: with the stand-in's `ssh -G` made 900 ms slow once the pull's reading has arrived, the unchanged test fails with the same message at the same line, and with five times the limit it passes.
  - "/api/ps times out after a pull ...": the pull's own connection needed 1645 ms to its first bytes, so the refresh's reading timed out (after 1501 ms) before the pull had ended, and not after it as the test's name says. A reading that fails is read again only when the list changed after it began, so this failure counted. Probe: with the stand-in Ollama holding the pull for 1800 ms, the unchanged test fails with the same message at the same line, and with five times the limit it passes.

Of the 87 failures of that night, `code-review-11.md` counts 85 waits of 15 s that ended in vain, 72 of them for a server to become running. None of them was traced. Their messages fit these causes; that each was one of them is not shown. The other 2 were not waits of 15 s and were not looked at here.

### 2. The stand-in `ssh` answered a reset connection as a refused one

"where the other side closes an unused connection, the server keeps its state, and only the selected one is read again" failed once in the ten runs above and 1 of 40 alone with its two neighbours under load, with "waited 15 s in vain".

- Trace of both failures: the worker sent its regular reading 19 and 77 ms before the connection was reported as lost. The stand-in Ollama never got that request, because the test had ended the socket in that moment. The worker reported "The SSH connection to gpu-box was lost.", and the server was Not connected from then on, which only a person ends.
- Why lost and not closed: the stand-in `ssh` wrote "channel 0: open failed: connect failed: Connection refused" and ended with 255 on every error of its connection to Ollama, also of one that stood. The worker takes an end with 0 and no answer begun for a closed connection and sends a reading that met it again; an end with 255 is a lost connection.
- Probe against the real client: three ways to end a connection that stood (reset when the request arrives; ended before the request; reset before the request). The real `ssh -W` of OpenSSH 10.6 against the test's sshd: exit 0 and nothing on stderr in all three. The stand-in before the change: exit 255 with the words above in the first and third. After the change: exit 0 and nothing in all three.

Another explanation that was looked at: processes left behind by earlier runs. On the Mac were 15 helper processes of the stand-in `ssh` that had been started on 2026-12-22 and had no parent any more, none from these runs. No failing trace shows one of them; they are a follow-up, not a cause that was found.

## The fix

1. `tests/ssh.test.mjs`, `short`: a shortened SSH limit is five times as long on every system (4000 and 7500 ms), as it has been on Windows since commit 6d4a528. The test "a slow connection has more time than an address, and a silent Ollama behind it is not answering" takes its limit from `short` as well (10 s on every system; it was 3 s outside Windows).
2. `tests/fake-ssh.mjs`: the stand-in ends with 0 and says nothing when a connection that stood gets an error. One that never stood is refused as before.
3. `tests/fake-ollama.mjs` has the rule `{ reset }`, and `tests/ssh.test.mjs` the test "a question that met a connection which Ollama reset is asked again", with the stand-in and with the real client. Before the change to the stand-in it failed with the stand-in and passed with the real client.
4. `tests/ssh.test.mjs`, the two window tests ("a second window that opens while an SSH server is asked ..." and "an SSH server whose regular reading times out while a second window opens ..."): after the time-out they also require that the worker says the server rests. That came from the review, round 20: what they counted before, `ssh -W` processes within 300 ms, comes too late on a busy machine to show a worker that connects again by itself.

The limit is a margin. It does not remove the race: a connection that needs more than 4 s still fails such a test. In the ten unchanged runs under load no connection of 1308 took more than 2.5 s. The cost: the eight tests take 60.0 s instead of 17.9 s on this Mac, and the ninth waits 10 s for its silent server instead of 3 s.

Seven changes to the worker were tried on the eight tests, the three "where the other side closes" tests, "a question that met the closing connection ..." and the new test, with main's files and with the first form of this change, each change alone, without the ten load processes. The changed tests fail wherever main's failed. The later forms only added requirements to three tests:

| Change to the worker | Main's tests | With this change |
|---|---|---|
| `fails` in `worker/state.mjs` marks an SSH failure from an older opening as old news | 2 tests fail | the same 2 |
| A reading after an operation tells about the server (`tells &&` out of `read`) | 1 | the same 1 |
| A reading that an operation overtook is not read again (the `continue` out of `read`) | 4 | the same 4 |
| A server that does not answer does not rest | the two window tests in 3 of 3 runs; "where the other side closes, a server that does not run is left alone" in 2 of 3 | the two window tests in 3 of 3; the third in 2 of 3 |
| A new window does not wait for the visit that goes on | 1 | the same 1 |
| A closed connection is taken for a lost one (`worker/ssh.mjs`) | 3 | the same 3, and the new test with both clients |
| A new window brings back a resting connection of the selected server | "a second window ..." in 3 of 3 runs | the same in 3 of 3 |

The ninth test, "a slow connection has more time than an address ...", was tried apart, two runs each: with a worker that gives SSH the limit of an address it fails in main's form and in this one; with a server that does not rest when it does not answer it passes in both.

The new test asks for a refresh where nothing else reads, with a model in the stand-in's memory. It requires that the two requests after the refresh are both `GET /api/ps` and that there is no third for the memory, that the stand-in Ollama saw exactly one more connection, that the server is running, and that the list of the memory is current and shows the model. What was tried on it: it passes on the worker as it is with both clients. With a worker that gives up where it should ask again it fails with both, and so it does with a closed connection taken for a lost one, with a second sending as POST, with a second answer that is thrown away, and with a third sending. With the stand-in as it was it fails with the stand-in and passes with the real client.

## Runs

All under load as described at the top. Other programs kept the Mac busy as well: its load average over one minute was 19 when the first run of the whole file began, 104 after the twentieth, and between 107 and 371 at the beginning and end of the batches after that.

- The whole file, 40 runs in four batches one right after the other (20, 4, 8 and 8), each run reading the tests as they were when it began: all 40 passed. The tests changed four times in that time, for the reviews: runs 1 to 3 had the form of round 19, runs 4 to 11 that of round 20, runs 12 to 14 that of round 21, runs 15 to 19 that of round 22, and runs 20 to 40 the last form. So the last form passed 21 times in a row. Each of the tests this change touches passed in every one of these runs in the form it had then.
- During the first 20 of these runs other tests of the same file ran beside them now and then, for the probes and trials above. That made the machine busier, not less busy.
- The tests this change touches, run together 20 times under load in the first form of the change (the eight with a shortened limit, the three "where the other side closes" tests, "a question that met the closing connection ..." and the new test): 20 of 20 runs passed. The later forms were run with the whole file only.
- The whole file before the change, same load, on 2026-12-24: 4 of 10 runs failed.
- `npm test`, twice after the runs under load had ended and their load processes were gone: exit 0 both times, 658 tests, 657 passed, 1 skipped, none failed. During the first the Mac was still coming to rest (load average over one minute 180 at its start, 18 at its end). At the start of the second it was 8, with 58 % of the processors idle.

## Round 18, review 1: Codex

Review: code review, round 18, of the first form of the change. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 1 finding (medium).

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The new test cannot tell a question that is asked again from the next regular reading: with the usual timings the memory is read every 50 ms, and that reading opens a second connection too | medium | Fixed | Reproduced: with a worker that gives up where it should ask again, the first form passed with both clients. The test now reads only when it asks for a refresh and requires that the two requests after it are both for the memory. With that worker it fails with both clients. The older test next to it on main, "a question that met the closing connection is asked again, and an answer that broke off is a loss", has the same shape and passed with that worker as well; it is not part of this change and is a follow-up. |

Tally: 1 fixed.

## Round 18, review 2: Antigravity

Review: code review, round 18, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 1 finding (low).

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | "a slow connection has more time than an address ..." kept a limit of its own, 3 s outside Windows, which three slow starts can overtake as well | low | Fixed | Reproduced as the finding says: with the stand-in host of its second server 1600 ms slow the test failed with `0 !== 1`. It takes `short(2000)` now and passes with that host. In the runs of the whole file under load that are on record this test never failed. |

Tally: 1 fixed.

## Round 19, review 1: Codex

Review: code review, round 19, of the second form. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 3 findings (1 medium, 2 low).

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | In "a second window that opens while an SSH server is asked ...", the 100 ms before the held answer is let go begin before the test has seen the request. The answer can be let go before the second window opens, and the test passes all the same | medium | Deferred | True: with the second window opened 500 ms late the test passes. The lines are main's and this change does not touch them; the race is the same with the old limit, and it lets a test pass where it should not, while this change is about tests that fail where they should not. A follow-up. |
| 2 | Keep the usual limit through the setup and shorten it afterwards, with a `connect` of the test's own | low | Not taken | The two failures inside a test's story (cause 1, last point) were found after this finding: there the shortened limit lost against a connection that is made after the setup, which a limit that is short only after the setup leaves as it is. Both probes pass with five times the limit. A `connect` of the test's own would also copy `open` of `worker/main.mjs` into the test, so that the eight tests no longer run the product's own wiring. |
| 3 | The new test compared the source ports of its two requests, and a port can be used again after a reset | low | Fixed | The test requires the two paths and exactly one more connection of the stand-in Ollama. Tried four ways, see "The fix". |

Tally: 1 fixed, 1 not taken, 1 deferred.

## Round 19, review 2: Antigravity

Review: code review, round 19, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings.

Tally: no findings. The new test changed after this review, for Codex's third finding; round 20 read that.

## Round 20, review 1: Codex

Review: code review, round 20, of the third form. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 2 findings (1 medium, 1 low); "The source supports both diagnoses, and the longer limits cover connection starts during setup and subsequent reads."

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The two window tests count only `ssh -W` processes 300 ms after the time-out, and a connection begins with two `ssh -G`. A worker that connects again by itself can pass on a slow machine | medium | Fixed | Reproduced under load with a worker whose server does not rest when it does not answer, the two tests, six runs: with main's files 6 of the 12 tests failed in the setup, which is the failure this change is about, and the other 6 passed; with the third form 12 of 12 passed. Without the ten load processes both had failed in 3 of 3 runs. So the gap was in main's tests, and the longer limit lets a run reach it more often. Both tests now require that the worker says the server rests, which another test of the file asks already. Under load: 4 of 4 runs pass on the worker as it is, and both tests fail in 6 of 6 runs on that worker. Not taken: the complete log of the SSH program within the 300 ms, because its first line is late on a busy machine as well (418 ms in a traced run). |
| 2 | The new test compared paths only, so a question that is asked again as POST would pass | low | Fixed | Reproduced: with the second sending made a POST the third form passed with both clients. Both requests have to be `GET /api/ps` now, and with that worker the test fails with both clients. |

Tally: 2 fixed.

## Round 20, review 2: Antigravity

Review: code review, round 20, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings; "This change may go on as it is."

Tally: no findings. Three tests changed after this review, for Codex's two findings; round 21 read that.

## Round 21, review 1: Codex

Review: code review, round 21, of the fourth form. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 2 findings (1 medium, 1 low); "The code supports both diagnosed causes, and the longer limits address the measured startup delays."

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | With the first question whether a process may start taken out of `open` in `worker/ssh.mjs`, the two `ssh -G` start for a server that rests, and the two window tests pass, because they do not count `ssh -G` | medium | Deferred | True, and the same with main's files: on that worker the two tests passed 3 of 3 runs in main's form and 3 of 3 in this one. One run of the whole file on that worker failed in two other tests. The gap is main's, it does not depend on the limit or on the machine's speed, and the recommendation, to watch process starts from the test's own process, is a new mechanism for the tests. A follow-up. |
| 2 | The new test could not tell a second answer that is thrown away, because both lists of the memory were empty | low | Fixed | Reproduced: with the second answer replaced by an empty list the fourth form passed with both clients. A model is in the stand-in's memory before the refresh now, and the list has to show it. With that worker the test fails with both clients. |

Tally: 1 fixed, 1 deferred.

From round 22 on a test of main that this change touches is changed for a failure on a correct worker that was reproduced, or where this change lets a wrong worker pass that main's test caught under the same conditions. A gap that main's test has as well is a follow-up. The new test and the stand-ins are this change's own and stay open to any finding.

## Round 21, review 2: Antigravity

Review: code review, round 21, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings; "This change may go on as it is."

Tally: no findings. The new test changed after this review, for Codex's second finding; round 22 read that.

## Round 22, review 1: Codex

Review: code review, round 22, of the fifth form. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 1 finding (low); "The worker code supports both reported causes, and the longer limits and new resting-state assertions address the reproduced failures."

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The new test looks at the first two requests only, so a worker that asks a third time over the new connection passes | low | Fixed | Reproduced: with a third sending after the second the fifth form passed with both clients. The test requires exactly two requests for the memory since the refresh now, and with that worker it fails with both clients. |

Tally: 1 fixed.

## Round 22, review 2: Antigravity

Review: code review, round 22, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings; the change "is ready to go on as it is".

Tally: no findings. The new test changed after this review, for Codex's finding; round 23 read that.

## Round 23, review 1: Codex

Review: code review, round 23, of the last form. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 1 finding (low); "The measured causes agree with the worker code, and the longer limits and resting-state assertions appear sound."

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A third request for the memory with a query string, `GET /api/ps?retry=2`, would not be counted, because the stand-in records the whole address and answers by its path | low | Rejected | The worker has no code that sends a query string: every path in `worker/ollama.mjs` is a fixed text (`/api/tags`, `/api/version`, `/api/delete`, `/api/ps`, `/api/pull` and the others), put behind the server's address as it is. The count is the one the file uses everywhere: `paths` in `tests/plugin.mjs` compares the whole path, 36 times in `tests/ssh.test.mjs`. A guard against a request that nothing can send is not added. |

Tally: 1 rejected.

## Round 23, review 2: Antigravity

Review: code review, round 23, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings; the change "may go on as it is".

Tally: no findings. The tests did not change after round 23.

## Approval

Codex (`gpt-6.3-astra`, effort high), delegated by the owner, read the frozen copy with the measurements above and the whole output of every review.

- First answer: "Not approved: commit, push and PR, because the public review record contains unsupported claims." It named three points: the numbers of the night to 2026-12-24 and the helper processes left behind were not in what it had been given, the range of the load averages was wrong, and the time of a start had been measured with a script that only starts Node, not with the stand-in. Seven sentences of this record were changed for it, and nothing else: the numbers of that night are those of `code-review-11.md` now and name it, the count of the helper processes is the one a listing of that day shows, the range is right, and the measurement is called what it was. It had found that every review's outcome is recorded as it was, and no private name, host or path.
- Second answer: "Approved: commit, push the branch fix/ssh-tests-under-load and open a pull request against main". The merge was not asked for; it is the owner's.

## Follow-ups

Not part of this change:

- "a question that met the closing connection is asked again, and an answer that broke off is a loss" passes on a worker that gives up where it should ask again (round 18, Codex 1).
- "a second window that opens while an SSH server is asked ..." can let its held answer go before the second window opens (round 19, Codex 1).
- The two window tests do not see an `ssh -G` that starts for a server that rests (round 21, Codex 1).
- 15 helper processes of the stand-in `ssh` from 2026-12-22 were still alive on the author's Mac on 2026-12-24. Which test leaves them is not known.
- In a failing run the limit ended while `ssh -G` was still starting, and the server showed "Not answering" and not "Not connected". Whether that is the wording the spec wants for a connection that was never made was not looked at.
