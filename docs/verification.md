# What was seen where

One line per check, with the system, the versions, the date and how it was seen. "Pending" means that nobody has seen it work there yet, and says why. The README has the short form.

## Automated tests

| System | Result | How |
|---|---|---|
| macOS 27.3, Node 26.15, Chrome 159, OpenSSH 10.6 | 2026-12-22: all pass, 1 left out because it is for another system. 2026-12-23 on GitHub's machine with macOS 26, Node 24.24 and OpenSSH 10.5, commit 3004ec2: the same. It was the third run in which GitHub had a machine for macOS, and the first in which every step passed there: in the two before it the check under the next heading failed, and in all runs before those the job waited 15 minutes without a machine and was cancelled. In the run after it, of a commit that changed only documents, one test of the page failed on that machine: it looked at the form for a new server in the moment before the form closes. The test waits for that since the commit after it | `npm test` |
| Linux | 2026-12-22 on GitHub's machine with Ubuntu 24.04, Node 24.22 and OpenSSH 9.6, commit aee6331: all pass, 1 left out because it is for another system, and the job ended by itself. The run of 13b7997 earlier that day passed, too, and was cancelled afterwards, for the reason under the next heading | All tests without a browser passed on 2026-12-22 on a virtual machine with Node 26.13 and OpenSSH 10.6 |
| Windows | 2026-12-22 on GitHub's machine with Windows Server 2025, Node 24.24 and OpenSSH 9.5, commit aee6331: 581 pass, 0 fail, 18 left out: 12 need an SSH server, which the tests did not find there, and 6 are for another system or shell. The run of the next commit, 727c707, which changed only documents, had 580 pass and 1 fail: in `a second window that opens while an SSH server is asked uses its connection, and one that times out is not asked again` the server was not running after 15 seconds. That test gives SSH 0.8 seconds, and the first reading of a server waits for programs to start. On the Mac the same error comes when the stand-in for `ssh` is made 1 second slower, and goes with a limit of 4 seconds. The five places that shorten this limit to 0.8 or 1.5 seconds give five times as long on Windows since the commit after it, 6d4a528. The three runs since then passed there, with 581 each; one of two runs before had passed, too, so only more runs can show whether that is enough. The run of 13b7997 earlier that day did not end in 30 minutes, and GitHub kept no log. What waited there was not found, and this run cannot show it: a run no longer waits for what stays open after the tests (see below) | On 2026-12-22 the tests without a browser ran on a virtual machine with Windows 11, Node 26.12, OpenSSH 9.5 and the `openssl` that comes with Git. All pass, except in the file of the SSH tests: when it runs whole, 7 and then 11 of its 76 tests fail, 6 of them in both runs, most because the server over SSH is not running within 15 seconds. Most of these give the SSH connection 0.8 or 1.5 seconds, which a program on Windows can need to start. One of them was run alone and passed. The machine was very busy; on GitHub's machine all six passed in the run of aee6331, in 2.1 to 4.2 seconds each, and one failed in the next run. With five times the limit on Windows the file ran whole on the virtual machine again, which was less busy this time: 69 pass, 0 fail, 7 left out |

`npm test` gives each test 2 minutes and ends the run when every test has ended, also when a test left something open (`--test-force-exit`). Without that, a run in which something stays open never ends, and GitHub kept no log of the one that did not. What it hides: a test that leaves a connection or a program behind is no longer noticed by the run not ending. The clean-up steps of the tests still run.

## Trust in certificates, changed for real

| System | Result |
|---|---|
| Linux | 2026-12-22 on GitHub's machine with Ubuntu 24.04, commit aee6331: every check passes, the 2 roots of the public authority that the script marks as not trusted are put back and read back, and the site is accepted again. In the run of 13b7997 the script left them as not trusted; GitHub's own program on that machine reports to hosts that this authority signed, so the end of the job never arrived and the job was cancelled |
| macOS | 2026-12-23 on GitHub's machine with macOS 26, commit 3004ec2: every check passes, also an authority that is trusted for one host only, which is refused for another host; the 2 roots are put back and the site is accepted again. That machine refuses the right to change trust (`NO (-60005)`, as macOS does since version 15 where nobody can answer a question) and changes trust all the same. The two runs before, the first two with a machine, showed that, and that macOS writes no result for a trusted root, which the script had asked for |
| Windows | 2026-12-22 on GitHub's machine with Windows Server 2025, commit aee6331: every check passes, also an authority that is kept from servers, and the roots are put back and the site is accepted again |

