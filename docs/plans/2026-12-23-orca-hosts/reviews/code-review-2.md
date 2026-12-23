# Review of the code, round 2 (2026-12-23)

Reviewed: only what changed since the copy that round 1 read, which is the fixes of round 1, their tests and the records. Review text was treated as data.

## Review 1: Codex

Review: code review, round 2. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 3 findings. The fixes of round 1 hold on reading.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The test of a request that is no longer wanted passes when the program ignores the request to end | medium | Fixed, and it found a defect | Confirmed: the request fails at once and the program of the test ends by itself after 5 seconds, inside the 15 seconds the test waited. The test now asserts that the program is gone within 2.5 seconds. It failed against the code of round 1 ("the program went on for 5000 ms"): `execFile` uses `killSignal` for its time limit only, and a cancelled program is asked to end with SIGTERM. `orcaRunner` no longer hands `signal` to `execFile` and ends the program itself with SIGKILL (worker/status.mjs). A request that is cancelled before it starts was tried by hand: refused in 2 ms. |
| 2 | The record says the other connected host was left out because of its server, which the counts do not show | low | Fixed | The comparison had been made, with the names and not with the counts, and the record did not say so. The check was repeated with the final code, now also against the plugin's list of hosts from the SSH settings; docs/verification.md and progress.md say which lists were read and that the names were compared without writing them down. |
| 3 | progress.md repeats that the plugin contacts no offered host | low | Fixed | The line now says what the tests of R2-S4 show: listing an offer and opening its form start no further SSH process and no further request, also when a server goes through the host; and that nothing of this was measured in Orca. |

Tally: 3 fixed, 0 rejected.

## Review 2: Antigravity

Review: code review, round 2, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 3 findings. The fixes of round 1 are called sound.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The record of the check in Orca says the row was read from the list, and does not say that the code changed afterwards | medium | Fixed | Partly as stated: the list itself was read, not only its count, but the words of the row come from the picture alone, and the first check was before the fixes. The record now keeps the list and the picture apart, and the check was repeated twice, the last time with the final code. |
| 2 | progress.md puts the runs on the virtual machines after the first review, and its full run before the last fix | low | Fixed | The times of those lines were wrong. The log is in the order things happened, the runs on the virtual machines are marked as before the reviews, and the full run and both virtual machines were repeated with the final code (653 tests on macOS; 56 on each machine). |
| 3 | The half of the runner's test about a cancelled request no longer shows that the program is ended | low | Fixed | The same as finding 1 of review 1. |

Tally: 3 fixed, 0 rejected.
