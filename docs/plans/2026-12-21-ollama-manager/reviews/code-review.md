# Code reviews

Reviewers: Codex `gpt-6.3-astra` high and Antigravity `gemini-4-neon-high`. Writer: claude. Every review here is `cross-vendor`. Each finding was checked against the code before it was accepted; a fix has a test that fails without it.

## Task 1.1, round 1

| Finding | Outcome | Reason or evidence |
|---|---|---|
| Codex 1, Antigravity 3: a pull passes unknown fields and names on, also the token | fixed | Only `status`, `digest`, `total` and `completed` of the right type go on |
| Codex 2: no listener turns the check of the end off | fixed | Reading lines no longer depends on the listener |
| Codex 3, Antigravity 5: a request that cannot start blocks the queue | fixed | The turn is given back |
| Codex 4: a connection that comes after a cancel | fixed | The agent has to give up and call back when `cancel` aborts; the https agent looks once more in the step of the handover (task 1.2) |
| Codex 5, Antigravity 2: a read is sent again after other failures than a closed connection | fixed | Only after `ECONNRESET` or `EPIPE` on a kept connection. Antigravity's extra option for SSH: rejected, task 3.2 ends a lost SSH connection with its own reason, which is never sent again |
| Codex 6: a listener can change how a pull ends | fixed | The end is read first, the listener gets a copy |
| Codex 6: a listener that throws | rejected | The only listener is the plugin's own code; hiding its errors would hide a defect |
| Codex 7: a sign-in page counts as a deletion, an error as a load | fixed | Every answer is read; only a deletion may be empty |
| Codex 8: a list that is none reads as empty | fixed | `not-ollama` |
| Codex 9, Antigravity 4: a refusal keeps its connection | fixed | The connection ends at once |
| Codex 10: an empty `error` | fixed | The field counts, not its content |
| Codex 11, Antigravity 1: the token in capitals in a redirect | fixed | Replaced before the address is read |
| Codex 12: loading an embedding model can take twice the limit | fixed | One limit for both requests |
| Codex 13, Antigravity 6: `expires_at` that is no text | fixed | Left out |
| Codex 14, Antigravity 7: versions such as `1.2hello` | fixed | Three numbers, then the end, `-` or `+` |
| Codex 14: `0.5.0-rc1` | rejected | Builds after a release carry a suffix too (`0.5.0-3-gabc`), and the trial version has the same API |
| Antigravity 7: `0.5` | rejected | Ollama always sends three numbers |
| Codex 15, 16: the stand-in ignores how long a model stays, and counts closed connections | fixed | |

## Task 1.2, round 1

| Finding | Outcome | Reason or evidence |
|---|---|---|
| Codex 1: an empty first file of authorities is skipped | fixed | Only a file that does not exist is skipped |
| Codex 2, Antigravity 1: `OK` from a program that failed | fixed | Needs a clean end too |
| Antigravity 1: Windows skips a certificate it cannot read and checks the next one | fixed | The script stops at the first error. Seen on Windows 11: an unreadable first line, a line that is not base64 and no line end with exit 1 and no `OK`, a trusted root gives `OK` |
| Codex 3, Antigravity 3: a cancelled request leaves the system's program running | fixed | It ends with the request, and its folder goes |
| Codex 4, Antigravity 2: a connection that ends or is cancelled at the handover | fixed | The cancelled one: without the last look, 2 of 12 connections stayed open. The ended one needs nothing: a real socket reports its end after the handover, and Node's agent then frees the place |
| Codex 5, Antigravity 4: a lost connection reads as a refused certificate | fixed | Node's own verdict counts on Linux only |
| Antigravity 5: Windows reasons with a space | fixed | |
| Own check against real sites: the raw output of the macOS program was in the message | fixed | Only its reason, such as `NOT_TRUSTED` |

## Task 1.3, round 1

Codex's run ended without an answer: OpenAI's content filter stopped it. It was asked again in round 2.

| Finding | Outcome | Reason or evidence |
|---|---|---|
| Antigravity 1: a token that is gone from the key store sends the request without one | fixed | `signin` with the reason |
| Antigravity 2: an unreadable list is replaced at the start, so a restart forgets the notice | fixed | Nothing is written until the person saves a server |
| Antigravity 3: SSH hosts such as `[gpu-box:bad]` or `a:1:2` | fixed | Square brackets and more than one colon only for IPv6 addresses |
| Antigravity 4: stored entries that are only partly right | fixed | Every field has to read back as the same |
| Antigravity 4: names and destinations that are there twice in a stored list | rejected | They do no harm, and refusing them would hide the whole list |

## Tasks 1.1 and 1.2, round 2

| Finding | Outcome | Reason or evidence |
|---|---|---|
| Codex 1, Antigravity 1: `false`, `null` or `[]` counts as a deletion, a load or an unload | fixed | Only an object counts, for `/api/generate` one with `done: true`, for `/api/embed` one with `embeddings`, as Ollama's own source sends them |
| Codex 2: a token in capitals in a redirect becomes the token when the address is read | fixed | Replaced again after reading |
| Codex 3: a listener that cancels at `success` | fixed | The pull is over before the listener hears of it |
| Codex 4: the second try has the full time again | fixed | It has what is left of the first |
| Codex 5: a list in which no entry can be read is shown as empty | fixed | `not-ollama` |
| Codex 6: a token that is the word `success` | fixed | The end is told apart before the text is replaced |
| Codex 7: a test can wait for ever | fixed | It waits 2 s at most |
| Codex 8: `-q` is missing for the macOS program | rejected | With `-q` the program gives no reason, and the message has to name one. A deviation from step 8 of task 1.2, seen with real certificates |
| Codex 9: an unused switch in the stand-in | fixed | Removed |
| Own finding while building task 1.4: a request cancelled before its connection began crashed the worker | fixed | The agent threw an error of another kind, whose `code` is a number |

## Task 1.3, round 2

| Finding | Outcome | Reason or evidence |
|---|---|---|
| Codex 1: two stored servers with one token | fixed | Such a list is not read |
| Codex 2: a token that is neither text nor `null` removes the saved one | fixed | Refused |
| Codex 3, Antigravity 2: a token that is replaced while it is read | fixed | Read again |
| Codex 4: a selection that was not saved is reported as saved | fixed | Refused, the old selection stays |
| Codex 5, Antigravity 3: a failed first save forgets the notice about an unreadable list | fixed | The notice is stored with the list until a server was saved |
| Codex 6: a stored token without its address | fixed | `signin` with the reason |
| Codex 7: `sshAddress` is exported | rejected | Task 1.4 shows the address with it |
| Antigravity 1: `get` hands out the stored entry with the name of its secret | fixed | It gives what `list` gives |

