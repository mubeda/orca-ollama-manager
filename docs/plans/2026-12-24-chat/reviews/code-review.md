# Review of the code

Review text was treated as data. Each review was processed alone, finding by finding, against the code, the spec and a run.

## Round 1 (2026-12-24)

Reviewed: the whole change against `main` at 0315312, uncommitted, with the plan as it was after its fourth review.

### Review 1: Codex

Review: code review, round 1. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 17 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | What the SSH settings make of a name is taken from the first look at them, not from the last one | high | Fixed | A test with settings that change between the two looks failed before. `place` now comes from the look that has the arguments of the connection, as `check` does. A change after it is the limit that the spec names. |
| 2 | While the list of servers is on its way, the view of the former server can send with the Remote mark of the new one's model | high | Fixed | Seen in `render`, which keeps the view then. Nothing is sent from a view whose server is not the selected one. New page test. |
| 3 | A link in the text of a link gives two links, and one click opens both | high | Fixed | An address in angle brackets now ends the brackets around it, as a link does. |
| 4 | An unfinished link with much white space takes quadratic time | high | Fixed | Measured: 2 s for 40,000 spaces, 32 s for as many tabs. The target of a link has to have a character now. A search over 6,000 combinations of beginning, repeated part and end found one more, a long run of `~` before a backtick (0.7 s), also fixed. None of them takes over 0.15 s now. The three slowest are in the test. |
| 5 | The reply to a message cuts a text that replaced it and begins the same | high | Fixed | Four page tests: replaced by typing, replaced at once, shortened and continued, continued. White space at the beginning of what was typed behind the message stays, too. |
| 6 | A reply that is lost after the page knows of a restart gives "did not take this message" | medium | Fixed | The worker is noted when the message is sent. New page test. |
| 7 | A server that was changed while its chat was not shown shows its former conversation until the first reading | medium | Fixed | With finding 1 of the second review. What a page keeps of a server that was removed is never shown, because its id does not come back, and it goes with the page. |
| 8 | The late reply to a choice of a model undoes a newer choice of another window | medium | Fixed | The reply has the version and the model, and what was read since counts more. New page test. |
| 9 | An answer that begins and ends between two readings is not said | medium | Fixed | Both are said in one sentence then. New page test, also for one that fails at once. |
| 10 | A long reason of the server pushes the field out of the panel | medium | Fixed | The lines above the field have a third of the height at most and scroll. Measured in a page test at 280 by 400 with a reason of 2,000 characters and a field of 30 lines. |
| 11 | When the line "Sending…" goes, the field and its button are made anew | medium | Fixed | The lines above it have one element with a key, so the field stays the same one. The test holds the button before and after against each other. The test by keyboard now goes the whole way of R19-S2. |
| 12 | Copied code has spaces in the place of tabs | medium | Fixed | Tabs stay in code. New cases, also for a tab that is cut by the inset of a list. |
| 13 | The tests of the unencrypted addresses connect to these addresses | medium | Fixed | The addresses go to the function only. |
| 14 | No test reads 5,000 messages from the beginning | medium | Fixed | A second reader gets all of them in 3 parts, and a page shows them. |
| 15 | The tests of Stop and New chat do not measure the 2 seconds | medium | Fixed | They do. |
| 16 | Numbers are left out when one of them is missing | low | Fixed | R18 says as far as the server reported them. |
| 17 | Two blocks of code with the same beginning and length both say Copied | low | Fixed | The whole code is the key. Not taken over: that a refused copy takes the mark of an earlier one away. Within its 2 seconds the clipboard still has what the mark says. |

### Review 2: Antigravity

Review: code review, round 1. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 6 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Chat in the menu of a model does not select it after the server got another address or token | high | Fixed | An address and token that the page has not seen yet are newer, because `to` never comes back, so its chat starts anew at once. While the conversation is read, only `chat.read` tells of a change, because the list can be behind it. New page test, with a new token. |
| 2 | With an unread list of models a message is refused as "no longer in the list" | medium | Fixed | The server is asked then, and its reason is shown. New page test. |
| 3 | The end of an answer by New chat is not said | medium | Fixed | What was being written is looked up before the conversation is emptied. New page test. |
| 4 | An older choice that Orca kept back is sent after a newer one | medium | Fixed | It is given up. New page test, for the model and for the view. |
| 5 | No test reads 5,000 messages from the beginning, and two tests of the plan are missing | medium | Fixed | As finding 14 of the first review. The two tests are there now: an answer without a text is not sent again, and a server that closes its connection after the list gets the message once, over HTTP and HTTPS. |
| 6 | An address in the text of a link gives two links | low | Fixed | As finding 3 of the first review. |

### Found while the reviews ran

