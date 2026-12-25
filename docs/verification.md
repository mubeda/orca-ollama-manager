# What was seen where

One line per check, with the system, the date and how it was seen. "Pending" means that nobody has seen it work there yet, and says why. The README has the short form.

## Automated tests

`npm test`, for the last commit of each version that changed code or tests:

| Version | macOS | Ubuntu | Windows |
|---|---|---|---|
| 0.1.0, 2026-12-23, ece01eb | GitHub's machine: 598 pass | 598 pass | 581 pass |
| 0.2.0, 2026-12-23, a938e16 | On a Mac: 655 pass. GitHub had no macOS machine | 655 pass | 637 pass |
| 0.3.0, 2026-12-25, 5f05cf6 | GitHub's machine: 892 pass | 892 pass | 872 pass |
| 0.3.1, 2026-12-25, 3f7c34d | On a Mac: 893 pass. GitHub had no macOS machine in three tries | 893 pass | 873 pass |

None failed in these runs. The macOS run of ece01eb was the third try of that job: in the first, `the second try has only the time that is left` failed (544 ms against 400), and in the second GitHub had no machine. On macOS and Ubuntu one test is left out because it is for another system. On Windows about 20 are left out: most need an SSH server, which the tests do not find there, and the others are for another system or shell.

What the runs showed about the tests:

- GitHub often has no macOS machine. The job then waits 15 minutes and is cancelled before any step, and the whole run counts as failed.
- Tests that measure time are not safe on GitHub's machines. Most that failed there were corrected, and the reviews under `docs/plans/` have the causes. The one above was not: it passed when the job ran again.
- On Windows, by hand on 2026-12-22, the file of the SSH tests failed twice when it ran whole, with 7 and then 11 of 76 tests, most because a server over SSH was not running within 15 seconds. With five times the limit there it ran whole with 69 pass, 0 fail and 7 left out; the machine was less busy then, so this does not show what the longer limit did alone.
- `no process starts for a panel that was just closed` failed on GitHub's macOS and Windows machines. A race in the test was found and corrected on a Mac; the failures on GitHub were not traced.
- With 0.3.1, one full run on a Mac had one failure whose test is not known. The eight full runs after it passed.

`npm test` gives each test 2 minutes and ends the run when every test has ended, also when a test left something open (`--test-force-exit`). Without that, a run in which something stays open never ends. One run on GitHub's Windows machine hung before that option was there; GitHub kept no log of it, and what hung is not known. What it hides: a test that leaves a connection or a program behind is no longer noticed by the run not ending. Three `sshd` of the tests' own helper were found left over once. What left them is not found, so the plan's point that no process is left after the tests is open.

## Trust in certificates, changed for real

| System | Result |
|---|---|
| Linux | 2026-12-22 on GitHub's machine, commit aee6331: every check passes, the 2 roots of the public authority that the script marks as not trusted are put back and read back, and the site is accepted again |
| macOS | 2026-12-23 on GitHub's machine, commit 3004ec2: every check passes, also an authority that is trusted for one host only, which is refused for another host; the 2 roots are put back and the site is accepted again. That machine refuses the right to change trust (`NO (-60005)`, as macOS does since version 15 where nobody can answer a question) and changes trust all the same |
| Windows | 2026-12-22 on GitHub's machine, commit aee6331: every check passes, also an authority that is kept from servers, and the roots are put back and the site is accepted again |

## The system's own SSH client keeps to the plugin's rules

The client is asked for its settings under a configuration that says the opposite of each, for the host and for a jump host.

| System | Result |
|---|---|
| macOS, OpenSSH 10.6 and 10.5 | Passes, 2026-12-22 and 2026-12-23 |
| Linux, OpenSSH 10.6 and 9.6 | Passes, 2026-12-22 |
| Windows, OpenSSH 9.5 | Passes, 2026-12-22. A condition on the session, which OpenSSH knows since 9.9, is not tried there |

## In Orca

Most of these use a copy of the plugin with an id of its own, whose Ollama, `ollama` program and SSH settings are made up (`node tests/check-copy.mjs --serve`), in Orca 1.4.317 on 2026-12-22 and 2026-12-23. What is marked "0.2.0" was seen with that release installed and no stand-in. On macOS nothing was clicked with the mouse: the requests that the buttons send were sent with `orca plugin dev request`, and every press went through the accessibility interface of macOS while Orca was in the background.