## Task 1.4, round 1

| Finding | Outcome | Reason or evidence |
|---|---|---|
| Codex 1: a request that waits goes to a server that was removed or changed | fixed | The connection is dropped in the moment the list is written, before the token is deleted |
| Codex 2: Test connection and Refresh answer for an earlier destination | fixed | The destination is checked again after the work |
| Codex 3, Antigravity 2: Test connection goes on when the worker ends | fixed | It is closed with the worker |
| Codex 4, Antigravity 1: a connection that is just opening is opened again when the worker ends | fixed | Nothing is opened after the end, and the end waits 1 s at most |
| Codex 5: a list version of another server | fixed | Refused with `dest` |
| Codex 6: a server that is left before its first check ended stays "not checked" | fixed | The check goes on |
| Codex 7: the models in memory are read last when everything is due | fixed | They are read first |
| Codex 8: the second try waits behind other requests | fixed | It keeps its turn |
| Codex 9: a failure from before a change is shown | fixed | Read again, as a success is |
| Codex 10: long names and addresses are cut | fixed | They come back as they were saved |
| Codex 11: one large item is never given | fixed | A part has at least one item |
| Codex 12: Test connection has a connection of its own | fixed | For a server that was not changed. Another address or token cannot use the kept connection |
| Codex 13: a server does not count as changing while the key store is asked | fixed | Marked before the first wait |
| Codex 14: models that are left out are not counted | fixed | They are |
| Codex 15: a repeated first save makes a second copy of an unreadable list | fixed | One name for each start of the worker |
| Codex 16, Antigravity 5: removing another server restarts the selected one | fixed | Only when the selection changed |
| Codex 17, Antigravity 6: the stand-in for Orca leaves timers | fixed | Cleared with every end |
| Codex 18: no test plays a change of the project | rejected | The worker does not listen to Orca's events, and the stand-in has none, so a worker that did would fail every test |
| Antigravity 3: a saved SSH host is contacted at once, a new name starts a check | fixed | Neither happens |
| Antigravity 4: a request that is already over opens a page | fixed | It does not |
| Antigravity 7: `deactivate` fails after a failed `activate` | fixed | It ends quietly, both are tested |

## Task 1.4, round 2

| Finding | Outcome | Reason or evidence |
|---|---|---|
| Codex 1, Antigravity 1: Test connection sends a request after its server changed | fixed | The destination is compared once more right before sending |
| Codex 2, Antigravity 3: a silent server is found out after 16 s, and a failed memory read is repeated with everything else | fixed | An opening check begins with the version. Later a memory read that finds the server away sets its state, any other failure only marks that list |
| Codex 3, 6: the opening check is lost or doubled when the selection changes | fixed | A server has one visit at a time, which belongs to the open panel and is shared by all who want it |
| Codex 4: a request that waits for a connection stays pending after the end | fixed | It ends when its server is dropped |
| Codex 5: `deactivate` waits for an `activate` that never ends | rejected | Orca itself waits at most 2 s, and before `activate` has ended there is no timer, request or connection to end. One that ends late is closed at once |
| Codex 7, 12, Antigravity 2, 4: selecting, saving and removing at the same time watch the wrong server, twice or not at all | fixed | One function follows every write of the list, in the moment it counts, instead of three handlers |
| Codex 8: a failed memory read starts everything every 5 s | fixed | See above |
| Codex 9: a part of a list above 512 KiB | fixed | Texts that other parts of the worker hand in are cut to 2,000 characters |
| Codex 10: removing a token that is not there counts as a change | fixed | It does not |
| Codex 11: a restart makes a second copy of an unreadable list | fixed | The key comes from the content |

## Task 1.5, round 1

| Finding | Outcome | Reason or evidence |
|---|---|---|
| Codex 1: a late state answer brings back an earlier worker | fixed | Requests for the state are numbered; the answer of another worker counts only when it was asked for later |
| Codex 2: lists of the earlier worker stay visible | fixed | A list belongs to its worker |
| Codex 3: edits during Save are lost, the message names the wrong server | fixed | The fields cannot be changed while the form is saved |
| Codex 4: a failure is not seen when the form was closed during Save | fixed | It is shown as a message on the page |
| Codex 5, Antigravity 1: the panel asks for a list in a loop | fixed | It asks again only when the state named another version meanwhile |
| Codex 6, Antigravity 3: the token's buttons do not end a running test | fixed | They do, and do nothing during Save |
| Codex 7: a line break inside a pasted token gets lost | fixed | Such a paste is refused with the reason |
| Codex 8: a request above 64 KiB is reported as lost | fixed | It is not sent, and the form says why |
| Codex 9: old numbers of models look current | fixed | A row names the time of the oldest thing it shows |
| Codex 10: an open menu keeps old data of its server | fixed | Edit and Remove take the present data, the button's name follows, and the menu closes when its server is gone |
| Codex 11: the focus lands on another action | fixed | Every action has its own key |
| Codex 12: an open menu ends up outside of a narrowed panel | fixed | It closes when the panel changes its size |
| Codex 13: a long version runs into the buttons | fixed | It wraps |
| Codex 14, 15: two tests prove less than they say | fixed | One part of the address is changed in place; one deadline of 3 s from the return |
| Codex 16: "0 in memory" is left out | fixed | It is shown |
| Codex 17: unused code for a success message | fixed | Removed |
| Antigravity 2: after Replace there is no way back | fixed | "Keep the saved token" and "Remove the saved token" stand below the field |
| Antigravity 4: the error of a saved token is not linked to its buttons | fixed | `aria-describedby` |

## Task 1.4, round 3

| Finding | Outcome | Reason or evidence |
|---|---|---|
| Codex 1: Test connection sends after its server was removed | fixed | A server's entry has one signal that ends what was started for it |
| Codex 2, Antigravity 1: Refresh goes on with a server's new destination | fixed | The destination is compared again after the wait |
| Codex 3: a server whose lists ask for a sign-in alternates with Running | fixed | A failed list that says the server is away sets its state, and a server that was away is Running only when its lists answered |
| Codex 4: a replaced token leads the old visit to the new connection | fixed | It ends before it sends anything |
| Codex 5: a new panel takes over a connection attempt of the closed one | rejected | The attempt belongs to the server and has its own time limit. What it says after the reopening is news about the same destination, and a second attempt beside it would not be faster |
| Codex 6: Refresh and the regular reading overlap | fixed | The regular reading joins a running check |
| Codex 7: an overdue reading waits 5 s more | fixed | It comes right after the check that delayed it |
| Codex 8: Test connection waits for a key store that never answers | fixed | It ends with the worker |
| Codex 9: `answer` is public without need | fixed | Removed |

## Tasks 1.4 (round 4) and 1.5 (round 2)