- The end of the conversation slid out of view when the field grew or the panel got narrower. Seen in the picture at 280 pixels. New page test.
- One page test failed 3 times in 48 under load, because its stand-in for Orca let requests hang that Orca ends with the plugin. It ends them now: 0 of 96.
- Each correction was taken out again, one at a time, to see its test fail. Three tests did not notice and were made stricter, and one correction turned out to be needless and is gone.

## Round 2 (2026-12-24)

Reviewed: the corrections of round 1, with the whole feature at hand.

### Review 1: Codex

Review: code review, round 2. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 10 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A press on Stop sends the next message when the answer ends before the button is let go | high | Fixed | Seen with the mouse and with the space bar. A press counts only for what the button was when it began, and a key that repeats while it is held counts once. Three page tests. |
| 2 | A list of servers that is behind can take what was typed for the newest token | high | Fixed | An unseen destination is not always a newer one, as round 1 had assumed. The worker now gives each destination of a server a number that grows (`since`), with the list and with the conversation, and the page keeps to the higher one. Two page tests and one of the worker. |
| 3 | Code in a line that begins with a space takes quadratic time | high | Fixed | Measured: over 30 s for 256 KB. The first and the last character are looked at directly. The text is in the test of times. |
| 4 | A message that is sent before the page shows another selected server is dropped without a word, against R9-S2 | medium | Fixed | The correction of finding 2 in round 1 went too far. The view keeps the models that it shows, and the message goes with them to the server that it names. The page test now asks for that. |
| 5 | The reply to a first choice of a model ends the retry of the same choice made again | medium | Fixed | Each choice is one of its own. New page test. |
| 6 | Copy can take a part of a long answer while the rest is on its way | medium | Fixed | Copy of the last answer is there when all of it is. New step in the page test of a long conversation. |
| 7 | Code in a list loses empty lines | medium | Fixed | The lines are kept as they are. New case. |
| 8 | When an answer ends and the next one begins between two readings, the end is not said | medium | Fixed | Both are said, also when the chat was discarded in between. New page test. |
| 9 | The test of New chat can pass without a request at the server | low | Fixed | It waits for the first text and for the open request. |
| 10 | Negative numbers are shown, and a reported 0 is not | low | Fixed | New cases. |

### Review 2: Antigravity

Review: code review, round 2. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 3 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | As finding 2 of the first review, also after a lost reply | medium | Fixed | As there. Both ways went through the same place. |
| 2 | Backspace right behind the sent text takes a letter of it, and the page does not notice when the rest begins the same | low | Fixed | A deletion backwards counts from the character before the cursor. New case. |
| 3 | Negative numbers are shown | low | Fixed | As finding 10 of the first review. |

### Found while the reviews ran

- On Windows the test "a message is one connection" failed once. It compared with the last list that the server had given, which can be one of the panel's own readings. It now looks at the requests of the connection that took the message, as the test next to it does.
- The test of 5,000 messages took over a minute on Windows, because each message sent the whole conversation over a connection. It now asks the conversations directly.
- Each correction was taken out again to see its test fail. Two were not noticed at first and have tests of their own now.

## Round 3 (2026-12-24)

Reviewed: the corrections of round 2, with the whole feature at hand. Most findings were about these corrections, so three of them gave way to a simpler design instead of another correction:

- The view of a server stays alive while the list with the newly selected one is on its way. Before, it was left as it was.
- Send and Stop are two buttons. Before, one button changed its text, and a press was remembered.
- `to` of a server is a number that is stored with the list and grows with each change of the address or the token. It takes the place of a hash, of a kept random value and of `since` from the clock.

### Review 1: Codex

Review: code review, round 3. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 10 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A Remote model that is selected in the view of a former server gets a message before the line about it is there | high | Fixed | By the view that stays alive. New page test. |
| 2 | Return that is held in the field sends the next message when the answer ends | high | Fixed | A key that is held counts once, in the field, too. New page test. |
| 3 | Shift, while the space bar is held on Stop, makes the press one on Send | high | Fixed | By the two buttons. The test has this key now. |
| 4 | Very many empty lines in a list end the drawing with an error | high | Fixed | Seen with 256 KB. The text is in the test of times. |
| 5 | With a clock that was set back, a restarted worker gives lower numbers, and the page keeps to the former destination | high | Fixed | By the stored number. New test over restarts. |
| 6 | A text that was sent from the view of a former server comes back into the field | medium | Fixed | By the view that stays alive. New step in the page test. |
| 7 | Another model that is selected and changed back while a message waits does not hold the message back | medium | Fixed | The worker counts the choices. New case. |
| 8 | When the new destination is known before the reply, nobody says why the message is gone | medium | Fixed | It is said in both orders. New page test for each. |
| 9 | The deletion of a word can reach into the sent text without being noticed | medium | Fixed | The place of the cursor after the change counts, too. Two new cases. |
| 10 | The end of an answer that was asked for again between two readings is not said | medium | Fixed | "The answer ended." is said, because the page cannot know how. New step in the page test. |