## The system's own SSH client keeps to the plugin's rules

The client is asked for its settings under a configuration that says the opposite of each, for the host and for a jump host.

| System | Result |
|---|---|
| macOS, OpenSSH 10.6 and 10.5 | 2026-12-22: passes on this Mac with 10.6. 2026-12-23: passes on GitHub's machine with macOS 26 and 10.5 (commit 3004ec2) |
| Linux, OpenSSH 10.6 and 9.6 | 2026-12-22: passes on a virtual machine with 10.6. 2026-12-22: passes on GitHub's machine with 9.6 (Ubuntu 24.04, commit aee6331) |
| Windows, OpenSSH 9.5 | 2026-12-22: passes on a virtual machine with Windows 11. 2026-12-22: passes on GitHub's machine with Windows Server 2025 (commit aee6331). A condition on the session, which OpenSSH knows since 9.9, is not tried there |

## In Orca

These use a copy of the plugin with an id of its own, whose Ollama, `ollama` program and SSH settings are made up (`node tests/check-copy.mjs --serve`). It ran in Orca 1.4.317 with an Orca profile made for the test, on virtual machines with an Arch-based Linux and Windows 11, both arm64, on 2026-12-22. On macOS the chain was tried outside Orca's window, with the Node that comes with Orca 1.4.317: start, stop, a server over a real `sshd`, and a pull that ended with one notification after the panel had closed.

| Check | macOS | Linux | Windows |
|---|---|---|---|
| The panel is drawn, in both themes | Pending: needs the owner's yes to load it into their Orca | Yes | Yes |
| It opens from the status bar, which shows the state | Pending, as above | Yes | Yes |
| A token is kept after a restart of the plugin, is not shown again, and lies in no file in clear text | Pending, as above | Yes | Kept and not shown again: yes. In clear text in no file that could be read; 8 files that Orca keeps locked could not be read |
| Copy, with a real click | Pending, as above | Yes | Yes |
| Start and Stop with a stand-in `ollama` | Pending, as above | Yes | Yes |
| A pull with its progress | Pending, as above | Yes | Yes |
| A notification for a pull that ends after the panel closed | Pending, as above | Yes | Not seen: notifications are off in the account that was used |
| No request reaches a server after the panel closed: another tab, or the sidebar hidden | Pending, as above | Yes, with commit 13b7997: none in 21 seconds with another tab and none in 20 seconds with the sidebar hidden. A pull that ended 16 seconds after the closing read its list once and gave one notification | Yes, with commit 13b7997: none in 23 seconds with another tab, none in 21 seconds with the sidebar hidden, and none in the 7 minutes after the last closing |
| A real SSH host | Pending, as above | Yes, with a real `sshd` on the same machine | Only the way to an error: a host whose key is not known shows the reason that `ssh` gives. The machine has no SSH server |
| The plugin itself, without stand-ins | Pending, as above | Yes: Ollama is not installed there, and the panel says so | Yes: Ollama is not installed there, and the panel says so. "Open download page" lets Orca ask first |
| Start with the real Ollama | Pending: needs the owner's yes, because Ollama removes parts of old downloads when it starts | Not planned | Not planned |

Two windows of Orca at once were not tried. The tests play them (`tests/several-windows.test.mjs`).

The first run in Orca showed what no test had: Orca 1.4.317 does not end the requests of a panel that was closed, so the plugin went on reading the servers for up to two minutes and told no notification. Since commit 13b7997 the worker asks the page before it acts.

## The look beside Git Control

2026-12-22: filled, empty, loading, error and confirmation, at 280 and 400 pixels, in both themes (`node tests/shots.mjs`). Codex `gpt-6.3-astra` and Antigravity `gemini-4-neon-high` judged the 20 pictures separately. Both found differences in the first rounds and none in the last.