| Finding | Outcome | Reason or evidence |
|---|---|---|
| Codex 1: a change that is still running when the worker ends writes over the next worker's list | fixed | An ended worker writes no list any more |
| Codex 2: a key store that never answers stops every further check of a server | fixed | It has the time limit of a check, and the next check asks it again. This replaces the rejection of round 3, Codex 5 |
| Codex 3: models of the new address stand under the old one | fixed | The page takes a server only with the destination that the state names |
| Codex 4: Refresh and the regular reading of the memory overlap, or it comes late | fixed | The pause counts from the last reading, whoever started it |
| Codex 5: Test connection succeeds with a token that was replaced meanwhile | fixed | It ends with the server's entry, also while it waits for the connection |
| Codex 6: a new server is Running until its lists ask for a sign-in | fixed | It turns Running when its lists answered |
| Codex 7: an open menu keeps the earlier destination and name | fixed | It closes when the destination changes, and takes over a new name |
| Codex 8: a field's error after Test connection is not announced | fixed | The field gets the focus, as after Save |
| Codex 9: `refresh(id)` of the plan does not work any more | fixed | Without a destination it takes the present one |
| Codex 10: an error about a derived name stays after the address was changed | fixed | It goes with the address when the name is empty |
| Codex 11: the port in a test sometimes stays the same | fixed | The digit is a number now, and the whole address is compared |
| Antigravity 1: a wait on a signal that has already ended never ends, and Test connection still sends after the worker's end | fixed | Both end at once. The part about the page's own signal is rejected: nothing is sent after it, and nobody reads the answer |
| Antigravity 2: field errors of Test connection and a refused paste are not announced | fixed | The field gets the focus, and the token's hint is a live region |
| Antigravity 3: joining a running check delays an overdue reading of the memory | fixed | See Codex 4 |
| Antigravity 4: the test for Refresh during a check runs after the check | fixed | The first list of models is held back now; without the wait the test fails |

## Tasks 1.4 (round 5) and 1.5 (round 3)

| Finding | Outcome | Reason or evidence |
|---|---|---|
| Codex 1: an ended worker still writes when it was just keeping an unreadable list | fixed | The end is checked right before the list is written |
| Codex 5: a key store that does not say whether it is there blocks every change | fixed | It has the time limit of a check, then the token is refused with the reason |
| Codex 6: a check by hand is followed at once by the regular one | fixed | The time of the last check belongs to the server, whoever started it |
| Codex 7: an open menu keeps the old address while the new list is on its way | fixed | The state decides, which knows first |
| Codex 16: the test for Refresh during a check depends on timing | fixed | The first list is held back until the test lets it go |
| Antigravity 5: the time an answer takes is added to the 5 s of the memory | fixed | The pause counts from the request |
| Antigravity 6: a key store that never answers holds up the worker's end for 1 s | rejected | That is within the 2 s Orca gives, and Node's timer does not keep a process alive |
| Antigravity 10: a second menu that opens over the first one is not followed | fixed | The first one closes before the second one counts |

## Task 1.6 (round 1)

| Finding | Outcome | Reason or evidence |
|---|---|---|
| Codex 2, Antigravity 2: a version without an end makes an answer that Orca drops | fixed | The version is cut where it is read, and the check of every answer's size is back, as the plan asks |
| Codex 3: details can show the answer of an earlier destination | fixed | The sheet closes when its server is no longer the one that is shown |
| Codex 4, Antigravity 1: filter and sort stay in use while their fields look empty | fixed | The fields show what is in use |
| Codex 8: old rows get the number, size and time of the next list | fixed | Each version of a list keeps what is known about it |
| Codex 9: a failed refresh of an empty list still says that nothing is installed (R11-S4) | fixed | The reason is shown instead |
| Codex 10: the last models in memory disappear when the connection fails (R20-S3) | fixed | They stay below the reason, with their time |
| Codex 11: details that got lost are not asked for again | fixed | Asked again with a pause while the sheet is open |
| Codex 12: the size on the disk counts only the models that are shown | fixed | The worker adds up all of them, and gives no size when one is not known |
| Codex 13, Antigravity 4: a screen reader is not told that the details arrived | fixed | One status line stays in the sheet and says the outcome |
| Codex 14: the keyboard test does not open details, and search fields are not checked for a name | fixed | Both are |
| Codex 15: only the date of a change is shown, and never the year 1970 | fixed | Date and time. The year 1 stays out, Ollama writes it when it does not know |
| Codex 17: short texts are cut by bytes, and capabilities after 50 | fixed | By 2,000 characters, and capabilities by what they take together |
| Antigravity 3: the number of found models is said by an element that is replaced | fixed | It is kept |
| Antigravity 7: an empty list of capabilities gives an empty row | fixed | Left out |
| Antigravity 8: tests depend on the computer's language and time zone | fixed | The test browser has both set |
| Antigravity 9: the test for the focus can pass without the code it is about | fixed | The field has the focus before the list is read, and the test fails without the key |
| Antigravity 11: "No model has “” in its name" when no name can be shown | fixed | Only the note is shown |

## Task 1.6 (round 2), and what was left of 1.4 and 1.5

| Finding | Outcome | Reason or evidence |
|---|---|---|
| Codex 1, Antigravity 1: a list that arrives late hides that a newer reading failed | fixed | What the state says about the same version wins |
| Codex 2: details of an earlier worker stay when Orca restarts it | rejected | They come from the same server and destination, and what a model is does not depend on the worker |
| Codex 3: a memory reading of more than 5 s is followed by a pause, not by the next one | rejected | The next one would never stop asking a server that is too slow already. R20-S1 is about servers that answer within 1 s |
| Codex 4, Antigravity 4b: a refresh that fails during a check by hand brings the next check too soon | fixed | The check by hand decides |
| Antigravity 4a: a check that took longer than 30 s is followed by another at once | fixed | A pause comes first |
| Codex 5: the menu of a server that just moved opens again, and Edit adds a server | fixed | It does not open until the new list is there |
| Codex 6: a missing model does not have the list read again while another server is checked | fixed | It is asked for in any case |
| Codex 7: a long reason takes a part of a list over 512 KiB | fixed | The parts leave room for it |
| Codex 8, Antigravity 3: models in memory whose names cannot be shown count as none | fixed | The number is the one the server gave |
| Codex 9: memory on the GPU is not shown without the whole size | fixed | Shown without a percentage |
| Codex 10: a cut can split a character in two | rejected | The text says that it was cut, and a sign at its end harms nobody |
| Codex 11: a test does not check the time of an older version | fixed | Exact times |
| Antigravity 2: a filter from another server says that no model matches where none can be shown | fixed | Only the note is shown |