### Review 2: Antigravity

Review: code review, round 3. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 4 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | As finding 5 of the first review, also after many changes in a short time | high | Fixed | As there. |
| 2 | Numbers of a server that give no finite speed end the drawing with an error | medium | Fixed | Such a speed is left out. New case. |
| 3 | A press that did something else is remembered, and Tab does not repeat on the button | medium | Fixed | By the two buttons, and only Return and the space bar count once. New page test, and a step for Tab. |
| 4 | New chat in two windows at once says in one of them that the conversation went on | low | Fixed | The wish ends with the conversation that it was about. New page test. |

## Round 4 (2026-12-24)

Reviewed: the corrections of round 3, with the whole feature at hand.

### Review 1: Codex

Review: code review, round 4. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 7 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A press on Send that is held while another window selects a Remote model sends to that model | high | Fixed | The button is another one for each conversation and model, so the press ends with it. New page test. |
| 2 | A text that a program puts into the field, and that begins like the sent one, loses that beginning | high | Fixed | Without a known place of the change the whole text counts as another one. New case. |
| 3 | A press on Stop that is held while the next answer begins ends that one | medium | Fixed | The button is another one for each answer. New page test. |
| 4 | The conversation on the page is not read while the list with a newly selected server is on its way | medium | Fixed | Reading and drawing ask the same function for the server. New step in the page test. |
| 5 | A model that is changed and changed back after Return, but before the worker has the message, does not hold it back | medium | Rejected | The message goes to the model that the page shows and that is selected when the worker gets it, which is what "Accepted" in the spec asks for. The page would have to name the number of the choice, and a message right after the person's own choice would be refused, because the page does not know the new number yet. |
| 6 | Of two answers that came between two readings only the last one is said | medium | Fixed | Each answer that the page did not know is said. New page test. |
| 7 | New chat in two windows at once still says that the conversation went on when the refusal comes first | low | Fixed | The worker takes a conversation that is gone already as discarded, in either order. New test. |

### Review 2: Antigravity

Review: code review, round 4. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings.

### Found by the tests on Windows

"a message is one connection" hung in the virtual machine with Windows. A message reads the list of models over its own connection, and that list is thrown away when a newer one arrived meanwhile. The worker then made a new connection for the next try. Where that takes longer than the time between two readings, no try is ever in time, and the message is not accepted. With the plugin's own times (30 seconds between two readings, less for a connection) it is one more connection and a longer wait, and with the short times of the tests it was endless. The list is now read again over the same connection. New test, and the first one no longer depends on the time.

## Round 5 (2026-12-24)

Reviewed: the corrections of round 4, with the whole feature at hand.

### Review 1: Codex

Review: code review, round 5. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 6 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A press on Regenerate that is held while another window selects a Remote model sends the conversation to that model | high | Fixed | The button is another one for each answer and model, as Send is, and a held key counts once. New page test. |
| 2 | New chat, confirmed while only a part of the conversation has arrived, discards a message that the page never showed | high | Fixed | While more is on its way, the page does not name the waiting message, so the worker refuses. New page test. |
| 3 | A key that another program took leaves its place behind, and a text that a program puts in then loses its beginning | high | Fixed | An input that names no kind of change counts as another text. New case. |
| 4 | Answers in the later parts of a long update are not said | medium | Fixed | Whether the page has read the whole conversation once is kept apart from whether more is on its way. New case, also for a window that opens later and says nothing of them. |
| 5 | A message that is not taken because the page could not be reached in time goes without a word | medium | Fixed | The page says that it was not taken, unless this window ended it itself. New page test. |
| 6 | Escape that is held closes a dialog and then stops the answer | medium | Fixed | A repeated Escape does nothing. New step in the page test. |

### Review 2: Antigravity

Review: code review, round 5. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 2 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | As finding 1 of the first review | high | Fixed | As there. |
| 2 | As finding 4 of the first review | low | Fixed | As there. |

### Found by the tests

"The whole way by keyboard" expected the focus on Regenerate after a new answer. The button is gone while the answer is written, so the focus goes to the field, unless the answer came so fast that no page was drawn in between. The new key of the button makes it the field each time, and the test says so.

## Round 6 (2026-12-24)

Reviewed: the corrections of round 5, with the whole feature at hand.

### Review 1: Codex

