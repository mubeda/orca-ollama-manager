# Phase 2: The panel shows them, and version 0.3.0 says so

- Goal: a person chats in the panel at 280 to 700 pixels, by keyboard and mouse, and the documents say what that sends where.
- Round: 2
- Depends on: 1
- Owns: `panel/`, `tools/build.mjs`, `tests/ui-markdown.test.mjs`, `tests/ui-chat.test.mjs`, `tests/ui-models.test.mjs`, `tests/ui-operations.test.mjs`, `tests/ui-servers.test.mjs`, `tests/ui-ssh-local.test.mjs`, `tests/fake-ollama-command.mjs`, `tests/page.mjs`, `tests/panel.mjs`, `README.md`, `docs/verification.md`, `orca-plugin.json`, `package.json`, `package-lock.json`
- Must not touch: `docs/plans/2026-12-21-ollama-manager/`, `docs/plans/2026-12-23-orca-hosts/`, the person's own Orca plugins, SSH settings and servers
- Skills: mstack-web-ui (build rules, floor, layout, copy), ponytail (the smallest change that covers every scenario), humanizer (the README)
- Read first: `spec.md` of this folder; `plan.md`, section Page protocol; `panel/core.js` (`el`, `morph`, `openDialog`, `openMenu`, `commandLine`, `say`, `rest`, `ask`, `act`)
- Checkpoint: `npm test` and `orca plugin validate .` exit 0, and pictures of the chat view at three widths, dark and light, were looked at

## Tasks

### Task 2.1: An answer is shown with its forms and as nothing else

- Satisfies: R5, R6
- Scenarios: R5-S1, R5-S2, R5-S3, R5-S4, R5-S5, R5-S6, R5-S7, R6-S2, R6-S3
- Depends on: 1.3
- Files: create `panel/markdown.js`; modify `panel/core.js`, `panel/style.css`, `tools/build.mjs`, `tests/page.mjs`; test `tests/ui-markdown.test.mjs`
- Interfaces: consumes `el`, `button`, `icon`, `say` of `panel/core.js` and `openPage` of `panel/local.js`; produces `markdown(text): Element[]`, which makes only `h3` to `h6`, `p`, `br`, `ul`, `ol`, `li`, `blockquote`, `hr`, `em`, `strong`, `code`, `pre`, links as `a` and the head of a code block; and `copyButton(key, { text } or { from }): Element`, where `from` finds the element whose text is selected and copied, as `commandLine` uses it, and `text` is copied without an element of its own; and in `tests/page.mjs` the option `reach: [names]` of `openPage`, which adds a line to the script of the page that is served, so that a test can call these functions, and changes no file
- Skills: mstack-web-ui
- Read first: `commandLine` in `panel/core.js`; `openPage` in `panel/local.js`
- Tier: most capable
- TDD: red-green
- Done when: `node tools/build.mjs && node --test --test-timeout=120000 --test-force-exit tests/ui-markdown.test.mjs` exits 0

Steps