## Task 2.1 (round 1), and the last fixes of 1.6

Codex:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: a write that is still under way can replace the operations of the next worker | fixed | The end of the worker waits for it, for up to 1 s of the 2 s that Orca gives |
| 2: an end that was shown is lost when the worker ends before it is saved | fixed | Saved within the same second |
| 3: a second request for a pull succeeds although the first could not be saved | fixed | Both wait for the same write |
| 4: the models are still read after the worker ended | fixed | The connection of the pull is closed, and the pull stays Done |
| 5: Dismiss succeeds while Resume is being saved | fixed | Refused, and Clear ended leaves it |
| 6: a stored update is accepted that the page cannot show | rejected | Nothing stores one before task 2.2, which shows it |
| 7: an earlier problem hides that an end could not be saved | fixed | Both are shown, the newer one first |
| 8: a pull answered with 401 or 403 is Interrupted, not Failed | rejected | That is the sign-in in front of Ollama, not a report about the model, and Resume works after the token was entered |
| 9: progress is lost when a report leaves out a number | rejected | Ollama's documentation: `completed` can be missing until any of the download is completed. The total is always there |
| 10: a pull that ended at once is announced as started | fixed | One announcement with everything that is new |
| 11: the focus goes to Add server when the button that opened a form is gone | fixed | It goes to the section the button was in |
| 12: a late list loses the failure when the next version is loading | fixed | The state's words are kept with the list |
| 13: a slow memory reading is followed by a pause | rejected | As before: the spec speaks of a refresh that waits for another request, not for its own answer |
| 14: a test of progress goes around the page's subscription | fixed | It waits for the next revision |
| 15: 0% on the GPU when the size is 0 | fixed | No percentage without a size |
| 16: a cut can split a character | fixed | Reported three times, and it takes one expression |

Antigravity:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: as Codex 4 | fixed | |
| 2: as Codex 3 | fixed | |
| 3: as Codex 5 | fixed | |
| 4: a pull waits "for the pull" when the deletion ended while it was saved | fixed | It no longer says that it waits |
| 5: announcements are wrong, overwritten, repeated or late | fixed | As Codex 10, for rows that are folded away too, and the same text twice is read twice |
| 6: an error in a form is not read out, and the form of a pull stays open for a server that moved | fixed | |
| 7: Resume says nothing when the model is already being pulled | fixed | The running pull is shown and announced |
| 8: as Codex 7 | fixed | |
| 9: as Codex 15 | fixed | |
| 10: stored operations are checked too little | rejected | Only the plugin writes them. A list that is no list is caught |

## Task 2.2 (round 1), and the fixes of 2.1

Codex:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: another request can delay a deletion after the model was looked at | fixed | Both requests go over a connection of their own |
| 2: a click that began before the question changed answers the new one | fixed | The button is another one after every answer |
| 3: after 1 s a write that is under way can still replace the operations of the next worker | rejected | Orca has that write already, and a plugin cannot take it back. Nothing new is written after the second |
| 4: the second question does not say that the server moved | fixed | It has its own words, and the worker says where the server points now |
| 5: a reading that is repeated after an update can hide that the first one failed | rejected | The repeated one is just as direct: the update still holds the model, so nothing of the plugin can have changed it |
| 6: Update becomes a pull when one is running | fixed | Refused, naming the pull. A pull still joins an update |
| 7: a deleted model can stay in the list, or leave a wrong total | fixed | The list shown is the one that was read for the deletion, without that model |
| 8: Delete does not name an update that runs already | fixed | It does, and asks nothing |
| 9: a deletion reads the models again without a panel | fixed | It does not read them again at all |
| 10: Resume is announced with its earlier end, and of two starts only one | fixed | Each start is known by its id and its time |
| 11: a late list loses its failure when the next version is on its way | rejected | It is on the screen only until that version arrives over the same connection |
| 12: a pull answered with 401 or 403 is Interrupted, not Failed | rejected | As before. In Ollama's source the pull handler answers with 400 or with a stream, so those two come from something in front of it |
| 13: two stored operations with the same id | rejected | As before: only the plugin writes them, each with a new random id |
| 14: the second question leaves out whether the model is a remote one | fixed | |
| 15: a test of progress does not look at the numbers | fixed | They have to grow within 2 s |
| 16: a pull looks for a digest that only an update needs | rejected | One look through a list, and one path instead of two |

Antigravity:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: requests that arrive while the worker ends are still accepted | fixed | Refused from that moment on |
| 2: a cancellation is lost when the worker ends while the operation is being saved | fixed | The end of the worker waits for it |
| 3: as Codex 10 | fixed | |
| 4: a server that moved leads to an error or to the old words | fixed | The worker compares, so it does not matter what the page knows. When the new server has an error, that error is shown under the old question, and nothing is deleted |
| 5: a screen reader does not hear the new question, nor the same refusal twice | fixed | |
| 6: as Codex 14 | fixed | |
| 7: the models are read again after every attempt | fixed | As Codex 9 |
| 8: a pull says that it waits for a deletion that has ended | fixed | |

## Task 2.3 (round 1), and the fixes of 2.2

Codex:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: a deletion puts an old list over what changed meanwhile | fixed | It takes only its own model out of the list that is shown now, and older readings no longer count |
| 2: a deletion confirmed for a server that moved asks the new one | fixed | The new place hears nothing. The next question comes from the list the panel shows of it anyway, and the model is looked at again before it is deleted |
| 3: Unload is offered on a server that is Not Ollama or Too old | fixed | Nothing is offered there, Resume included, and open forms and questions close |
| 4: Cancel does not end a load while the memory is read after it | fixed | A load is over with the server's answer. The memory is read after that |
| 5: a repeated reading can turn an update around | fixed | The earlier rejection was wrong: another program can change the model between the two. Only the first answer after the pull counts |
| 6: every deletion opens a connection, against P9 and the spec | fixed | Both requests go over the kept connection in one turn, with nothing between them |
| 7: the panel takes two names of one model for two models | fixed | The worker gives every item the full name of its model, and the panel compares that |
| 8: an open menu keeps what can no longer be done | fixed | It closes when its entries would be others |
| 9: more than 1,000 parts, or parts with very long names, give a wrong percentage | fixed | Then no numbers are shown |
| 10: a load pushes a saved pull out of the list, which comes back after a restart, and dismissing a load writes | fixed | The list is written exactly when what is saved changed |
| 11: the time can be changed after the form was sent | fixed | |
| 12: an end is announced twice when the answer to the start comes late | fixed | Each run is announced as ended once |
| 13: the test of progress does not enforce the 2 s | fixed | It does, for the version that the answer named |
| 14: the test of a load during an unload takes the claim by hand | fixed | A held unload and a held deletion, each ending well and badly |