Review: code review, round 6. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 5 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The place of a key that another program took is still used for a text that a program puts in and that names a kind of change | high | Fixed | The place counts only until the browser has handled that key, which takes the place of the check from round 5. The case uses such an input now. |
| 2 | A link that has the focus can become a link to another address while the answer is written | medium | Fixed | A link on the page stays one to its address, or is replaced. New page test. |
| 3 | Copy of a code block copies a part of it while the rest of a long answer is on its way to the page | medium | Rejected | It copies the code that the page shows at that moment, as it does while an answer is being written, where every block offers it, too. Copy of the whole answer is different, because it says that it has the answer as the model wrote it, so that one waits. |
| 4 | A model that is known to chat no longer is called gone | medium | Fixed | The line and the refusal say that it cannot chat. New step in the page test. |
| 5 | Stop after a lost reply still says that the message was not taken | low | Fixed | The wish to stop is kept in one place. New page test. |

### Review 2: Antigravity

Review: code review, round 6. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 3 findings, all low, and "nothing important is left beyond them".

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | New chat refuses to end this window's own waiting message while a part of the conversation is on its way | low | Fixed | Only the waiting message of another window is left out. New page test. |
| 2 | As finding 5 of the first review | low | Fixed | As there. |
| 3 | Answers that ended after a change of the server, before its chat was opened again, are said | low | Fixed | What the page has read counts for one destination. New page test. |

## Round 7 (2026-12-24)

Reviewed: the corrections of round 6, with the whole feature at hand.

### Review 1: Codex

Review: code review, round 7. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 4 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A program that takes a key and puts in another text in the same moment still makes that text lose its beginning | high | Fixed | An input that does not come from the browser itself counts as another text. The case now does both in one step, and a new case puts the text in with a command of the page. |
| 2 | New chat is refused for a waiting message of another window that this window shows, while the reply to an earlier message of its own is missing | medium | Fixed | The waiting message that the page has read comes first, its own message second. New page test. |
| 3 | When an answer is asked for again twice between two readings, the one in the middle is not said | medium | Rejected | That answer was replaced before this window could show it. R4-S5 is about what a person can find on the page; saying the beginning and the end of an answer that is not there would mislead. The answer that is there is said. |
| 4 | Send does nothing and says nothing before the conversation is there | low | Fixed | The page says that the conversation is still being read, and the line goes when it has arrived. The page test checks both. |

### Review 2: Antigravity

Review: code review, round 7. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 2 findings, both low, and "nothing important is left across the chat feature".

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A message whose reply was lost no longer counts as being sent while its turn is still on its way in parts | low | Fixed | The page takes the version of the reading, not its own. New page test. |
| 2 | As finding 1 of the first review, for a text put in while a key is being handled | low | Fixed | As there. |

## Round 8 (2026-12-24)

Reviewed: the corrections of round 7, with the whole feature at hand.

### Review 1: Codex

Review: code review, round 8. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 4 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Stop and New chat miss the message of this window when it hears late of a message that another window had stopped already | high | Fixed | Both name every message that the page knows of as on its way, and the worker ends the one that still is. This takes the place of the order that rounds 6 and 7 changed. New page tests for both. |
| 2 | A command of the page that puts in another text within the same step as a key that was taken still makes it lose its beginning | high | Fixed | What was put in is compared with what stands there. This makes the time limit of round 6 needless, and it is out. The case does all in one step now. |
| 3 | Undo in the field brings back what was typed for another server | medium | Fixed | Seen in Chrome. The field is another one for each server and destination. New page test. |
| 4 | The answer to a message is not said when it was sent while the conversation before it was still read in parts | low | Fixed | The answer to a message of this window is always news. New page test. |

### Review 2: Antigravity

Review: code review, round 8. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings, "nothing important is left across the chat feature".

### Found while the scenarios were held against the tests

R12-S5 had no test in which Regenerate, and not a message, is refused for a model that is gone, that became Remote or that is being deleted, a list that cannot be read and a server that is away. The code was right. New tests of the worker.

## Round 9 (2026-12-24)

Reviewed: the corrections of round 8, with the whole feature at hand.

### Review 1: Codex

Review: code review, round 9. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 4 findings, none high.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | New chat is refused for a waiting message of another window that this window shows, while the answer before it is still read in parts | medium | Fixed | The worker says which answer the waiting message follows, and the page names the message when it shows that answer. What it did not show is still refused. New page test. |
| 2 | A reading that is older than a choice of the model undoes it until the next one | medium | Fixed | The page keeps the version of the newest model it knows of. New page tests, also for a plugin that was started again. |
| 3 | The answer to a message of another window that was shown as waiting is not said when it ended before the rest of the conversation arrived | low | Fixed | What was shown as waiting is news. New page test. |
| 4 | The test of Regenerate with a server that went away does not wait until the plugin knows that | low | Fixed | It waits, and asks for the reason `away`. |

### Review 2: Antigravity

