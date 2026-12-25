# Chat with a model

Status: Approved 2026-12-24
Spec: spec.md (Status line: Approved 2026-12-24, revision 2, sha256 5c7adde4d3f4)
Repository: this repository
Base: main
Scenario coverage: v1

## Goal

1. A person chats with an installed model of the server that is selected in the panel, over every kind of connection that the plugin has.
2. An answer goes on while the panel is closed, and nothing of a conversation reaches another server, the disk or the log.

## Global constraints

- Everything of the first plan (`docs/plans/2026-12-21-ollama-manager/plan.md`, Global constraints and Page protocol) and of `docs/plans/2026-12-23-orca-hosts/plan.md` holds. This plan adds one worker module for conversations, one for texts of a stream, two page scripts, and the requests below.
- No new capability in the manifest, no new dependency.
- What a model wrote reaches the page as text only: elements are made by name from the renderer's own list, and text goes into text nodes (spec R5, first spec R24).
- Text of a conversation is in no error that is logged. Every error of a `chat.*` request that has no `kind` is caught in `worker/chat.mjs`, before the general handler of `worker/main.mjs` sees it: it is logged as one fixed sentence with the kind of the error and the request, and the page gets a fixed text. A line that is no JSON becomes an error with a fixed text (Node writes a part of the input into the message of `JSON.parse`).
- Text that arrives never raises the revision of `state`. Only the beginning and the end of an answer do.
- Every visible text of the page is in the one object in `panel/core.js`, in English. Messages of the worker stand where they are made, as today.
- No test sends anything to an Ollama, an Orca or an SSH host of the person who runs it.
- No name of a real host, user or path in any file of the repository.

## Page protocol, added