Antigravity:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: as Codex 1 | fixed | |
| 2: as Codex 3 | fixed | Unload is offered only while the server runs |
| 3: as Codex 7 | fixed | |
| 4: as Codex 4, also behind a slow request | fixed | Not over the connection of the load, as proposed, because the spec keeps that for the load. The load does not wait for the reading at all |
| 5: as Codex 12, and of two runs of one pull the later one can be lost | fixed | |
| 6: the same refusal twice is not read out in the forms | fixed | |
| 7: as Codex 10, also with a list that cannot be read | fixed | |
| 8: as Codex 13 | fixed | |

Automated security review of the commits of 2.1 and 2.2: a server could fill the memory with parts of a pull. Fixed, at most 1,000 are kept.

## Task 2.4 (round 1), and the fixes of 2.3

Date: 2026-12-22. Reviewers: Codex `gpt-6.3-astra` high and Antigravity `gemini-4-neon-high`, read only, on the same frozen copy. Each review was processed on its own.

Codex:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: lists are read after the last operation while no panel is open | fixed | Read again only while a panel is open. A panel that opens later reads everything itself |
| 2: a status bar that fails at once leaves a pull running for good | fixed | No failure of the status bar reaches what called it. It is logged, and the item is sent again later |
| 3: the notification after a restart can be lost, or come twice | fixed in part | What nobody was told yet is saved with the pull, so a worker that ends within the 3 s leaves it to the next one. It can still come twice when Orca saves nothing at all, because then nothing can be remembered |
| 4: a deleted model stays under another of its names | fixed | |
| 5: a deletion from more than 2,000 models leaves 1,999 and an old note | fixed | A list that is not whole is read again |
| 6: an open menu keeps Load after the model moved to another host | fixed | It looks at the model as it is in the list now |
| 7: notifications and updates after the worker was closed, or with a panel that has just opened | fixed | Both are looked at directly before sending |
| 8: an older update of the item can come last | fixed | One after another |
| 9: the notification after a restart has the server's old name | fixed | |
| 10: a long model name leaves no room for the result | fixed | |
| 11: Orca's program is looked for in every folder above the app | fixed | Only in the app's own folder |
| 12: a name of 2,000 characters is two models | fixed | |
| 13: two first clicks look for the installation twice | fixed | |
| 14: the test of progress does not count the time of the list | fixed | |

Antigravity:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: as Codex 7 | fixed | The command and the listeners are not taken back one by one, because Orca ends the worker with them |
| 2: a second request for the models after a pull whose own reading failed, and as Codex 1 | fixed in part | None without a panel. With one open, the list is read again on purpose, so that it does not stay out of date. Task 3.2 adds the exception for SSH |
| 3: a deletion that waits takes its number too early, and what it finds is thrown away | fixed | Its turn has to come first |
| 4: as Codex 9, also for a server that is gone | fixed | |
| 5: as Codex 10, also for long names of servers | fixed | |
| 6: the test of the number uses one server only | fixed | |

Found while fixing: when the plugin could not start, the timer of the status bar went on. It is started last now.

## Task 3.1 (round 1), and the fixes of 2.4

Date: 2026-12-22. Reviewers: Codex `gpt-6.3-astra` high and Antigravity `gemini-4-neon-high`, read only, on the same frozen copy. Each review was processed on its own.

Codex:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: two long names that differ at the end are one model | fixed | The full name is kept whole |
| 2: a deleted model stays in a list that is not whole when the list cannot be read again | fixed | It leaves at once, and the list is marked as out of date until it was read |
| 3: an interrupted download counts as told before Orca took the notification | fixed | |
| 4: three questions to the SSH client can take 30 s | fixed | One limit of 5 s for all |
| 5: a jump host that says nothing is taken for the host | fixed in another way | The real client writes the same text whichever of the two is silent, so the reason names both. A jump host that ends the connection is named now |
| 6: a pull that ended while the panel was open can be told after it closed | fixed | |
| 7: a status bar update without an answer stops all later ones | fixed | Given up when the next one is due |
| 8: the search for host names has no limit | fixed | 100 files, 1,000 names of at most 255 characters, and no search after that |
| 9: the test of the options takes its list from the code | fixed | The test has a list of its own |
| 10: servers of the tests stay when one does not start | fixed | They also end when the tests are ended by force |
| 11: a test can wait forever for the shared connection | fixed | |
| 12: a command that cannot be registered leaves timers | fixed | Timers start last |
| 13: a test leaves a file behind | fixed | |
| 14: the stand-in does not measure whether there is a terminal | rejected | Node makes a child lead its own group only with `detached`, and that starts a session, which has no terminal. The comment there says so |

Antigravity:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: a condition in the configuration can bring in a jump host after the check | fixed | `ProxyJump=none` for both, except next to a person's own proxy command, which it would replace. The last look refuses a jump host |
| 2: wrong host, or no reason, with a greeting, a break before the login, or too many keys | fixed | Checked against 21 cases with the real client |
| 3: the search for host names, as Codex 8 | fixed, one part rejected | `**` is one `*` now. An unreadable folder does not make the search fail: tried in Node 24.23 and 26.15, and a test keeps it so |
| 4: after a failed status bar update a newer state waits a minute | fixed | |
| 5: as Codex 3, and a resumed download can be told as interrupted | fixed | |
| 6: as Codex 1 | fixed | |
| 7: as Codex 2 | fixed | |
| 8: `CanonicalizeHostname yes` is lost behind a jump host | fixed | Set to `always` there. Confirmed with the real client |
| 9: IPv6 addresses with a zone are refused, and `[` in a user reaches a command | second part fixed | The first part is wrong: Node accepts zones, tried in both versions |
| 10: as Codex 9 and 13, and the command for the jump host is never run by a client | fixed | The test runs it through the shell with `-G` |

## Task 3.2, the part of the worker (round 1), and the fixes of 3.1

Date: 2026-12-22. Reviewers: Codex `gpt-6.3-astra` high and Antigravity `gemini-4-neon-high`, read only, on the same frozen copy. Each review was processed on its own. Every fix has a test that fails without it.