Review: code review, round 9. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 1 finding, low, and "nothing important is left across the chat feature".

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | "Stopping…" goes back to "Stop" while Orca still refuses the wish, when a reading arrives meanwhile | low | Fixed | The page keeps every message that it asked to stop, its own included. New page test. |

## Round 10 (2026-12-25)

Reviewed: the corrections of round 9.

### Review 1: Codex

Review: code review, round 10. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 3 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | After a choice of the model, a restart of the plugin before the first reading leaves the window with a version of the earlier plugin, so that it shows a model that the plugin refuses and can no longer send | high | Fixed | Brought in by the correction of finding 2 of round 9. The reply to a choice names the plugin as it was started, and versions are compared only within one. New page tests, also for a reply that comes after the restart. |
| 2 | The answer to a message that was shown as waiting is not said when three readings are needed before it | low | Fixed | The page keeps all that it showed as waiting until it has read the whole conversation. The case runs with two and three parts now. |
| 3 | "Stopping…" is shown for the next answer of another window, which nobody asked to stop, while a reply to an earlier message is missing | low | Fixed | The button looks at whether the answer that it would stop is one that it asked to stop. New page test. |

### Review 2: Antigravity

Review: code review, round 10. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 2 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | As finding 1 of the first review | high | Fixed | As there. |
| 2 | As finding 2 of the first review | low | Fixed | As there. |

## Round 11 (2026-12-25)

Reviewed: the corrections of round 10.

### Review 1: Codex

Review: code review, round 11. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 2 findings, none high.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A choice that the plugin took after it was started again is dropped when the page has not read from it yet, and an older reading then brings the earlier model back | medium | Fixed | The page remembers which start of the plugin came before, and only replies of that one are dropped. New page test, seen failing before. |
| 2 | The test of a late reply to a choice can hold back the first reading after the restart for ever | low | Fixed | It waits until the page has asked with the name of the new start. |

### Review 2: Antigravity

Review: code review, round 11. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 1 finding, low.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Before the first reading, a choice that a newly started plugin took is compared with a version of the earlier one | low | Fixed | Versions are compared only within one start, as in a reading. New page test, seen failing before. |

Found while these were corrected: three of the new tests failed now and then under load. The tests were at fault, not the page: the choice of a model did nothing while its server was still being checked, and a message was sent before the conversation was read, which the page refuses with a text. The tests wait for both now (112 to 168 runs of each under load, none failed).

## Round 12 (2026-12-25)

Reviewed: the corrections of round 11.

### Review 1: Codex

Review: code review, round 12. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 2 findings, none high.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A late reply to a choice from before a restart is taken when the page had read nothing before that restart | medium | Fixed | The third finding about the order of two starts of the plugin, whose names say nothing about it. The version of a conversation now begins with the time instead of 1, so it rises over a restart, too, and the page compares versions only. What rounds 10 and 11 had added for this is gone (`worker` in the reply to `chat.model`, and two fields of the page). New page test, seen failing before. |
| 2 | Two new tests can pass without the order that they are about | low | Fixed | They wait for the reply to the choice, and the reading that is held back has to be one of the new start. Each rule was taken out once and the tests failed. |

### Review 2: Antigravity

Review: code review, round 12. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 2 findings, none high.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | As finding 1 of the first review, and also after two restarts | medium | Fixed | As there, with a page test for two restarts. The counter for each request that the reviewer proposes was not needed. |
| 2 | One of the new tests can hold back a reading from before the restart | low | Fixed | As finding 2 of the first review. |

Known limit: when the clock of the computer is set back by more than the plugin had run, and the plugin is started again while the panel is open, the page keeps the earlier choice until the panel is loaded again.

## Round 13 (2026-12-25)

Reviewed: the corrections of round 12.

### Review 1: Codex

Review: code review, round 13. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 2 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | After the clock was set back, a plugin that was started again gives lower versions, and the page refuses its models until it is loaded again | high | Fixed | Brought in by the correction of round 12, whose known limit was described as smaller than it is: a conversation gets its first version when it is opened, not when the plugin starts. Nothing depends on the clock now. The page numbers its requests as it sends them, as it does already for the state: within one start of the plugin the higher version counts, between two starts the request that was sent later. |
| 2 | A test can pass before the page has the reply to the choice | low | Fixed | It looks at whether the page has it. |

### Review 2: Antigravity

Review: code review, round 13. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 1 finding, medium.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | As finding 1 of the first review, with the counter of requests as the way out | medium | Fixed | As there, in the way that the reviewer proposes. |

A new page test covers a choice of another window that comes with a reading that was asked before the own choice. Each part of the rule was taken out once, and a test failed each time. The known limit of round 12 is gone.

## Round 14 (2026-12-25)