1. [ ] Write failing tests in `tests/ui-markdown.test.mjs`, which call `markdown` in the real page through `reach` and compare the elements as a small text form:
   - a table with every form of R5, two levels of lists, a list that begins at 3, a quote with a list in it, a fence of tildes, a fence in a list item, emphasis inside of strong text, code that holds asterisks, `snake_case_name` and `2 * 3 * 4` without emphasis, and a character after a backslash as itself (R5-S1);
   - the texts of R5-S2 and R5-S6 as a whole and cut at every character: no element outside of the list above, no element with an attribute that the renderer does not set, no script ran, and the stand-in saw no request (R5-S2, R5-S6). The page's own policy forbids requests, so the elements are compared, too;
   - images with and without a text (R5-S3); a fence without an end, and one whose end arrives (R5-S4);
   - a click and Return on a link call `openExternal` once with the full address, which is the link's title before that and is read out with it; `opened: false` gives the line of `openPage`; no `href` has another scheme than `http` and `https` (R5-S5);
   - texts of 256 KB each of `*`, `_`, `[`, `![`, `` ` ``, `>`, `- `, `**a`, `[a](`, and of nested quotes and lists: each is drawn within 1 second (Verification);
   - at 280 pixels, a code line and a word of 200 characters: only the code block scrolls sideways, and it can have the focus (R5-S7);
   - **Copy** of the second code block copies its code; with `document.execCommand` answering false the page says that the text is selected, which it then is, and no button says Copied (R6-S2, R6-S3).
2. [ ] Run the Done when command. Expected: FAIL, because `markdown` does not exist.
3. [ ] Implement `panel/markdown.js` in two steps, both without backtracking: lines into blocks, with at most 8 levels of quotes and lists and what lies deeper as text; and the text of a block into its inner forms, in one pass with a stack of open marks, each of which is closed at most once. A link is taken when `new URL(address)` has the scheme `http:` or `https:` and the text begins with that scheme and `//`; otherwise its characters are shown as they came. A link is an `a` with `href`, whose click is prevented and calls `openPage`.
4. [ ] In `panel/core.js`, let `el` append its children one by one: an answer of 256 KB can have more than 100,000 in one element, which `*a* ` in the test of step 1 has, and a call does not take that many arguments. Take `copyButton` out of `commandLine` there, with the two forms of the interface. With `from` it selects as today, and what cannot be copied stays selected. With `text` it uses a text area that is there for that moment only, gives the focus back, and shows when it fails that the answer could not be copied, not that it is selected. The words of a failed copy are visible outside of a dialog, too. What was copied a moment ago is told by a mark on the button and changed in place, because the text of an ended answer is not drawn again.
5. [ ] Run the Done when command, then `node --test --test-timeout=120000 --test-force-exit tests/ui-ssh-local.test.mjs tests/ui-servers.test.mjs`, which use `commandLine`. Expected: PASS.
6. [ ] Prove the tests can fail: accept every scheme (FAIL in R5-S6), look for the end of each mark from the start again (FAIL in the time of 256 KB). Build before each run and restore after each, and run once more. Expected: PASS.

### Task 2.2: The chat view

- Satisfies: R1, R2, R3, R4, R5, R6, R7, R8, R9, R10, R11, R12, R14, R16, R17, R18, R19
- Scenarios: R1-S5, R2-S3, R2-S4, R2-S5, R3-S1, R3-S2, R3-S3, R3-S4, R3-S7, R3-S8, R3-S9, R4-S1, R4-S2, R4-S3, R4-S5, R5-S8, R6-S1, R6-S3, R7-S5, R7-S6, R8-S2, R8-S3, R8-S4, R8-S5, R8-S6, R8-S7, R9-S1, R9-S6, R10-S2, R10-S3, R10-S4, R10-S5, R10-S6, R11-S1, R11-S2, R11-S3, R11-S4, R11-S5, R11-S6, R11-S7, R12-S1, R12-S2, R12-S3, R12-S4, R12-S5, R14-S1, R14-S6, R14-S7, R16-S4, R17-S1, R17-S4, R18-S1, R18-S2, R19-S1, R19-S3
- Depends on: 2.1
- Files: create `panel/chat.js`; modify `panel/core.js`, `panel/start.js`, `panel/style.css`, `tools/build.mjs`; test `tests/ui-chat.test.mjs`
- Interfaces: consumes the requests `chat.*`, `markdown` and `copyButton` (2.1), `serverProblem` of `panel/servers.js`, `selectedServer`, `at`; produces `chatView(server): Element`, `chatting(): boolean`, `openChat(model?)`, `closeChat()`, `followChat()`
- Skills: mstack-web-ui
- Read first: `render` in `panel/start.js`; `readState`, `update` and `rest` in `panel/core.js`; `serverProblem` in `panel/servers.js`
- Tier: most capable
- TDD: red-green
- Done when: `node tools/build.mjs && node --test --test-timeout=120000 --test-force-exit tests/ui-chat.test.mjs` exits 0

Steps

1. [ ] Write failing tests in `tests/ui-chat.test.mjs`, which open the view with `openChat` through `reach`, with the helpers of `tests/panel.mjs` and a stand-in server whose answers the test releases part by part:
   - sending with Return and with **Send**; Shift and Return; Return with `isComposing`; a blank text; Return while an answer is written, whose text stays; 40,000 and 30,000 quotation marks (R3-S1 to R3-S4, R3-S8);
   - the reply to `chat.send` is lost, once after the worker took it and once before: the message is there once and the field empty, or not there and the text in the field; what was typed since stays; the same text from another window does not empty the field; a message that was accepted and then discarded by another window has left the field. The worker is started again after the reply was lost: the text stays and is not sent. With a new token or address of the server in between it goes, before and after a restart (R3-S7, R9-S4);
   - each refusal on the page, with the typed text and the last answer compared before and after, and with what the page shows next: another model was selected in a second window, after the person had used the menu here, which then shows that model; the model became Remote, seen and unseen by the worker, with the line of R10-S3 after it and the message sent by a second Return; the model can no longer chat; the server was changed; the conversation went on or was discarded; the same for **Regenerate** (R3-S9, R9-S6, R10-S5, R10-S6, R11-S4, R12-S4, R12-S5, R14-S7);
   - **Stop** and Escape while the list is held back: the text is in the field and the conversation as it was (R8-S7);
   - an error of the server at once and after some text, whose message stands under the text with **Regenerate**; **Regenerate** after a failure and with another model (R14-S1, R12-S1, R12-S2);
   - 120 tokens, 30.0 tokens/s and 6.2 s under a complete answer, and no such line without numbers (R18-S1, R18-S2);
   - a conversation of nearly 2 MB, one answer of 256 KB of control characters and 5,000 turns of one character are shown whole, by the text of the elements, after the page was made anew (R16-S4);
   - two answers of two models show each its own model, also after the menu was changed again (R2-S3);
   - parts every 100 ms for 3 seconds, with the times of production: every read of the page is at most 1 second behind, and the text in the end is the whole text once. The same with Orca refusing messages for a while. The same with requests that end without news three times before the first part (R4-S1, D5);
   - two real pages with one limit of 120 messages in 10 seconds, the times of production, a pull beside them and an answer that writes a part every 50 ms for 60 seconds: Orca refuses nothing later than 10 seconds after the second page opened, each page has one `chat.read` at a time, and the text that it shows is at most 2 seconds behind (R4-S4 with the real page);
   - the token of the server is changed twice in another window, and the list of servers with the first change reaches the page after `chat.read` told of the second one and something new was typed: that text stays, and Return sends it (R9-S4); the reply to a message comes before the conversation that has it: **Stop** is offered all the time;
   - the panel is closed while an answer is written and opened again after the rest arrived, which is whole and complete; closed while Orca refuses the **Stop** of it, after which the answer goes on, the status bar counts it, and the opened panel shows it with **Stop**, which works (R7-S1, R8-S5); the list of models gives an error for a message: the reason is shown, the text is in the field, and it can be sent again (R3-S11); **Regenerate** after an answer that was stopped, without text and with text (R12-S2);
   - the lines before the first text and while the model thinks; an answer with thinking text only (R4-S2, R17-S1, R17-S4);
   - scrolled up, the first line in view stays where it is while text arrives; at the end the view follows (R4-S3);
   - the status line holds the beginning and the end once each and never a word of the answer (R4-S5);
   - Markdown of the person's message is shown as typed (R5-S8); **Copy** of an answer copies its Markdown, and when the browser refuses, the page says that it could not be copied (R6-S1, R6-S3);
   - Escape before the first text, with the model menu open, with the question of New chat open, and at rest; **Stop** while Orca refuses messages: the button says that it is stopping at once, and the request ends after Orca takes messages again without another action; **Stop** in a window that shows an older answer (R8-S2 to R8-S6);
   - **New chat** cannot be activated without a conversation, keeps the focus then, and its question closed changes nothing; confirmed, it ends the answer and empties the conversation in both windows, and the model stays; confirmed after a second window sent a message, it discards nothing and says why; confirmed while a message waits; confirmed while Orca refuses messages, which is said at once and done without another action; confirmed with the reply lost after the worker had it, which sends no second one, and the page shows the empty conversation (R11-S1 to R11-S3, R11-S5 to R11-S7); **Regenerate** is on the last answer only, looked at after the first answer, after the second one, and after that was made again, without a new page (R12-S3);
   - another server is selected in a second window: the first shows its name, models, conversation and field, by the live value of the field and by what Return then sends, and the text is back with the first server; the field keeps the focus, and what is typed before the first `chat.read` is answered stays (R9-S1);
   - the lines about encryption for the addresses of R10-S2 and R10-S4, and about Remote as soon as such a model is selected (R10-S2, R10-S3, R10-S4);
   - the selected model leaves the list, and no chat model is left; the server is no longer Running: the conversation is readable, and Return sends nothing (R2-S4, R2-S5, R14-S6);
   - the page is made anew while the plugin runs, and shows the view that this window had (R1-S5); the worker is started again with the page open, which says that the chat ended (R7-S5); worker and page are started again, and nothing is said (R7-S6);
   - at 280 by 400 pixels: head, field, **Send** and a part of the conversation are in view, and only the conversation scrolls; 30 lines let the field grow to a third of the height at most (R19-S1, R19-S3);
   - while the view is shown, the page asks for no list `running`, and after the way back it does again (plan, P5);
   - contrast, names and targets with the helpers `readable` and `named`, dark and light.
2. [ ] Run the Done when command. Expected: FAIL.
3. [ ] Implement the reading in `panel/chat.js`: `followChat()` is one loop, which runs while the chat view is shown. It asks `chat.read` for the selected server with what the page has, puts the turns from `from` in place and the part of the text at `offset`, and asks again; an answer for another server or an earlier request is dropped. After an error it waits with `rest`. There is never a second loop: one that was replaced ends at its next answer. Only the first `chat.read` after a lost reply names `version: null`, so that a message that still waits does not make the page ask without a pause. When the server has another `to`, the conversation and the draft of the former one go, and also what is still unknown about a message. When `worker` is another one, the page drops what it has of the conversation and keeps the draft, and says that the chat ended if there was a conversation. It compares the `worker` of `chat.read`, not that of `state`, because either can come first.
4. [ ] Implement the wishes: the page keeps one draft for each server, and it goes as soon as `chat.read` or the list of servers gives that server a higher `to`. A lower one is behind and is left out. The answers of `chat.read` come in order, as there is one loop. Every request `chat.*` that names `to` names that of the conversation, so what is sent before the page heard of a change is refused. `chat.send` carries what the plan's protocol lists, taken from what is on the page at that moment. While its answer is out, the field keeps its text and **Stop** is offered. With `ok`, or when `taken` says so after a lost reply, the text that was sent leaves the field, and what was typed behind it stays. The message counts as being sent until the page has the `version` that the reply names or a later one, or another `chat`, so that **Send** is not offered in between. The `chat` is the one of the moment of sending, so that a reply after a restart of the plugin leaves nothing waiting. A refusal is shown above the field and said once. **Stop** marks the answer at once and is sent again by `rest` until Orca took it, and so is a confirmed **New chat**, which names what the page showed at the confirmation, but only when Orca refused it for the number of messages: `act` turns every failure into one, so these two ask by `ask`.
5. [ ] Implement the view: a head with the way back, the server's name, a `select` with the chat models and **New chat**; a region `Conversation` that scrolls and can have the focus; the lines of R10; and the form with a `textarea` (`field-sizing: content`, at most a third of the height) and one button that is **Send** or **Stop** in the same place, so that the focus stays. The first chat model is selected once for each conversation, and only while the chat view is shown. While the list of servers has not caught up with a server that was selected or changed elsewhere, the view on the page stays as it is. `morph` leaves the live value of a field alone, so `panel/chat.js` sets that of the `textarea` when another draft belongs in it and that of the `select` after each drawing. Both keep their `data-key`, so the field also keeps the focus. Under a complete answer stands the line of R18, as far as there are numbers. The text of an ended answer gets a `data-made` with the id of the answer and the length of the text that the page has, so that only one that is being written, or that arrives in parts after its end, is drawn again. The controls and lines around it are not under it, because they change. `render` in `panel/start.js` puts the view in place of the lists while `chatting()`, and the page then has the height of the window. Text of a conversation is drawn without kerning, because the system font of a Mac takes 8 seconds for one word of 250,000 letters otherwise.
6. [ ] While the chat view is shown, `update` does not read `running`, and reads it when the lists are shown again (plan, P5).
7. [ ] Build with `node tools/build.mjs`, and run the Done when command. Expected: PASS.
8. [ ] Prove the tests can fail: send the draft again after a lost reply (FAIL in R3-S7), drop `isComposing` (FAIL in R3-S2), follow the text always (FAIL in R4-S3), read `running` in the view, too (FAIL in P5). Restore after each, and run once more. Expected: PASS.

### Task 2.3: Ways in, and what the lists say about an answer

- Satisfies: R1, R2, R7, R9, R15, R19
- Scenarios: R1-S1, R1-S2, R1-S3, R1-S4, R1-S6, R1-S7, R2-S1, R2-S2, R2-S6, R7-S4, R9-S4, R9-S5, R9-S7, R15-S1, R15-S4, R19-S2
- Depends on: 2.2
- Files: modify `panel/servers.js`, `panel/models.js`, `panel/operations.js`, `panel/local.js`, `panel/core.js`, `panel/style.css`, `tests/fake-ollama-command.mjs`; test `tests/ui-chat.test.mjs`, `tests/ui-models.test.mjs`, `tests/ui-operations.test.mjs`, `tests/ui-servers.test.mjs`, `tests/ui-ssh-local.test.mjs`
- Interfaces: consumes `openChat` (2.2), `chatted` and `answering` of a server, `chat` of a model (1.1, 1.3); produces nothing that another task uses
- Skills: mstack-web-ui
- Read first: `modelActions` and `modelSection` in `panel/models.js`; `serverProblem`, `confirmRemove` and `openServerForm` in `panel/servers.js`; `askDelete` in `panel/operations.js`; `confirmStop` in `panel/local.js`
- Tier: most capable
- TDD: red-green
- Done when: `node tools/build.mjs && node --test --test-timeout=120000 --test-force-exit tests/ui-chat.test.mjs tests/ui-models.test.mjs tests/ui-operations.test.mjs tests/ui-servers.test.mjs tests/ui-ssh-local.test.mjs` exits 0

Steps

1. [ ] Write failing tests, and add **Chat** to the lists of menu entries in `tests/ui-models.test.mjs` and `tests/ui-operations.test.mjs`, where **Delete** stays the last one:
   - the whole way of R19-S2 by keyboard, with the element that has the focus compared after each step, and the way back with the focus on **Chat** (R1-S4, R2-S1, R19-S2);
   - **Chat** beside the list opens the view with a selected model and the focus in the field (R1-S1); from the menu of the second model it is selected and the conversation stays (R1-S2); a model with capabilities without completion has no **Chat** in its menu and is not in the view's menu, one without capabilities has both (R1-S3); 2,001 models of which only the last can chat (R2-S6); after a message to a second model, the way back and **Chat** again, that model is still selected and the next message goes to it (R2-S2);
   - **Chat** beside the state of a server that is away, with an answer that goes on and can be stopped, also after the page was made anew; and with a conversation and no chat model left; the same while the lists are read for the first time after the page was made anew, and when `/api/tags` gives the error 500 on a server that is Running (R1-S6, R1-S7);
   - the row of a server that is answering says so, with this and with another server selected (R7-S4);
   - the form of a server with a conversation says before a change that it ends the chat, and so does the question before a removal; after the change the field is empty in both windows (R9-S4); after a renaming the view has the new name (R9-S5). The same with the form and the question already open when the conversation begins in another window: both say it then, and a confirmation before that changes nothing and says why (R9-S7);
   - **Delete** of a model that is answering says that it has to wait before it asks; **Stop Ollama** names the answer, also one that began while the question was open (R15-S1, R15-S4);
   - the head of 1,500 models of 133 TB in all is one line at 280 pixels, and nothing scrolls to the side.
2. [ ] Run the Done when command. Expected: FAIL.
3. [ ] Implement: `modelActions.add` for **Chat**, before the script that adds **Delete**; the button in the head of the models, after **Pull**, which has to stay the first button there because the focus goes back to it when its form closes, and below 320 pixels without the icons of both, in `serverProblem`, where no chat model is left, and, when the server has `chatted` or `answering`, beside the empty state of lists that cannot be read and the one that is shown while they are read; the mark in the row of a server with the word Answering and no other change of its height; the lines of the form and of the question, which `holds` of their dialogs keeps as the state is, as in `confirmStop`, and whose request says with `chat` whether the line was there; the answer in `askDelete` and `confirmStop`, whose `named` gets its id.
4. [ ] Build, run the Done when command, then `npm test`. Expected: PASS, exit 0.
5. [ ] Prove the tests can fail: offer **Chat** for every model (FAIL in R1-S3), leave the answer's id out of `named` (FAIL in R15-S4), keep the draft when `to` is another one (FAIL in R9-S4). Restore after each, and run once more. Expected: PASS.

### Task 2.4: Version 0.3.0

- Satisfies: R10, R13
- Scenarios: none (support)
- Depends on: 2.3
- Files: modify `orca-plugin.json`, `package.json`, `package-lock.json`, `README.md`, `docs/verification.md`
- Interfaces: none
- Skills: humanizer
- Read first: `README.md`; `docs/verification.md`
- Tier: standard
- TDD: exempt (documents and a version number, checked by the test of the manifest and by both reviews)
- Done when: `npm test` and `orca plugin validate .` exit 0

Steps

1. [ ] Set version 0.3.0 in the three files.
2. [ ] In `README.md`: what the chat does, where a conversation is kept and when it ends, what a Remote model and an `http` server mean for it, that a message loads the model, that an answer goes on without the panel, and the limits. The sentence about requests without an open panel names an answer that is being written, too. The table of what was checked says that the chat was checked with stand-ins only, and that the checks inside Orca and with a real Ollama are pending.
3. [ ] In `docs/verification.md`: what was checked with stand-ins, and as pending the check inside Orca, the one with a real Ollama and the one with a screen reader.
4. [ ] Run the Done when commands. Expected: exit 0.
5. [ ] Look at pictures of the chat view at 280, 400 and 700 pixels, dark and light, with a complete, a stopped and a failed answer, and fix what is wrong.