Codex:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: on Windows what an SSH process started stays when that process ends by itself | fixed | Confirmed with the real client: next to a silent host the jump host's process lived on for more than 30 s. It is looked up by its parent's number and time |
| 2: an update can tell a result after the server refused its last question | fixed | The other connection is asked only when the own one is closed |
| 3: an answer that was still in the pipe makes a server Running again | fixed | |
| 4: a connection that was being prepared starts after the last one was lost | fixed | |
| 5: a condition can bring in a jump host after the last look, next to a person's own proxy command | fixed in part | The proxy command is named on the command line now. It is not where naming it would change its meaning: with `CanonicalizeHostname yes`, and for a jump host when the command has quotes. There a condition would have to change in the moment between the last look and the start |
| 6: Connect fails for a server that is not selected and closes after each answer | fixed | |
| 7: Test connection hides the reason, and asks twice | fixed | |
| 8: an Ollama that an action finds stopped is asked again by itself | fixed | |
| 9: a silent load does not keep its server Running when the panel opens | fixed | |
| 10: the panel in another window does not bring a lost connection back | fixed | |
| 11: a download that was resumed and ended can be told as interrupted | fixed | The text is made after the setting was read |
| 12: a status bar update that comes too late stays over a newer one | fixed | |
| 13: after a deletion a list that is not whole keeps a wrong note or total | fixed | |
| 14: a test takes three options from the code | fixed | |

Antigravity:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: what a person does with a server without a connection hides the reason and the command, and Test connection leaves it connected | fixed | |
| 2: as Codex 9 | fixed | |
| 3: a normal end is taken for a loss in two moments between two answers | fixed | What counts now is whether an answer has begun and not ended |
| 4: the jump host is named when the host behind it ends the connection before the login | fixed | Not seen with OpenSSH 10.6, which writes one line less than the versions before |
| 5: a process can stay when its request is cancelled as it starts, and as Codex 4 | fixed | |
| 6: Sign-in needed, Not Ollama and the like turn into Not connected on a server that is not selected | fixed while the panel is open | When it opens, R4-S6 asks for Not connected on a server without a connection |
| 7: a server that was being connected when the panel closed stays Not checked | fixed | |
| 8: a finished pull starts a connection for a list that nobody sees | fixed | |
| 9: a status bar update without an answer is logged after the worker ended | fixed | |

## Task 3.2, the page (round 1), and the fixes of the part of the worker

Date: 2026-12-22. Reviewers: Codex `gpt-6.3-astra` high and Antigravity `gemini-4-neon-high`, read only, on the same frozen copy. Each review was processed on its own. Every fix has a test that fails without it.

Codex:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: some proxy commands still leave the way open | fixed in part | The way is always named now. With `CanonicalizeHostname yes`, `always` is added where a trial with `ssh -G` shows that it is needed, and a configuration that changed meanwhile is refused. What is left: a jump host's own proxy command that no quotes can hold stays in the configuration. A condition would have to change in the moment between the last look and the start, and refusing would break setups that work |
| 2: on Windows what an SSH process started stays when that process ends normally | fixed | |
| 3: closing and opening the panel while SSH is prepared fails an operation, or leaves the server Not checked | fixed | Connections that are being prepared count now |
| 4: an answer that broke off can still give an update a result | rejected | The second read is also made from the server, directly after the pull. So the condition of R18-S3, that the list cannot be read, does not hold, and the result is true |
| 5: a late status bar update can stay over a newer one | fixed | |
| 6: opening the panel in another window checks nothing | fixed | |
| 7: a typed token is lost when the kind is switched | fixed | |
| 8: Connect in the menu of a server that is not selected hides why it failed | fixed | It selects the server |
| 9: a test result can appear after another window changed the server | rejected | The result is about what stands in the form, and Save is refused when the saved server changed meanwhile |
| 10: the timer of Copy brings an old command back | fixed | |
| 11: the busy Connect button still sends requests | fixed | |
| 12: changing the port leaves the error about a duplicate | fixed | |
| 13: the keyboard test does not see a missing focus ring | fixed | |

Antigravity:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: as Codex 3 | fixed | |
| 2: as Codex 7 | fixed | |
| 3: as Codex 11 | fixed | |
| 4: on Windows, processes stay when the parent ends in the moment it is ended, as Codex 2, and the window of time is too narrow | fixed, one part rejected | 1 ms more is enough. A second would take in processes that are not its own, because Windows uses numbers again |
| 5: an old reason stays when a later connection is refused | fixed | |
| 6: as Codex 10, and Copied disappears at the next redraw | fixed | |
| 7: a screen reader does not hear that the command was copied, or was not | fixed | |
| 8: an open menu keeps Connect when the state changed, and offers Check again while connecting | fixed | |
| 9: a test depends on a slow connection, and as Codex 13 | fixed | |
| 10: as Codex 5 | fixed | |
| 11: the focus ring of a section is cut off | fixed | |

## Task 3.3, and the fixes of the page of task 3.2

Date: 2026-12-22. Reviewers: Codex `gpt-6.3-astra` high and Antigravity `gemini-4-neon-high`, read only, on the same frozen copy. Each review was processed on its own. Every fix has a test that fails without it.

Codex:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: Stop can end a server that was started again meanwhile in another window | fixed | Stop names the start that the person saw |
| 2: a process number can be in use again when a process is ended | fixed in part | What a stopped Ollama leaves is ended in the moment it exits, no longer after the disk was read. For the rest, Node holds a process on Windows until it has reported its end, and a number comes back only after all others were used |
| 3: the suggested command stops every Ollama | fixed | It stops what listens on the address of this computer's Ollama. Tried on macOS, Linux and Windows |
| 4: a proxy command of a jump host with both kinds of quotes leaves the way open | fixed | Its quotes are kept, on Windows too, tried with the real client on the three systems. One that cannot be passed on starts nothing |
| 5: the output of Ollama, with the password of a proxy, stays in a file | fixed | The file is deleted once Ollama answers, and when the worker ends |
| 6: the value of `OLLAMA_HOST` is shown | fixed | The note names the setting only |
| 7: Stop says that it worked when the process still runs | fixed | |
| 8: the checks of a start go on when the panel is closed, and beside the other requests | fixed | They end with the last panel and use the same connection |
| 9: on Windows a setting of the computer can win over the person's | fixed | |
| 10: a load without an answer can show Not connected after the panel is opened again | rejected | A load is chosen from a list of models, and a server whose list has answered is Running and stays so. Without any answer nobody knows whether there is a connection, and a host that never answers must not show Running |
| 11: "It still runs" stays after the server ended | fixed | |
| 12: a test result can appear after another window changed the server | rejected | As in the review before: the result is about what stands in the form, and Save is refused |
| 13: in a dialog a screen reader does not hear whether something was copied | fixed | Also what is said just before a dialog closes |

Antigravity:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: the login shell gives the settings of Orca back | fixed | |
| 2: the test with PowerShell passes when PowerShell fails | fixed | |
| 3: a test fails on Windows, because the command is another one there | fixed | |
| 4: a worker that ends while Ollama is being started still starts it | fixed | |
| 5: as Codex 9 | fixed | |
| 6: as Codex 2, for the second signal after the disk was read | fixed | |
| 7: Copied is read out twice, and Running and the note are not read out | fixed | |
| 8: Copied stays when the command is drawn anew within 2 seconds | fixed | |
| 9: a program that was ended by a signal counts as successful | fixed | |
| 10: a second window ends a reading and its connection | fixed | |