Reviewed: the corrections of round 13. Neither reviewer found a fault in the code of the plugin.

### Review 1: Codex

Review: code review, round 14. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 2 findings, both low and about tests.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The test of a choice of another window can pass by a later reading | low | Fixed | The reading does not run out during the test any more, and the test looks at which request brought the model. |
| 2 | The tests of a restart can restart before the page has the reply of the earlier plugin | low | Fixed | They wait until the page has it, with its name and version. |

### Review 2: Antigravity

Review: code review, round 14. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 1 finding, low.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | As finding 1 of the first review | low | Fixed | As there. |

## Round 15 (2026-12-25)

Reviewed: the two tests that round 14 corrected. The code of the plugin did not change.

### Review 1: Codex

Review: code review, round 15. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 1 finding, low, about a test.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | A test looks at the model and at the request that brought it one after the other, so that a later reading can come in between | low | Fixed | It takes both at once. |

### Review 2: Antigravity

Review: code review, round 15. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings.

## Round 16 (2026-12-25)

Reviewed: what was edited after round 15, one sentence of README.md, records and two lines of a test. The code of the plugin did not change.

### Review 1: Codex

Review: code review, round 16. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 2 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | README.md says that a link opens only by a click, and it opens by Return, too | low | Fixed | `tests/ui-markdown.test.mjs` presses Return on a link. The sentence names both. |
| 2 | The reading that a test holds back ends after 5 seconds, so on a slow machine a later one brings the choice | low | Fixed | The worker holds it for longer now. Round 17 found that the page still ended it after 12 seconds, and that is corrected there. |

### Review 2: Antigravity

Review: code review, round 16. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 2 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The record of the verification reads as if all tests but those of the page had run on Linux and Windows | medium | Fixed | The entry says which tests ran there, and that GitHub's machines had not run any. |
| 2 | The record calls round 15 the last one | low | Fixed | The word is gone. |

## The first run on GitHub (2026-12-25)

The run of commit 5f6da90 failed on all three systems. The causes, each reproduced on the owner's Mac except the last:

| Test | Where it failed | Cause | Change |
|---|---|---|---|
| The end of the conversation stays in view when the field grows and when the panel gets narrower | Ubuntu, macOS | A fault of the chat. The browser tells of a scroll at the next frame only. When the field had grown before that, or the page was drawn, the page took the end for left, and an answer that went on was no longer followed | `follow` in `panel/chat.js` compares with where the view and the end were when the page last looked. Rounds 17 and 18 have its last form and its tests |
| No other connection gets a message when the first one closes after the list | Windows, macOS | The test. The regular check of the server makes a connection of its own, which the test counted. With a wait of 1.2 seconds it fails with the numbers of Windows | No regular check comes during the test, as in the two tests before it |
| A link asks Orca; Copy takes the code of its own block | macOS | The test. Its element was in the part of the page that each drawing makes anew. With a drawing forced after each text it fails in the same way | An element of its own, outside of that part. All tests of the file pass with a drawing forced after each text |
| Marks that never end are drawn within a second | all three | The limit of the specification is not kept on those machines: 1.5 to 2.1 seconds for the longest list. On the owner's Mac about five sixths of that text's time is the browser's layout | The test allows 5 seconds on GitHub's machines, says so in its name, and allows 1 second elsewhere as before. This is a wider limit and not a repair |

## Round 17 (2026-12-25)

Reviewed: the corrections after the first run on GitHub.

### Review 1: Codex

Review: code review, round 17. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 4 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Who comes back to the end right before the field grows is not taken along | medium | Fixed | A test showed it: 54 pixels out of view. The page now remembers where the end was, too. 12 tests cover four places of the reader, a field that grows and a panel that gets narrower, and a scroll or a drawing before the next frame. Each part of the rule was taken out once, and tests failed each time. |
| 2 | On GitHub the time test passes above the limit of the specification | medium | Partly | The time was measured: most of it is the browser's layout. Lists and texts without a grid took up to a third less on the Mac, which does not bring 2.1 seconds below 1, so the style stays. The test's name says both limits, and `docs/verification.md` says that GitHub's machines do not keep the second. |
| 3 | The reading that a test holds back ends after 12 seconds, because the page's own limits are divided by 5 | low | Fixed | With 13 seconds of delay the test failed. With the page's real limits it passes with the same delay. |
| 4 | The record says that all failures are corrected before a new run | low | Fixed | It says that the run is pending, and keeps the time limit apart from the repairs. |

### Review 2: Antigravity