| Check | macOS | Linux | Windows |
|---|---|---|---|
| The panel is drawn, in both themes | Dark: yes. Light: pending, because Orca repaints no window that is on screen for a picture | Yes | Yes |
| It opens from the status bar, which shows the state | It shows the state: no number, and 1 while a pull ran. Opening it, 0.2.0: after such a press at the place of the plugin's icon, for which the tool named no button, the second picture showed the plugin's panel. With the mouse: pending | Yes | Yes |
| A token is kept after a restart of the plugin, is not shown again, and lies in no file in clear text | Yes. After the restart the server was checked again without the worker asking for a new sign-in, which it does when it cannot read the token from the key store. In clear text the token was in no file of Orca's two folders, all of which could be read | Yes | Kept and not shown again: yes. In clear text in no file that could be read; some files that Orca keeps locked could not be read |
| Copy, with a real click | Pending. 0.2.0: after such a press the command was not in the clipboard one second later. Why, and whether it is there after a click with the mouse, is not known | Yes | Yes |
| Start and Stop with a stand-in `ollama` | Yes, with the requests that the two buttons send. A start that is asked for while no panel is open does nothing, as it is meant | Yes | Yes |
| A pull with its progress | Yes | Yes | Yes |
| A notification for a pull that ends after the panel closed | Pending for the banner. Orca asked macOS to add the notification, and macOS added it without an error and did not present it | Yes | Pending: not seen, because no notification could be shown there |
| No request reaches a server after the panel closed: another tab, or the sidebar hidden | Another panel shown: yes, none in 45 seconds but the one reading of the list after a pull ended. Sidebar hidden, 0.2.0, for a server on the same computer: before the press that hides it one request came every 5 seconds, the last one within 3 seconds of the press, before or after it. None came in the 50 seconds after that. The picture that shows the sidebar hidden was taken after them, so when exactly the requests stopped is not known. A server over SSH was not measured | Yes, none in 20 seconds each. A pull that ended after the closing read its list once and gave one notification | Yes, none in 20 seconds each, and none in the 7 minutes after the last closing |
| A real SSH host | Yes: it answered Test connection with its version and showed its models once it was saved. A host that cannot be reached shows the reason and the command | Yes, with a real `sshd` on the same machine | Pending, because there was no SSH server to connect to. Only the way to an error was seen: a host whose key is not known shows the reason that `ssh` gives |
| A host that Orca is connected to is offered, and Add opens its form filled in (since 0.2.0) | Offered: yes, under Connected in Orca, with the name and Add. The form: yes, after a press on Add it was open with SSH chosen, the host filled in and port 11434. A press at the place of its close button was reported as one on the Pull button behind it; the Pull dialog showed and the form was gone, and why is not known. Save: pending. In a second try the check sent one press, on Add, which the tool reported as not done, and none on Save or on a row. The pictures after it showed the form open, then the message that the host is saved, its row Running with its models and one offer less, and later that row selected. What opened the form, saved it and selected the row is not known, so it was not seen that a person confirmed the form, nor that saving leaves the selection as it is (R2-S2). Later, while another server was selected, the saved host said Not connected, and Running again 6 to 10 seconds after a press on its row | Not planned: the tests play Orca's command line there | Not planned: the tests play Orca's command line there |
| The plugin itself, without stand-ins | Yes: Ollama on the same computer, over SSH and by an address showed Running with its version and its models. The details of a model were answered; the sheet that shows them was not opened. Nothing was pulled, updated, deleted or loaded | Yes: Ollama is not installed there, and the panel says so | Yes: Ollama is not installed there, and the panel says so. "Open download page" lets Orca ask first |
| Start with the real Ollama | Yes, with the request that Start sends: nothing answered on the port before, three seconds later the panel showed Running with the models. The number of files in the store's folder of blobs was the same before the start, after it and after Ollama was ended again, and none had "partial" in its name | Not planned | Not planned |

Two windows of Orca at once were not tried. The tests play them (`tests/several-windows.test.mjs`).

The first run in Orca showed what no test had: Orca 1.4.317 does not end the requests of a panel that was closed, so the plugin went on reading the servers for up to two minutes and told no notification. Since commit 13b7997 the worker asks the page before it acts.

## The chat (since 0.3.0)

The tests play the whole way with the plugin's own worker, the page in Chrome and a stand-in for Ollama, over HTTP, over HTTPS with a token and through a stand-in for `ssh`. No message was sent to a real model.

| Check | Result |
|---|---|
| Messages of two open pages to Orca, with an answer and a pull at the same time for a minute | 2026-12-24 on macOS: 87 in 10 seconds with the two real pages, where Orca takes 120, and none refused |
| How late the text of an answer is beside a pull | 2026-12-24 on macOS, with a part of the text every 50 milliseconds: at most 0.4 seconds in one window and 0.8 in two |
| The chat view at 280, 400 and 700 pixels in both themes, with a complete, a stopped and a failed answer | 2026-12-24: seen in pictures from Chrome |
| A text of 256 KB in the page within 1 second | 2026-12-25: yes on a Mac. Not on GitHub's machines: in two runs a list of 65,536 short items took 1.1 to 2.8 seconds there, and 131,072 empty headings 1.3 to 1.7 on macOS. On the Mac the browser's layout takes about five sixths of the time for that list. The test allows 5 seconds on GitHub's machines |
| In Orca, on Linux | Pending by hand. 2026-12-25 with Orca 1.4.317, a copy of the plugin and a stand-in for Ollama, by a program that pressed the buttons in the page: an answer arrived word by word, and one arrived over a real `sshd`. An answer with a silence of 40 seconds went on while another tab was open, was counted in the status bar, and was complete in the panel afterwards. Stop, Escape and **Regenerate** worked, and **New chat** asked first. After a restart of the plugin the panel said that the chat had ended, and the next message was answered. A press on a link brought Orca's own question with the full address. A search for the messages in Orca's profile and in the plugin's log found none. Copy said that it copied, but the clipboard did not change. The page had the correction of the place in the conversation in its first form, not in its last |
| In Orca, on macOS and Windows | Pending |
| With a real Ollama | Pending |
| With a screen reader | Pending. The tests read what the page gives to one |

## SSH names with a % on Windows (since 0.3.1)

The tests play Windows. By hand on Windows: pending.

## The look beside Git Control

2026-12-22: filled, empty, loading, error and confirmation, at 280 and 400 pixels, in both themes (`node tests/shots.mjs`). Codex `gpt-6.3-astra` and Antigravity `gemini-4-neon-high` judged the 20 pictures separately. Both found differences in the first rounds and none in the last.