While these were fixed, the tests showed one more: on a Mac, the tests that play Windows wrote the output file into the working folder. The folder is now always made with the paths of the real system.

## Task 4.1, and the fixes of task 3.3

Date: 2026-12-22. Reviewers: Codex `gpt-6.3-astra` high and Antigravity `gemini-4-neon-high`, read only, on the same frozen copy. Each review was processed on its own. The fixes in `worker/` and `panel/` have tests that fail without them. The script that changes whom a computer trusts runs for the first time on GitHub's machines.

Codex:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: the suggested stop command can end another program that listens on the port | fixed | It ends only a program named `ollama`. The test looks what the command finds on macOS, Linux and Windows, and ends nothing |
| 2: the README promises that a started Ollama listens on this computer only, but the app keeps its own settings | fixed | The README says so |
| 3: the question of a start and its output file outlive the last panel | fixed | The question is dropped, and the file is deleted as soon as it is open |
| 4: an Ollama that ends later leaves the old state in the server list | fixed | |
| 5: an SSH server whose load has no answer comes back as Not connected | fixed in another way | It shows Not checked. Without an answer nobody knows whether Ollama runs there |
| 6: a test result appears after another window changed the server | fixed | The form says that the server was changed or removed |
| 7: the tests of trust take a check that could not run as proof | fixed | The refusal must have its own words, and a second authority must stay trusted |
| 8: the test with a public site does not show that nothing was sent | fixed | It counts the requests that got a connection |
| 9: on Windows the purpose of a certificate is not read back | fixed | The real output was read on Windows with a certificate made for it, which was removed again |
| 10: the test of the workflow fails with Windows line ends and accepts steps that are switched off | fixed | |
| 11: the README names `orca` for Linux, and does not say that the status bar needs an open project | fixed | |
| 12: the README leaves out what the tests need | fixed | |
| 13: closing a dialog repeats what was announced in the last second | rejected | Nobody can know whether a screen reader had spoken words that vanish with the dialog. A repetition does less harm than silence |

Antigravity:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: the file that limits a certificate on Windows lacks its `[Version]` part, and the purpose is not read back | rejected, and fixed | The same file was given to `certutil` on Windows 11 without that part: it succeeded, and the certificate then showed exactly this one purpose. The purpose is read back, as Codex 9 |
| 2: the workflow prints the version of the `ssh` that comes with Git, not of the one that the plugin uses | fixed | A test on Windows names the client that is used and demands the one of the system |
| 3: Copied stays at a command when another one is copied within 2 seconds | fixed | |
| 4: a worker that ends in the moment in which Ollama turns out not to answer still starts it | fixed | |
| 5: on Windows the suggested command fails when Ollama listens on two addresses | fixed with Codex 1 | The command now asks for the program, which is one, and not for each address |
| 6: as Codex 11 and 12 | fixed | |

A separate automatic look at the change found that a proxy's password could still be shown when its address had no scheme. Nothing before an at sign is shown any more.

## Task 4.2, its code, and the fixes of task 4.1

Date: 2026-12-22. Reviewers: Codex `gpt-6.3-astra` high and Antigravity `gemini-4-neon-high`, read only, on the same frozen copy. Each review was processed on its own. The fixes in `worker/` and `panel/` have tests that fail without them. What is seen in the real Orca is not part of this.

Codex:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: the check copy can reach the person's Ollama | fixed | Port 11434 is out of its reach, also over the test's SSH server, which passes connections on to the stand-in only. Tried for all three ways |
| 2: the suggested stop commands can still pick another server | fixed in part | On macOS the name has to be exact, as on the others. The address is not looked at: an Ollama that listens on every address would then be missed, and that is the usual one |
| 3: the form for an SSH server reads the person's SSH configuration in the check copy | fixed | The copy has a home folder of its own for it |
| 4: the script for the pictures can write into another repository when Git's variables name one | fixed | They are removed first |
| 5: the first question of a start outlives the last panel | fixed | |
| 6: an SSH server can show Connecting while an operation runs there (R4-S9) | rejected | Load and Pull are offered only for a server that has answered, and that one stays Running. The state is left for a server that never answered, for example a pull resumed after a restart, and there it is true |
| 7: a test result stays when the list with the change arrives after it | rejected | The result is about what stands in the form, and Save is refused. An answer that comes after the change is replaced |
| 8: hiding what stands before an at sign takes too long for long output without a space | fixed | Each word is read once. 300,000 characters are part of the test |
| 9: the check copy reads the login shell | rejected | That this works from within Orca is part of the check. It is only read, as the plugin does it at every Start |
| 10: the script for the pictures can lose Git and the browser | fixed | It puts programs without an account before the real ones instead of leaving folders out |
| 11: the test of the workflow accepts a step that is switched off | fixed | |
| 12: loading is not announced when details are opened | fixed | |

Antigravity:

| Finding | Outcome | Reason or evidence |
|---|---|---|
| 1: as Codex 3, and other hosts are asked with the person's keys | fixed | |
| 2: as Codex 9 | rejected | As there |
| 3: on Windows the folder of the output cannot be deleted while Ollama runs | rejected | The test that says so passes on Windows 11 while the program still runs |
| 4: as Codex 2, the exact name | fixed | |
| 5: the words of a loading list stand in a part that is marked as busy | fixed | The mark is gone, and every loading list has its words |
| 6: as Codex 10 | fixed | |
| 7: an error at a field stays beside the message that the server was changed | fixed | |
| 8: the check copy leaves its SSH server when it is ended by another signal | fixed | |

## The look beside Git Control (R25-S4)

Date: 2026-12-22. The same two reviewers got the 20 pictures and this scenario as the only question.

| Round | Codex | Antigravity |
|---|---|---|
| 1 | did not run, because its input was left open | not met: bare loading blocks, a dialog of two surfaces, no blur behind it, hard borders of the two controls above the models, another blue |
| 2 | not met: the confirmation stood in the middle, not at the bottom | not met: the dark theme a little too dark, narrow loading rows, another spinner, a Cancel as heavy as Delete |
| 3 | met, no findings | met, no findings |

Two differences stay on purpose. The label on the primary button of the dark theme is dark, because white on that blue has a contrast of 2.45 to 1 and small text needs 4.5 to 1. The fields of a form keep a strong border, because an empty one has nothing else that shows it.

## The whole branch, before the push

Date: 2026-12-22. The same two reviewers, read only, on the same frozen copies. Round 1 was about the whole branch, the later ones about what had changed since. Each review was processed on its own. The fixes in `worker/` and `panel/` have tests that fail without them.