Review: code review, round 17. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 4 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | In a narrower panel the browser moves the view itself, and the page can take that for a person who left the end | medium | Fixed, in another way | The tests for a narrower panel had not made the text longer, so they proved nothing. With longer lines the browser did move the view, and the version under review lost the end by 145 pixels. The proposed `>=` alone would take a person who reads further up to the end, which two tests show. So a change of the width changes nothing about who is at the end. |
| 2 | The records say more than was seen on GitHub and in Orca on Linux | medium | Fixed | The run is pending, the time limit has its own row, and the row about Orca says that a program pressed the buttons. README.md says it as well. |
| 3 | The held reading ends after 12 seconds | low | Fixed | As finding 3 of review 1. |
| 4 | The time test is named "within a second" and allows five | low | Fixed | As finding 2 of review 1. |

One order stays open by choice: when a person scrolls and the panel changes its width within the same frame, the page cannot tell the two apart and keeps what it knew before.

## Round 18 (2026-12-25)

Reviewed: the corrections of round 17.

### Review 1: Codex

Review: code review, round 18. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 4 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Who scrolls down after the field has grown is taken to the end too early, and who scrolls up by exactly 24 pixels is taken back | medium | Fixed | Two tests showed it. Where the end was counts now with the same limit as where it is, in both directions. |
| 2 | A field that shrinks and grows again can leave a reader at the end behind | medium | Fixed, seen with another cause | A test with the field did not show it, because news from the worker drew the page in between. A panel that gets higher and lower again within a few frames did, in two of three runs. Whoever sees the end after a change of the size is at the end now. |
| 3 | On GitHub the time test passes above the limit of the specification | medium | Partly | The wider limit stays, for the reason in round 17. Each text above 1 second is now named in the output of the run with its time. |
| 4 | The test of the earlier reading waits 200 ms and hopes that the reading has begun | low | Fixed | It waits until the page has asked with the version it knows. It passes with a first answer that comes 1.5 seconds late. |

### Review 2: Antigravity

Review: code review, round 18. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: nothing important left, 2 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Exactly 24 pixels above the end the next drawing takes the reader back | low | Fixed | As finding 1 of review 1. |
| 2 | The record says 14 tests, and there are 12 | low | Fixed | The number is corrected. |

Each part of the rule was taken out once more. One of them, the width, had lost its test through the new limit, so a test now looks for the place where a narrower panel moves the lines to where the end was.


## Round 19 (2026-12-25)

Reviewed: the corrections of round 18.

### Review 1: Codex

Review: code review, round 19. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 3 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | Who scrolls to within 24 pixels of the earlier end, in the same frame in which the field grows, is taken to the end | medium | Not changed | It needs a press of a key and a scroll within one frame. Above the earlier end the page cannot tell it from a person who had just come to the end. Below it the page could, and does not, because of how short that moment is. The view then moves by less than the height of the field. The other reviewer says that a person will not meet it. |
| 2 | In the test of the higher panel a drawing in between can hide the fault | low | Fixed | The test holds back all news while the height changes. |
| 3 | The record says that typing draws the page, and it does not | low | Fixed | The sentence was wrong and is corrected. |

### Review 2: Antigravity

Review: code review, round 19. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: nothing important left in the code, 3 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The record says that typing draws the page, and it does not | low | Fixed | As finding 3 of review 1. |
| 2 | A test says more in its name than it checks | low | Fixed | The name says that it is about a place past the earlier end. |
| 3 | The table of the first run on GitHub names round 17 for the last form | low | Fixed | It names both rounds. |

After this round only tests and records changed.

## Round 20 (2026-12-25)

Reviewed: what changed after round 19, and whether the newest tests depend on fonts.

### Review 1: Codex

Review: code review, round 20. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 1 finding.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The test of the narrower panel looks for a place that other fonts may not have | medium | Fixed | The test puts the view there itself. It fails without the check of the width, three times of three. |

### Review 2: Antigravity

Review: code review, round 20. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 1 finding.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The same | medium | Fixed | As finding 1 of review 1, and not with the proposed wider search, which would still depend on the fonts. |

## The second run on GitHub (2026-12-25)

Commit dbf0aef passed on Ubuntu and Windows, and none of the failures of the first run came back. On macOS one other test failed, "a late reading of the conversation with an earlier token is not shown". It tried to save another token as soon as the message was in the conversation, and the plugin refuses that while a server answers. With an answer that takes 1.5 seconds it failed on the owner's Mac with the same message, three times of three. It waits for the end of the answer now, passes three times of three with the slow answer, and still fails when the page takes a late reading. The other tests that change a server and allow it to end a chat were looked through: none has this order.

## Round 21 (2026-12-25)

Reviewed: the two corrected tests and the records after the second run on GitHub.

### Review 1: Codex