A conversation has `to` (a number that grows with every change of the server's address, SSH host, port or token; it is stored with the list of servers, so it is the same after a restart of the plugin, never comes back, and tells a page which of two is the newer one; `dest` stays, because a pull can still be resumed there) and `chat` (an id that is new after that and after **New chat**). It is a list of turns `{ id, text, answer }`, and each answer is `{ id, model, state, text, thinking, reason, stats }` with `state` `writing`, `complete`, `stopped` or `failed`, and `stats` `null` or `{ tokens, perSecond, seconds }`. The page makes one id for each message and each **Regenerate**: the turn, its answer and what waits to be accepted have that same id, and **Regenerate** gives the answer a new one and leaves the turn's. `mark` is the id of the message or answer that is waiting to be accepted, or else of the last answer, or `null`.

- The items of the list `servers` get `to`, `chatted` (its conversation is not empty) and `answering`: `null` or `{ id, model, is }` for an answer that waits to be accepted or is being written. The items of `models` get `chat`: whether the capabilities include completion, absent where the server lists none.
- The answer of `state` gets `chat`: whether the window that asks showed the chat view last.
- `chat.view { shown }` keeps that for the window.
- `chat.read { worker, serverId, dest, chat, version, turns, answer, length, sent }` gives what is new for a page that has `turns` whole turns and `length` characters of the answer `answer` in the last of them. It answers at once when the page names another `worker` or `chat`, or another `version` than the conversation has, otherwise when it gets one or after 25 seconds, and never sooner than 0.4 seconds times the number of open pages after its last answer to that window. The answer is `{ worker, to, chat, version, model, waiting, taken, from, turns, more }`: `waiting` is `null` or `{ id, model, after }`, where `after` is the answer that the message follows, or `null` of what waits to be accepted; `taken` says whether the message `sent`, whose reply the page did not get, was accepted. For that the worker keeps for each window and server the id that it had accepted last, also after **New chat** and a changed destination; one is enough, because a page sends nothing more until it knows; `turns` begins at the index `from`, the answer of a turn has `offset` with the part of its text from there, and `more` says that the page has to ask again at once. It then asks with `version: null`, which is answered without waiting and without the pause. After a lost reply the page does that once, and then asks with `sent` and the version that it has until it knows, so that a message that still waits causes no more requests than any other time. A window has one such request; a later one ends the earlier.
- `chat.model { serverId, dest, to, model, first }` selects a model. With `first` it does so only while none is selected. It answers `{ ok: true, worker, version, model }`. Within one `worker` the page takes the higher version, and between two of them the answer to the request that it sent later.
- `chat.send { serverId, dest, to, chat, mark, id, model, remote, text }` and `chat.regenerate` with the same fields but `text` answer `{ ok: true, version }` once the message is accepted, with the first version of the conversation that has it. Refusals have the kinds `moved` (another `to`, or the server was changed or removed), `went-on` (another `chat` or `mark`, or an answer is being written), `model` (another model is selected), `away` (the server is not Running), `missing`, `no-chat`, `remote`, `elsewhere` (the SSH name leads to another machine), `busy` (a deletion or an unloading, or the server is being changed), `too-long`, `cancelled` (Stop, New chat or a closed panel), `failed` (an unexpected error), and those of `worker/ollama.mjs` when the list could not be read.
- `chat.stop { serverId, dest, ids }` ends what has one of these ids, which are all that the page knows of as on its way, and answers `{ ok: true }` also when it has ended. The page sends it again while Orca refuses it.
- `chat.new { serverId, dest, to, chat, mark, waiting }` discards the conversation, with the refusals `moved` and `went-on`. Here `mark` is the last answer that the page showed at the confirmation, and `waiting` the ids of all that waited then, as far as the page knows: the wish is taken when what the worker has last is one of these. The page sends it again only when Orca refused it for the number of messages, and not when its reply was lost.
- `server.save` and `server.remove` get `chat`: whether the page said that the change ends a chat. Without it a change that would discard a conversation is refused.

## Review focus

1. A way in which text of a conversation leaves the plugin to another place than the one that was shown: another server, another destination or token, another model or a Remote one, a redirect, another machine behind an SSH name, a second connection. Pinned by task 1.2, steps 1 and 2.
2. A way in which a text or an answer is lost without the person's wish: a refusal, a lost reply, a window that is behind, a draft of another server. Pinned by task 1.2, step 1, and task 2.2, step 1.
3. Text of an answer that becomes an element, a request or a link that is not `http` or `https`. Pinned by task 2.1, step 1.
4. The token, thinking text or a part of either in anything that is shown, copied, logged or sent again. Pinned by task 1.1, step 1, and task 1.2, step 3.
5. The number of messages with two windows, a pull and an answer. Pinned by task 1.3, step 1, and task 2.2, step 1, with two real pages.

## Out of scope

- Saved conversations, more than one conversation for a server, images, tools, settings of the model, showing thinking text: spec, Non-goals.
- A check with a real Ollama, which would load a model of the person: spec, Verification.

## Sources

- Repository docs: `docs/specs/2026-12-24-chat.md` (the approved spec, copied to `spec.md`), the two earlier specs and plans.
- Ollama `server/routes.go`, `server/sched.go` and `api/types.go` at v0.5.0 and v0.40.23 (read 2026-12-24): `POST /api/chat` with `{ model, messages, stream }`; lines `{ message: { role, content, thinking? }, done, ... }`; the last with `done: true`, `eval_count`, `eval_duration` and `total_duration` in nanoseconds; an error after the first line as `{ error }`.
- Measured 2026-12-24 with the plugin's own times and a limit of 120 messages in 10 seconds: two windows beside a pull need 86, and 111 when each also reads a conversation that changes all the time. Three windows with such a conversation come to the limit in the first 10 seconds. Task 2.2 takes the reading of the pull's progress away from a window that shows the chat.

## Stack and commands

- As in the first plan. Build: `node tools/build.mjs`, check: `node tools/build.mjs --check`. Tests: `npm test`, one file: `node --test --test-timeout=120000 --test-force-exit tests/<name>.test.mjs`. Manifest: `orca plugin validate .`.

## Phases

| Phase | File | Goal | Round | Depends on | Tier |
|---|---|---|---|---|---|
| 1 | phases/PHASE-01-conversations.md | The worker holds conversations and writes answers | 1 | none | most capable |
| 2 | phases/PHASE-02-chat-view.md | The panel shows them, and version 0.3.0 says so | 2 | 1 | most capable |

## File map

| Path | Task | Change |
|---|---|---|
| `worker/chat-text.mjs` | 1.1 | create: hides thinking text and the token in a stream |
| `worker/ollama.mjs` | 1.1, 1.2 | modify: `chat` of an own connection, lines with a reader of their own, `chat` in the list of models |
| `tests/fake-ollama.mjs` | 1.1 | modify: `/api/chat` with a script |
| `tests/fake-ollama-command.mjs` | 2.3 | modify: an Ollama that was started here has a chat model |
| `tests/chat-text.test.mjs` | 1.1 | create |
| `tests/ollama.test.mjs` | 1.1 | modify |
| `worker/chat.mjs` | 1.2 | create: the conversations |
| `worker/ssh-command.mjs`, `worker/ssh.mjs` | 1.2 | modify: what the SSH settings made of a name |
| `worker/servers.mjs` | 1.2, 1.3 | modify: `to` of a server, and a change that would end a chat |
| `tests/ssh-command.test.mjs`, `tests/ssh.test.mjs` | 1.2 | modify: settings that change between two connections |
| `tests/servers.test.mjs` | 1.2, 1.3 | modify: `to`, a new `dest` without the token, and changes that would end a chat |
| `worker/main.mjs` | 1.2, 1.3 | modify: the requests, and the other parts hear of answers |
| `tests/chat.test.mjs` | 1.2, 1.3 | create |
| `tests/worker.test.mjs` | 1.2 | modify: the end of the worker |
| `worker/operations.mjs` | 1.3 | modify: a deletion and an unloading wait for an answer, and the other way round |
| `worker/state.mjs` | 1.2, 1.3 | modify: whether a server is Running; `chatted`, `answering` and `chat` |
| `worker/status.mjs` | 1.3 | modify: the number counts answers |
| `tests/several-windows.test.mjs` | 1.3 | modify: the number of messages with answers |
| `panel/markdown.js` | 2.1 | create: the forms of an answer |
| `tests/ui-markdown.test.mjs` | 2.1 | create |
| `panel/chat.js` | 2.2, 2.3 | create: the chat view |
| `panel/core.js` | 2.1, 2.2, 2.3 | modify: texts, icons, copying, and which lists are read |
| `panel/start.js` | 2.2 | modify: the view in place of the lists |
| `panel/style.css` | 2.1, 2.2, 2.3 | modify |
| `tools/build.mjs` | 2.1, 2.2 | modify: the two scripts |
| `panel/servers.js`, `panel/models.js`, `panel/operations.js`, `panel/local.js` | 2.3 | modify: the ways in, and what they say about an answer |
| `panel/ollama.html` | 2.1, 2.2, 2.3 | built |
| `tests/ui-chat.test.mjs` | 2.2, 2.3 | create |
| `tests/page.mjs` | 2.1 | modify: a test can reach a function of the page |
| `tests/ui-models.test.mjs`, `tests/ui-operations.test.mjs`, `tests/ui-servers.test.mjs`, `tests/ui-ssh-local.test.mjs` | 2.3 | modify: menus have **Chat**, and Stop Ollama names an answer |
| `orca-plugin.json`, `package.json`, `package-lock.json` | 2.4 | modify: version 0.3.0 |
| `README.md`, `docs/verification.md` | 2.4 | modify |

## Traceability

| Requirement | Tasks |
|---|---|
| R1 | 1.3, 2.2, 2.3 |
| R2 | 1.2, 2.2, 2.3 |
| R3 | 1.2, 2.2 |
| R4 | 1.3, 2.2 |
| R5 | 2.1, 2.2 |
| R6 | 2.1, 2.2 |
| R7 | 1.2, 1.3, 2.2, 2.3 |
| R8 | 1.2, 2.2 |
| R9 | 1.2, 1.3, 2.2, 2.3 |
| R10 | 1.2, 2.2 |
| R11 | 1.2, 2.2 |
| R12 | 1.2, 2.2 |
| R13 | 1.1, 1.2 |
| R14 | 1.1, 1.2, 2.2 |
| R15 | 1.3, 2.3 |
| R16 | 1.2, 2.2 |
| R17 | 1.1, 2.2 |
| R18 | 1.1, 2.2 |
| R19 | 2.2, 2.3 |

## Scenario exclusions

| ID | Date | Reason | Approval |
|---|---|---|---|

## End-to-end verification

1. `npm test` exits 0 on macOS, Linux and Windows, from the repository's workflow.
2. `orca plugin validate .` exits 0.
3. In a browser with stand-ins, at 280, 400 and 700 pixels, dark and light: a chat from the list to a complete, a stopped and a failed answer, looked at in pictures.
4. Inside Orca and with a real Ollama: pending, until the owner agrees, and written so in `docs/verification.md`.
5. After all tests, no process and no port of theirs is left.

## Risks

- A model list that is read for each message takes time on a slow server -> the page says that it is sending, and Stop ends it.
- A long answer is drawn again with every part -> only the last turn is drawn again, finished ones are kept, and the renderer looks at each character a bounded number of times (task 2.1, step 1, 256 KB within 1 second).
- An SSH server that ends its connection after each answer cannot be chatted with -> Ollama does not do that, and the answer says that the connection was closed (spec, R13-S1).

## Decisions

- P1. A conversation is a list of turns with one answer each, not of single messages. Alternatives: messages with a role, in which a message without an answer and two answers in a row are possible and have to be ruled out. Decided by: agent's call.
- P2. The page makes the id of what it sends, so that it can find it in the conversation after a lost reply. Decided by: agent's call.
- P3. One request reads the conversation, and the page says how much it has. Alternatives: a list of `state` (spec, D5). Decided by: agent's call.
- P4. Whether a window shows the chat view is kept in the worker by the window's id, because Orca removes the page. Decided by: agent's call.
- P5. A window that shows the chat view does not read the list `running`, which nothing there shows. Decided by: agent's call, after the measurement above.
- P6. Claude writes the code, and Codex (`gpt-6.3-astra`, high) and Antigravity (`gemini-4-neon-high`) review it. Decided by: user.
- P7. One branch `feat/chat` and one pull request. Merging and a release need the user's word. Decided by: agent's call.

## Appendix: questions record

- 2026-12-24 Evidence: `remove` in `worker/operations.mjs` reads the list and acts on it in one go / Decision: a message is accepted the same way, over its own connection (spec, D11).
- 2026-12-24 Evidence: the reviver in `parse` of `worker/ollama.mjs` replaces the token within one text / Decision: lines of an answer are read without it, the thinking marks are found first, then the token, both over the parts (task 1.1).
- 2026-12-24 Evidence: the measured number of messages / Decision: P5.