| Round | Codex | Antigravity |
|---|---|---|
| 1 | not ready, 13 findings | ready, 1 finding |
| 2 | not ready, 6 findings | not ready, 2 findings |
| 3 | not ready, 5 findings | ready, none |
| 4 | not ready, 1 finding | ready, none |
| 5 | not ready, 3 findings | not ready, 3 findings |
| 6 | not ready, 3 findings, all about tests | not ready, 1 finding, about a test |
| 7 | not ready, 2 findings, both about tests | ready, none |

Fixed:

| Finding | Round and reviewer |
|---|---|
| A deletion goes on when its server got another name, or when the last panel closed before it was sent, also when another panel opened meanwhile | 1, 2 and 3, Codex |
| Load names no server, and Pull and Load go on when the name in their form belongs to another server now | 1, 2 and 3, Codex; 2, Antigravity |
| A pull that waits for a deletion begins although the deletion can still go on: after the panel closed, after no answer in time, and after a lost SSH connection | 3 and 4, Codex; 5, both |
| Stop does not name a download that was just started | 2, Codex. Rejected in round 1 |
| A saved token is read when the system's key store cannot be used | 2, Codex. Rejected in round 1. A connection that already holds its token keeps it, because Orca does not tell of a change |
| The first question of a start is asked without an open panel where nothing is installed | 1, Codex |
| The name of a server can make a request too large for Orca | 2 and 3, Codex |
| The stand-in for `ollama` prints the values of the person's settings, and the check copy falls back to their SSH settings for other hosts | 1, Codex |
| A loading list has no words, and a test of the workflow accepts a step for another system | 1, Antigravity; 1, Codex |
| Tests that prove less than they say | 5 and 6, both; 7, Codex, one of two |

Decided by Codex, delegated by the user: until its first answer an SSH server shows "Connecting…", never Running and never Not connected (R4-S9, spec revision 4). The two reviewers had read the old words in opposite ways.

Rejected:

| Finding | Reason |
|---|---|
| 1, Codex: the suggested stop command matches every `ollama` on the port | As in the review of task 4.2 |
| 1, Codex: a form opened earlier removes a token that was replaced elsewhere | The person pressed Remove token. A form in which the token was not touched keeps the newer one |
| 1, Codex: SSH's own words with a path stand in the list of operations and in a notification | They stay on the person's computer and are needed for the repair. A token or password is never in them |
| 1, Codex: a late Cancel ends a download that was resumed | It is a matter of milliseconds, and the download can be resumed |
| 3, Codex: more than 1,600 operations at once make the request of Stop too large | That many do not run at once on one computer, and the refused request stops nothing |
| 5, Codex: after an Ollama of this plugin ended, the old reason stands until the next check is back | The check begins as soon as the end is known, and on a port where nothing listens it is answered at once |
| 7, Codex: "Started" between two equal failures hides a missing difference between them | Then the text did change, and it is read out. Without the difference the test fails, which was tried |

After round 7 two tests changed: one cleans up its requests also when it fails, as both reviewers proposed, and the one of the 7 seconds takes 200 ms for each second instead of 100. Both reviewers read these lines. Codex, delegated by the user, approved the push and one pull request, agreed with the last two rejections, and named follow-ups for tests only: the repeated announcement with a controlled order, and the 7 seconds with a server that answers after a second.

While the suite ran three times at once, tests failed because of fixed times and because a row moved under the pointer. They wait for events now. One of them showed a real fault: for a moment after an Ollama of this plugin had ended, the reason still said that it runs. That is fixed, too.

## What the first run in Orca and on GitHub's machines showed (task 4.2)

Date: 2026-12-22. The same two reviewers, read only, on frozen copies, each review processed on its own.

Found by running, not by reading:

| Fault | Seen | Fixed |
|---|---|---|
| The panel stayed at "Loading…". Orca takes only strict JSON from a worker, into its storage and from a page, and refuses a value with a field that is `undefined`. The list of servers had such fields. The stand-ins for Orca left them out silently, so 521 tests passed | In Orca 1.4.317 on Windows | The worker cleans answers and stored values at one place, and both stand-ins refuse what Orca refuses |
| A second scrollbar: the text for screen readers made the page 1 pixel higher than its frame | In Orca on Windows | Its place is fixed, and the test for the width looks at the height, too |
| The settings of the account were not read on Windows where the environment says `SYSTEMROOT`, as in Git Bash, which the workflow uses | GitHub, then repeated on a virtual machine | `worker/powershell.mjs` reads it where the case does not count |
| The same where Orca was started from PowerShell 7, whose `PSModulePath` the older PowerShell cannot use | While the fault above was looked for, on a virtual machine | `worker/powershell.mjs` leaves it out, for all three calls |
| A test expected paths of macOS on Windows | GitHub | The test |
| On Ubuntu a login shell does not tell `https_proxy` in one test | GitHub, once | Open. The test says more when it fails |

| Round | Codex | Antigravity |
|---|---|---|
| 1 | not ready, 6 findings | not ready, 4 findings |
| 2 | not ready, 5 findings | ready, none |
| 3 | not ready, 1 finding | ready, none |
| 4 | not ready, 1 finding | ready, none |

Fixed:

| Finding | Round and reviewer |
|---|---|
| Delete sends `undefined` where the server gives no digest, so Orca refuses it and the person does not learn why (R19-S5). The same with a digest that is too long to send back | 1, both; the second part Codex |
| Two more calls of Windows PowerShell take `PSModulePath` | 1, both |
| The hint for Ubuntu prints values of the environment | 1, both; 2, Codex |
| The stand-ins let pass what is no JSON, a time limit that Orca does not allow, and a secret where none can be protected | 1, both; 2, Codex |
| The limit for the digest, put into the client, also hid it from Update and from the check for the token | 2, Codex |
| The same limit was lower than what the page can hold, so a deletion was refused that could have been confirmed. With the higher one, the start of a longer digest could be the whole of another | 3 and 4, Codex |
| The settings for PowerShell are made on every system | 2, Codex. On Linux they still are, once and without effect |
| docs/verification.md says that runs are pending which have taken place | 1, Codex. It follows with the results |

Rejected:

| Finding | Reason |
|---|---|
| 1, Codex: the stand-in does not give the default of the setting | The worker takes everything but `false` as on, and the tests set both values |
| 1, Antigravity: an answer after the end of a request is not checked | Orca does not look at it either |
| 1, Antigravity: `tests/servers.test.mjs` has a storage that leaves out `undefined` | It tests the servers without the one place that cleans what is stored. The whole worker is tested with the strict one |
| 2, Codex: a failing comparison prints a proxy | The home folder in it is made for the test, and the output stays with the person who runs it |