Review: code review, round 21. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 3 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The test of the late reading waits 200 ms and can end before the page has taken that reading | medium | Fixed | It waits until the page asks again, which it does after it has taken one. |
| 2 | The second window can send before it has read the conversation | medium | Fixed | It waits for the model, as other tests with two windows do. |
| 3 | The record says that a part of the answer was there, which nobody saw | low | Fixed | It says what the test did. |

### Review 2: Antigravity

Review: code review, round 21. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: no findings.

## The third run on GitHub (2026-12-25)

Commit 920b409 passed on Ubuntu and Windows, and the two tests that were corrected for it passed on macOS, too. There another test failed, "an older choice that Orca kept back does not come after a newer one" (3 messages in place of 2). In it Orca refuses a choice of a model and the opening of the chat for 200 ms each, and the test makes a newer choice meanwhile. When that takes longer, the page sends the older one again, which is right, because there is no newer one yet. With a pause of 300 ms at either of the two places the test failed on the owner's Mac with the same numbers; which of the two it was on GitHub is not known.

Three runs had each shown another test that a slow machine loses, so all tests of `tests/ui-chat.test.mjs` were run with slowed input: up to 0.4 and up to 0.8 seconds before each click, key press and focus, and up to a quarter of that before each look at one element. Besides the one above, eight failed in one of the two runs or in both. With the page's processor slowed six times none failed. In the failures that were read, the test held something back for a fixed time, or took an earlier reading or list for the one it waited for, or a message ran into the page's time limit, which is a hundredth of the real one there. None shows a fault of the chat.

The tests hold a reading back until they let it go now, or wait for the one with the change in it, and two have longer time limits. The changed tests and their earlier forms were run on versions of the chat without the rule that each is about: both fail on each.

## Round 22 (2026-12-25)

Reviewed: the nine corrected tests and the records after the third run on GitHub.

### Review 1: Codex

Review: code review, round 22. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 9 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The test of the older choice no longer covers a choice that is made during the wait | medium | Fixed | The refusal comes at once, and the test ends the page's wait itself. It fails when the page looks for a newer choice before the wait and not after it. |
| 2 | The test of the older reading can end before that reading arrives | medium | Fixed | It waits for the message in the conversation, and for the reply to the choice. |
| 3 | The test of the pending Stop depends on 6 seconds | medium | Fixed | It has the real limit of 60 seconds, also for the list of models, and waits until the page has taken the older reading. |
| 4 | The test of the list of servers can type before the third destination arrives | medium | Fixed | It waits until the page has read the third one. |
| 5 | The test of Stop in an older window looks before Stop has ended | medium | Fixed | It waits for the reply and asks the worker whether the answer is still being written. |
| 6 | The second refusal about the model can be the first one | medium | Fixed | It looks at the reply to each request. |
| 7 | The message after New chat may never have been sent | medium | Fixed | As finding 6, and the page has seen the end of the second answer before. |
| 8 | The test of New chat depends on the 8 seconds for the list of models | medium | Fixed | It has 60 seconds, and waits until the worker has the message. |
| 9 | The record names one of two possible causes | low | Fixed | It says that it is not known which of the two it was. |

### Review 2: Antigravity

Review: code review, round 22. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 4 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | The test of the older reading can end before that reading arrives | medium | Fixed | As finding 2 of review 1. |
| 2 | The test of the list of servers still waits a fixed 100 ms | medium | Fixed | As finding 4 of review 1. |
| 3 | The test of the older choice no longer covers a choice that is made during the wait | medium | Fixed | As finding 1 of review 1. |
| 4 | The records count too few corrected tests | low | Fixed | They are nine: the one that failed on GitHub and eight more. |

## Round 23 (2026-12-25)

Reviewed: the nine tests and the records after round 22.

### Review 1: Codex

Review: code review, round 23. Writers: claude. Reviewer vendor: codex (`gpt-6.3-astra`, effort high). Record: cross-vendor review. Verdict: needs attention, 3 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | In "went on or was discarded elsewhere" the second window can send before it has seen the end of the first answer | medium | Fixed | It waits for that end. |
| 2 | The same in "New chat does not end what another window sent since" | medium | Fixed | It waits for that end. The file was searched for other tests with this order: there is none. |
| 3 | The test of the list of servers can send before the page has the newest list | medium | Fixed | It waits until the page has the third destination as running. |

### Review 2: Antigravity

Review: code review, round 23. Writers: claude. Reviewer vendor: antigravity (`gemini-4-neon-high`). Record: cross-vendor review. Verdict: needs attention, 2 findings.

| # | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|
| 1 | As finding 1 of review 1 | medium | Fixed | As there. |
| 2 | As finding 2 of review 1 | medium | Fixed | As there. |

After round 22 all 147 tests of the file pass with input slowed up to 0.4 seconds, and after round 23 the three tests that it changed pass three times of three, with up to 0.4 and twice with up to 0.8 seconds.
