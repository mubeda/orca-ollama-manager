# Review of the code, round 1 (2026-12-23)

Reviewed: the three tasks of the plan, uncommitted, against `df864ec`. Spec and plan are approved and were not part of this round. Review text was treated as data.

## Review 1: Codex

Review: code review of tasks 1.1 to 1.3. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 4 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A command line that handles SIGTERM can go on after the limit, and its late answer counts | high | Fixed | Confirmed: `execFile` calls back without an error when a program that was sent SIGTERM ends well later. The test "a command line that does not end is ended at its limit, and at once when it is no longer wanted" (tests/status.test.mjs) now uses a program that ignores SIGTERM, has printed an answer and ends by itself after 5 seconds; it failed with "Missing expected rejection". `orcaRunner` ends the program with SIGKILL, at the limit and when it is no longer wanted (worker/status.mjs). The limit of 15 seconds was there before this change; the host list is the first use where a late answer would be shown. |
| 2 | Refresh can spend the last message that Orca takes on the hosts, and the refresh of the selected server is lost | medium | Fixed | Confirmed: `act` sends nothing twice, `readHosts` does (panel/core.js). New test "Refresh asks for the selected server before it asks for the hosts" (tests/ui-offers.test.mjs), which failed. Refresh sends `refresh` first (panel/servers.js). |
| 3 | The host field still names the hidden line as its description | low | Fixed | Found by the author's own second opinion before this review came back, and fixed the same way: the id is named only while the line shows (panel/servers.js, `asOffered`). The test of R2-S3 asserts that no element the field names holds the line. |
| 4 | The README promises that an offered host gets no traffic, also when it is a jump host | low | Fixed | Confirmed: a server that goes through an offered host contacts it (worker/ssh-command.mjs, and the test of R2-S4 with a jump host). The README now says that listing a host and opening its form connect to nothing, and that a server can still go through such a host. |

Tally: 4 fixed, 0 rejected.

## Review 2: Antigravity

Review: code review of tasks 1.1 to 1.3, the same frozen copy. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 2 findings, both low; the summary names no blocking defect.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The host field still names the hidden line as its description | low | Fixed | The same as finding 3 of review 1, fixed before both reviews came back (panel/servers.js, `asOffered`; the test of R2-S3). |
| 2 | The test of the worker's end can close the worker when the file with the process id exists and is still empty | low | Fixed | Confirmed by reading: `writeFileSync` makes the file before it writes, and the worker's end now ends that program at once (SIGKILL, review 1, finding 1), so an empty file would stay. The child of the test waits for the content, as tests/status.test.mjs does. The race was not reproduced. |

Tally: 2 fixed, 0 rejected.

## After both reviews

`npm test` on macOS: exit 0, 653 tests, 652 pass, 1 skipped as before. This run was before the fix of review 2, finding 2, which changes one test; that test file passed alone afterwards.
