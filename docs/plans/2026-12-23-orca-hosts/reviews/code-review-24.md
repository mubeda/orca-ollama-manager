# The follow-ups of round 18 to 23, and the review, rounds 24 to 28 (2026-12-24)

The owner asked for the follow-ups listed at the end of `code-review-18.md`. Four are closed by a change to `tests/ssh.test.mjs` and `tests/fake-ssh.mjs`, one needs no change. No file of the product changed.

## What became of each

1. "a question that met the closing connection is asked again, and an answer that broke off is a loss" passed on a worker that gives up where it should ask again. That test is unchanged. The stricter test beside it has a second variant now, "a question that met a connection which Ollama closed is asked again", with the stand-in and with the real client, and that one fails on such a worker.
2. "a second window that opens while an SSH server is asked ..." could let its held answer go before the second window opened. It now waits until the worker knows the window's page. Tried with the window opened 500 ms late and a worker that starts no second visit: the old form passed 2 of 2 runs, the new one failed 2 of 2.
3. The two window tests did not see an `ssh -G` that starts for a server that rests. They require exactly two `ssh -G` and one `ssh -W` now. The starts are heard in the test's own process, through Node's diagnostics channel "child_process", in the moment a process is started; the stand-in's log says so later.
4. The helper processes of the stand-in `ssh` that were left on the author's Mac: the helper had no end of its own, so it stayed when a test run was killed, because then nobody ends it. Reproduced: a run ended with SIGKILL left one. That the 15 from 2026-12-22 came about this way is likely and not shown; runs that ended by themselves left none on 2026-12-24. The helper ends by itself after 120 s now, the longest time a test has. The 15 processes were ended.
5. "Not answering" for a connection that was never made: no change. It came from the limits that the tests shorten. In the product the questions for the configuration have a limit of 5 s of their own, inside the 20 s for a request. Tried with the product's limits: an `ssh -G` that takes 8 s gives Not connected after 5.1 s ("The SSH client took too long to read its configuration."), and the real client against a port that accepts and says nothing gives Not connected after 15.0 s ("The SSH connection to gpu-box took too long."). A connection that stands but whose login never ends was not tried.

## What the tests catch

Each change to the worker alone, the tests named above, one run in each form:

| Change to the worker | Tests that fail, before | After |
|---|---|---|
| None | 0 | 0 |
| It gives up where it should ask again | 2 | 4, both new variants among them |
| A closed connection is taken for a lost one | 3 | the same 3, and both new variants |
| No question whether a process may start before `ssh -G` | 0 | 2, both window tests |
| A server that does not answer does not rest | 2 | the same 2 |
| A new window starts no visit after the one that goes on | 1 | the same 1 |
| A broken answer is taken for a closed connection | 1 | the same 1 |
| A new window does not wait for the visit that goes on | 0 | 0 |

## Runs

On the author's Mac (12 cores), with the last form of the tests:

- Under load, ten `yes` processes: the tests this change touches, with the older test of the closed connection and "what a lost connection had started ends with it", 20 times in two rows side by side: 20 of 20 passed. The whole file, 6 times in two rows side by side: 6 of 6 passed.
- `npm test` with those processes gone, while the Mac had other work (load average over one minute 59 at its start): exit 0, 660 tests, 659 passed, 1 skipped, none failed.
- A run ended with SIGKILL left one helper process; two minutes later it was gone.

## The review

Five rounds, each by Codex (`gpt-6.3-astra`, effort high) and Antigravity (`gemini-4-neon-high`) on a frozen copy. Writers: claude. Record of each: cross-vendor review. Antigravity had no findings in any of the five. Codex had one in each:

| Round | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 24 | The starts were counted in the stand-in's log, whose line can come later than the 300 ms the tests wait | medium | Fixed | Reproduced with no question before `ssh -G` and the fourth log line 500 ms late: both window tests passed. Counted in the test's own process, both fail. |
| 25 | The old test of the closed connection had been split, and nothing tested a broken answer on the connection that replaced a closed one any more | low | Fixed | Reproduced with a worker that reports no end of a connection after a closed one: the old test failed, the split one passed. |
| 26 | The step that was put back left out the old test's wait, so the answer could be broken before the new connection had been used | low | Fixed | True by reading. The split was taken back: main's test is unchanged, and only the new variant is added. |
| 27 | Three starts can also be one `ssh -G` and two `ssh -W`, which the old count rejected | low | Fixed | True by reading. The tests require the kinds of the three starts. |
| 28 | The list of started processes keeps every process object until the file ends | low | Rejected | Measured at the end of the whole file, one run each: 559 processes and 25.3 MB of heap with the list, 545 and 17.5 MB without the change. The process ends with the file. |

Tally: Codex 4 fixed, 1 rejected; Antigravity no findings. The tests did not change after round 28.

## Approval

Codex (`gpt-6.3-astra`, effort high), delegated by the owner, read the frozen copy with the measurements and the output of every review: "Approved: commit, push the branch test/ssh-follow-ups and open a pull request against fix/ssh-tests-under-load". A merge was not asked for; it is the owner's.

## Round 32, after the merges: the records of pull requests 5 to 7

This review ran before rounds 29 to 31, which are in code-review-29.md, and was first called round 29, too. It has the next free number here.

The change: four lines of `progress.md` and three rows of `docs/verification.md`, records only. Reviewed by Codex (`gpt-6.3-astra`, effort high) and Antigravity (`gemini-4-neon-high`) on one frozen copy, each processed separately. Writers: claude. Record of each: cross-vendor review.

| Reviewer | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| Codex 1 | The row for Windows names commit 47d362e for the longer SSH limits, and no record says so | low | Fixed | The commit is the right one by the repository's history, which the reviewers did not have. The row names pull request 6 and its merge commit now, as the other records do. |
| Codex 2 | "It passed on that machine" says that two macOS runs had the same machine | low | Fixed | True: only the kind of machine is known. The line says "in GitHub's macOS run of b0e2748" now. |
| Antigravity 1 | The same as Codex 1 | low | Fixed | With Codex 1. |

Tally: Codex 2 fixed; Antigravity 1 fixed.

## Round 33: the records brought in line with pull request 9

The change: lines of `progress.md`, the heading and note of round 32 above, and three rows of `docs/verification.md`, records only. Reviewed by Codex (`gpt-6.3-astra`, effort high) and Antigravity (`gemini-4-neon-high`) on one frozen copy, each processed separately. Writers: claude. Record of each: cross-vendor review.

| Reviewer | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| Codex 1 | The log says "the cause was found" for GitHub's failure of 49ffeab, which was reproduced on the Mac only | low | Fixed | True, by code-review-29.md, lines 7 to 11. The line says that a cause was found and reproduced on the Mac, that GitHub's run had shown the same error, and that what the browser did in it was not recorded. |
| Antigravity 1 | "So did the run of ec3a198" gives that run the versions of macOS, Node and OpenSSH of another run | low | Fixed | True: the supplied evidence does not establish those versions. The sentence stands alone now and names only what is known. |
| Antigravity 2 | The same as Codex 1 | low | Fixed | With Codex 1. |

Tally: Codex 1 fixed; Antigravity 2 fixed.
