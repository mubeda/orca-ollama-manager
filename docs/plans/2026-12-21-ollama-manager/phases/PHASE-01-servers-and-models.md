# Phase 1: See servers and their models

- Goal: a person opens the panel, sees This computer and every address server they added with its state, and reads the selected server's models, with tests for all of it.
- Round: 1
- Depends on: none
- Owns: `package.json`, `package-lock.json`, `.gitignore`, `orca-plugin.json`, `worker/ollama.mjs`, `worker/trust.mjs`, `worker/servers.mjs`, `worker/state.mjs`, `worker/main.mjs`, `panel/index.html`, `panel/style.css`, `panel/core.js`, `panel/servers.js`, `panel/models.js`, `panel/start.js`, `panel/ollama.html`, `tools/build.mjs`, `tests/` files named in its tasks
- Must not touch: `docs/specs/`, `../orca-git-extension` (example only, nothing is copied from it)
- Skills: ponytail (keeps the plugin free of dependencies and unneeded layers)
- Read first: `docs/plans/2026-12-21-ollama-manager/plan.md` (global constraints, protocol and decisions); Orca's plugin authoring guide at v1.4.317, "Panels, workers and data" and "When a panel is hidden" (limits and the abort signal)
- Checkpoint: `npm test` exits 0, and `node tests/page.mjs --show` opens the built panel in a browser window with a stand-in server listed as Running and its models shown

## Tasks

### Task 1.1: Ollama client

- Satisfies: R5, R8, R13, R24
- Scenarios: R5-S1, R5-S7, R8-S1, R24-S3
- Depends on: none
- Files: create `package.json`, `package-lock.json`, `.gitignore`, `worker/ollama.mjs`, `tests/fake-ollama.mjs`; test `tests/ollama.test.mjs`
- Interfaces: produces, from `worker/ollama.mjs`:
  - `LIMITS = { answerBytes: 16777216, lineBytes: 1048576, checkMs: 8000 }`
  - `class OllamaError extends Error` with `kind` (`unreachable`, `timeout`, `redirect`, `certificate`, `signin`, `not-ollama`, `too-old`, `too-large`, `server`, `cancelled`, `lost`, `ssh`) and `status`
  - `canonicalName(name)` returns `host/namespace/model:tag` in lower case, with `registry.ollama.ai`, `library` and `latest` filled in
  - `createClient({ base, agent, atOnce, token })`, where `agent(role)` returns a new HTTP agent for `'shared'` or `'own'`; without `agent` an `https` base is refused, so that Node's own agent is never used for it; `atOnce` says that a new connection takes a request before it is through, as `ssh` does; it returns `{ version, tags, ps, show, remove, unload, own, close }`, each request taking `{ signal }` last and all of them sharing one agent and one queue; `own()` returns `{ tags, pull, load, seal, close }` over an agent of its own, for one pull or load; after `seal()` it opens no new connection, and a request that would need one ends with kind `lost`
  - `tags()` gives `{ name, digest, size, modified, family, parameters, quantization, remote }[]`, `ps()` gives `{ name, digest, size, vram, context, expires }[]` with `expires: null` for "until unloaded"
  - `pull(model, { signal, onEvent, silenceMs })` resolves only after a line with `status: "success"`, rejects with kind `server` after a line with `error`, and with `lost` when the stream ends without either
  - `redact(text, token)` puts `[token]` in the place of every occurrence and is applied to every text of every answer as it is read, so that nothing else of the plugin sees the token in a server's words; a model whose name or digest it would change is left out and counted; and `cutText(text, bytes)` cuts by the size a text has as JSON in UTF-8
  - from `tests/fake-ollama.mjs`: `startOllama({ version, models, tls, token, behavior })` returns `{ url, requests, models, close }`
- Skills: ponytail (one small client on Node's own http modules)
- Read first: Ollama API reference and `openapi.yaml` at v0.40.25 (field names); `plan.md` › Decisions P9 (why requests wait in a queue)
- Tier: standard
- TDD: red-green
- Done when: `node --test tests/ollama.test.mjs` exits 0 with every test passing

Steps

1. [ ] Create `package.json` (`private`, `type: module`, `scripts.test` = `node tools/build.mjs --check && node --test "tests/*.test.mjs"`, `scripts.build` = `node tools/build.mjs`, development dependency `puppeteer-core` 26.3.0) and `.gitignore` (`node_modules/`, `.orca/`, `tests/out/`). Run `npm install`. Expected: exit 0 and a lock file.
2. [ ] Write `tests/fake-ollama.mjs`: an HTTP or HTTPS server that plays `/api/version`, `/api/tags`, `/api/ps`, `/api/show`, `/api/pull`, `/api/delete`, `/api/generate` and `/api/embed`, records method, path, headers and body of every request, and takes switches for: silent (accepts, never answers), endless answer, redirect target, status code, invalid JSON, version, and a scripted pull.
3. [ ] Write the failing tests in `tests/ollama.test.mjs`: a web page that is not Ollama gives kind `not-ollama`; invalid JSON from `/api/version` gives `not-ollama`; `0.4.7` and `0.0.0` give `too-old` and `0.5.0` passes; a 302 gives `redirect` and the target server records no request; 401 and 403 give `signin`; an answer of three-byte characters that passes 16 MB in bytes but not in characters gives `too-large` and closes the socket; a pull line over 1 MB gives `too-large`; a silent server gives `timeout` after `checkMs`; an aborted signal gives `cancelled` and the server sees the socket close; five short requests at once use one connection and never overlap, also with an agent whose connection is ready only after 100 ms; a pull through `own()` and the `tags` before and after it use one connection, which is not the shared one; after `seal()` and a closed connection, `tags` ends with `lost` and the server sees no new connection. Add the failing tests for the end of a pull: under status 200 a line with `error` after progress gives `server` with that text; an unreadable last line and an end without `success` give `lost`; `success` followed at once by a closed socket resolves. Add the failing test for an echoed token: a server that repeats the bearer token in its version, in a model's name, details and license, in an error and in a pull's status, also across the place where a text is cut, leaves no part of it in what the client returns or throws.
4. [ ] Add the failing tests for names: `gemma3`, `gemma3:latest`, `Gemma3`, `library/gemma3:latest` and `registry.ollama.ai/library/gemma3:latest` are one canonical name, and `gemma3:4b`, `me/gemma3` and `localhost:5000/library/gemma3` are three others.
5. [ ] Run `node --test tests/ollama.test.mjs`. Expected: FAIL, because `worker/ollama.mjs` does not exist.
6. [ ] Implement `worker/ollama.mjs` with `node:http` and `node:https`. Redirects are never followed. Short requests wait for each other in a queue inside the client; each `own()` has its own agent, whose requests also wait for each other. Every JSON answer and every line of a pull is read with a reviver that applies `redact` to each text; `success` in a pull is recognized before that. An error message from a server is taken from `error` in its JSON and then cut to 2,000 characters.
7. [ ] Run `node --test tests/ollama.test.mjs`. Expected: PASS.
8. [ ] Prove the tests can fail: count characters instead of bytes for the answer limit and follow one redirect, then run `node --test tests/ollama.test.mjs`. Expected: FAIL in both tests. Restore the code and run it again. Expected: PASS.

### Task 1.2: Certificates are trusted as the computer trusts them

- Satisfies: R8
- Scenarios: R8-S2, R8-S3, R8-S4, R8-S5, R8-S6, R8-S7
- Depends on: 1.1
- Files: create `worker/trust.mjs`, `tests/fake-verify.mjs`, `tests/certificates.mjs`; test `tests/trust.test.mjs`
- Interfaces: consumes `OllamaError`, `createClient`, `startOllama`; produces, from `worker/trust.mjs`:
  - `BUNDLES`: `/etc/ssl/certs/ca-certificates.crt`, `/etc/pki/tls/certs/ca-bundle.crt`, `/etc/ssl/ca-bundle.pem`, `/etc/ssl/cert.pem`
  - `systemVerify({ platform, program, timeoutMs = 6000 })`, less than `LIMITS.checkMs` so that a hanging program is reported as such, returns `(host, chain) => Promise<string | null>`, `null` meaning trusted and a text meaning the reason
  - `createTlsAgent({ platform, verify, bundles, keepAlive, lookup })` returns an `https.Agent`; `lookup` is for tests that give a name to `127.0.0.1`
  - from `tests/certificates.mjs`: `makeAuthority()` and `authority.issue({ dns, ip })`, made with `openssl` at test time
- Skills: ponytail (one function opens every TLS socket, nothing more)
- Read first: `plan.md` › Decisions P6 and P10 (what decides on each system, and the measured times); spec constraint "The computer's own trust decides about certificates"
- Tier: most capable
- TDD: red-green
- Done when: `node --test tests/trust.test.mjs` exits 0 with every test passing

Steps

1. [ ] Write `tests/certificates.mjs`. When `openssl` is missing the tests fail with a message that names it; they are never skipped silently.
2. [ ] Write `tests/fake-verify.mjs`, a Node script that plays the system's program: it answers by the content of a file (`ok`, `refused`, `hang`), and records the host and the number of certificates it was given.
3. [ ] Write the failing tests in `tests/trust.test.mjs`, for `darwin` and `win32` with the stand-in program, and for `linux` with a bundle file written by the test: trusted authority passes and one request arrives; self-signed is refused with kind `certificate`; a trusted certificate for another host is refused before the stand-in is asked; a certificate for the IP address `127.0.0.1` passes for a server entered by address; refused by the system, program missing, and program hanging past `timeoutMs` are each refused.
4. [ ] Add the failing test for withdrawn trust, on one agent: a request passes, the socket is closed, the answer changes to `refused` (on `linux` the authority leaves the bundle file), and the next request is refused. Repeat with the program or the bundle file gone. In every refused case the server's TLS socket receives 0 bytes of application data.
5. [ ] Add the failing test that every connection of `createClient` for an `https` address, a pull included, goes through this agent: with a token set and a stand-in that refuses after 200 ms, `version`, `tags`, `ps`, `show`, `remove`, `unload` and, through `own()`, `tags`, `pull` and `load` each give kind `certificate`, and each also ends when it is cancelled during those 200 ms; the server receives 0 bytes of application data in every case.
6. [ ] Run `node --test tests/trust.test.mjs`. Expected: FAIL, because `worker/trust.mjs` does not exist.
7. [ ] Implement `createTlsAgent` with `maxCachedSessions: 0`. On `linux` the socket is opened with `rejectUnauthorized: true` and `ca` read from the first existing bundle for this connection; without a bundle the connection is refused. On `darwin` and `win32` the socket is opened with Node's own chain verdict ignored, then `tls.checkServerIdentity` and `systemVerify` must both pass (an IPv6 address without its brackets; the chain is followed through `issuerCertificate` until a certificate names itself) before the socket is handed to the HTTP client; every other outcome destroys the socket. This is the only place in the plugin where a TLS socket is opened.
8. [ ] Implement `systemVerify`: on `darwin` `/usr/bin/security verify-cert` with one `-c` per certificate, `-p ssl -s` and the host, `-L -q`, the certificates written to a folder made with `mkdtemp` and removed afterwards; on `win32` `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe` with `-NoProfile -NonInteractive -EncodedCommand`, certificates as base64 lines on its input, the first one checked and the others put into `ChainPolicy.ExtraStore`, an `X509Chain` with `RevocationMode` `NoCheck`, application policy `1.3.6.1.5.5.7.3.1`, and only the answer `OK` meaning trusted.
9. [ ] Run `node --test tests/trust.test.mjs`. Expected: PASS.
10. [ ] Add a test for the system the tests run on, without a stand-in: the real program on macOS and Windows, the real bundle file on Linux, with a self-signed certificate. Run `node --test tests/trust.test.mjs`. Expected: PASS, the certificate is refused.
11. [ ] Prove the tests can fail: hand the socket over before the system's answer, then run `node --test tests/trust.test.mjs`. Expected: FAIL in the tests that count received bytes. Restore the code and run it again. Expected: PASS.

### Task 1.3: Server list, addresses and tokens

- Satisfies: R2, R3, R6, R7
- Scenarios: R2-S1, R2-S8, R2-S9, R3-S1, R3-S2, R3-S3, R3-S4, R7-S2, R7-S3
- Depends on: 1.1
- Files: create `worker/servers.mjs`; test `tests/servers.test.mjs`
- Interfaces: produces, from `worker/servers.mjs`:
  - `LOCAL_ID = 'local'`; the record of This computer is `{ id: 'local', kind: 'local', name: 'This computer', url: 'http://127.0.0.1:11434', dest: 'local' }`
  - `class InputError extends Error` with `field` (`name`, `address`, `host`, `port`, `token`, `dest`)
  - `parseServer(input)`: `{ kind: 'address', name, address }` becomes `{ kind, name, url }`; `{ kind: 'ssh', name, host, port }` becomes `{ kind, name, sshHost, sshUser, sshPort, port }`
  - `parseToken(text)`
  - `openServers({ storage, secrets, protection, busy, localUrl })` returns `{ list(), get(id, dest), selected(), select(id, dest), save({ id, dest, input, token }), remove(id, dest), changing(id), tokenFor(id, url), problem() }`, where `token` is `undefined` (keep), `null` (remove) or a text (replace), `protection()` asks `orca.host.call('secrets.protection')`, `busy(id)` names a running operation or deletion, `localUrl` is `http://127.0.0.1:11434` unless a test gives another; a `dest` that is no longer current gives an `InputError` with `field: 'dest'`
- Skills: ponytail (plain checks with Node's own URL parser)
- Read first: Orca host API reference, `storage.*`, `secrets.*` (values are `null` when absent, `secrets.set` fails without a key store)
- Tier: standard
- TDD: red-green
- Done when: `node --test tests/servers.test.mjs` exits 0 with every test passing

Steps

1. [ ] Write the failing tests for input in `tests/servers.test.mjs`: `192.0.2.7:11434` becomes `http://192.0.2.7:11434` named `192.0.2.7`; a path is kept without its last slash; `ftp://`, no host, `me:secret@`, a query and a fragment are each refused with `field: 'address'` and a text that names the part, and the text never repeats the password; ports `0`, `65536` and `abc` are refused; SSH hosts `-oProxyCommand=x`, `gpu-box;$(id)`, `alice@-gpu-box`, `-alice@gpu-box`, `alice@`, an empty one and one with a space are refused; `alice@gpu-box:2222` gives user, host and port; `[2001:db8::1]:2222` gives an IPv6 host and port.
2. [ ] Add the failing tests for tokens: a trailing line break is cut; a line break inside and characters above `~` are refused; a token for `http://gpu-box:11434` and for `http://127.0.0.1:11435` is refused with a text that says it needs `https`; with `secrets.protection` `unavailable` a token is refused, `secrets.set` is never called, and a server without a token is saved; changing an `https` address with a token to `http` is refused until the token is removed; changing its host, port or path without a token in the form is refused with `field: 'token'` and a text that asks to enter it again or to remove it.
3. [ ] Add the failing tests for the list: `gpu box` after `GPU box`, and `this computer`, are refused with `field: 'name'`; `http://localhost:11434`, `http://127.0.0.1:11434/` and `http://[::1]:11434` are refused as already listed as This computer; two entries for one destination are refused with the first one's name; `save` gives a new `dest` for every change of the destination, also for a change back, and keeps it for a new name; `tokenFor` returns a token only for the exact scheme, host, port and path it was saved for; `remove` deletes the token and selects This computer when the removed server was selected; the stored list contains neither the token nor its length.
4. [ ] Add the failing tests for storage: a stored value that is not a valid list is copied to a key that starts with `servers.kept.` before anything is written, and `problem()` says so; the write of the list that names the new token is the moment that counts. When a write before it, or that write, fails, the old server and the old token still work, the new token is deleted, and the error is passed on. When something fails after it, the new state stands, no error is shown, and the old token is deleted later. With the worker ended before and after every single write, the next `openServers` finds the old or the new state complete and deletes each token that nothing uses, also one that is gone already; when a token cannot be deleted, it stays noted and the list opens all the same. Add the failing tests for two windows: `save`, `remove` and `select` with a `dest` that is no longer current, also after a change away and back, and also when it changed while they waited for their turn, change nothing; while `busy` names something, `remove` and every `save` that changes the destination or the token are refused, also when it began while they waited, and a new name is saved.
5. [ ] Run `node --test tests/servers.test.mjs`. Expected: FAIL, because `worker/servers.mjs` does not exist.
6. [ ] Implement `worker/servers.mjs`. The list lives under the storage key `servers` as `{ v: 1, selected, servers }`; `dest` is a random UUID. A token lives in the secrets as the JSON text of `{ url, token }` under a new key `token:` plus a random UUID for each value, which the server's entry names. The list also has `loose`, the keys that no entry uses: a new key is noted there before it is written, the entry and `loose` change in one write, and a loose key is first deleted from the secrets and then from `loose`, after every change and at every start. Changes wait for each other. When its turn comes, a change compares `dest` and asks `busy(id)`, and in the same tick `changing(id)` becomes true, until the write that counts has ended.
7. [ ] Run `node --test tests/servers.test.mjs`. Expected: PASS.
8. [ ] Prove the tests can fail: return the token without comparing the address, then run `node --test tests/servers.test.mjs`. Expected: FAIL in the test for `tokenFor`. Restore the code and run it again. Expected: PASS.

### Task 1.4: Worker that watches servers while a panel is open

- Satisfies: R1, R2, R5, R6, R11, R20, R22
- Scenarios: R1-S2, R1-S3, R2-S3, R5-S2, R5-S3, R5-S6, R5-S9, R6-S1, R6-S3, R6-S4, R11-S6, R20-S1, R22-S2, R22-S3, R22-S4
- Depends on: 1.2, 1.3
- Files: create `orca-plugin.json`, `worker/state.mjs`, `worker/main.mjs`, `tests/fake-orca.mjs`; test `tests/worker.test.mjs`
- Interfaces: consumes `createClient`, `createTlsAgent`, `openServers`; produces:
  - `worker/main.mjs`: default export `activate(orca)`, `deactivate()`, which ends timers, requests and connections within 2 s and ignores Orca's `unavailable`, and `start(orca, deps)` for tests, with `deps.now`, `deps.connect`, `deps.tlsAgent`, `deps.timings` and `deps.localUrl`; phase 3 adds `deps.sshConfigFile` and `deps.local`, the options of `createLocal`
  - `connect(server)` returns `{ client, close() }` for `local` and `address` servers; phase 3 adds `ssh`
  - `worker/state.mjs`: `createState({ servers, connect, now, timings })` returns `{ enter(page, signal), pages(), onPages(fn), wait(worker, since, signal), check(id), refresh(id), beginRead(id), publish(read, kind, items), changedModels(id), list(kind, id, dest, version, from), clientFor(id, dest), changed(), onChange(fn), close() }`
  - page requests, each answering `{ ok: true, ... }` or `{ ok: false, error: { field, kind, message } }`: `present { page }`, `state { worker, since }`, `list { kind, serverId, dest, version, from }`, `select { serverId, dest }`, `refresh { serverId, dest }`, `server.test { id, dest, input, token }`, `server.save { id, dest, input, token }` (`id` and `dest` are `null` for a new server), `server.remove { serverId, dest }`, `model.show { serverId, dest, model }`
  - the state answer: `{ worker, revision, selected, problem, lists }` with `lists` for the kinds `servers`, `running` (progress of running operations, filled in phase 2), `operations`, `models` and `memory`, each `{ version, serverId, dest, count, readAt, stale, note }`, where `serverId` and `dest` are `null` for the first three; `version` is a random UUID, so it is never the same in two runs of the worker
  - an item of `servers`: `{ id, kind, name, address, dest, state, reason, next, version, installed, loaded, checkedAt, stale, hasToken }`
  - `tests/fake-orca.mjs`: `fakeOrca({ protection })` returns an object with `panels`, `host.call`, `storage`, `secrets`, `settings`, `commands`, and test helpers `request(name, input, { signal, timeoutMs })`, `log`, `notifications`, `statusBar`
- Skills: ponytail (one timer loop and one revision counter, no framework)
- Read first: `plan.md` › Page protocol (presence, limits, parts); Orca authoring guide, "Panels, workers and data"
- Tier: most capable
- TDD: red-green
- Done when: `node --test tests/worker.test.mjs` exits 0, and `orca plugin validate .` exits 0

Steps

1. [ ] Write `orca-plugin.json`: `manifestVersion` 2, `execution` `trusted-worker`, `id` `ollama-manager`, `name` `Ollama Manager`, `version` `0.1.0`, `engines.orca` `>=1.4.291`, `pluginApi` 1, `main` `worker/main.mjs`, one panel `ollama` with entry `panel/ollama.html`, capabilities `notifications:show`, `storage:own`, `secrets:own`, `settings:own`. Status bar item, command and setting come with task 2.4. Write `tests/fake-orca.mjs` with Orca's limits built in: an answer over 1 MiB or 10,000 objects, or an input over 64 KiB, fails the test, and a request ends as `timeout` after 30 s unless it asks for more, at most 120 s. Run `orca plugin types .` and compare the stand-in's methods with `.orca/types/orca-worker/index.d.ts` (`secrets.protection` exists only through `orca.host.call`). Expected: every method the plugin uses is there with the same shape.
2. [ ] Write the failing tests for presence in `tests/worker.test.mjs` with short `timings`: no request reaches any server before a page is present; on the first presence This computer and every address server are checked once; the selected server's models in memory are read every 5 s and its state and models every 30 s; when a panel closes 1 s before a refresh is due, without an abort of its presence request, no further request arrives and a running one is ended; a page that keeps a presence request pending, answered by the worker and sent again at once, stays open for 10 minutes of test time without a gap, a timeout or a second check as on opening, while the regular refresh goes on, also when the page's own timers never fire; `deactivate` leaves no timer, no open request and no connection; a page that sends no further request counts as closed, and with its next one it counts as open and every server is checked as on opening; a refresh that is due during another request comes right after it; a reload (new page id, old request never aborted) does not stop refreshing; with two pages, closing one keeps refreshing and closing the other stops it.
3. [ ] Add the failing tests for state: a server that never answers shows Not answering within 10 s while another shows Running; an `https` server with a token that answers 401 shows Sign-in needed with `next: 'token'`, and an `http` one shows it without; the right token gives Running; a change of the address, and a change away and back, drops an answer that was pending; every request that names a server is refused and sends nothing when its `dest` is no longer current, also when that changed while the request waited; `server.test` and `server.save` with a changed address and a saved token but none in the form ask for the token and send nothing; with `secrets.protection` `unavailable`, `server.test` with a token sends nothing and says why, like `server.save`; the selection is still there after `start` runs again on the same storage; a `workspace.changed` event changes nothing, and the manifest asks for no workspace access; a server saved while nothing answers is listed as Not answering; a server list that cannot be read shows `problem`.
4. [ ] Add the failing tests for lists: `refresh` reads state, models and memory again, also checks the other address servers, and lists a model that was added meanwhile; 2,000 models with names of 200 three-byte characters arrive complete through `list` in parts, each part under 512 KiB as JSON in UTF-8 and 2,000 objects; when the list changes between two parts, the parts of the version that was begun still come, and a version that is no longer kept is answered with the new one, so that nothing is missing or twice; 300 servers with reasons of 2,000 three-byte characters, and 300 running operations, reach the page complete; a read that began before a change of the models ended is not published, and the list is read again; of 2,001 the first 2,000 arrive with a note; a model loaded by another program is in `memory` within 7 s.
5. [ ] Add the failing test for the token: after a passing, a failing and a refused request, and after `server.test` with a changed address and no token typed, no answer, log line, stored value or error contains the token, and the new address received none.
6. [ ] Run `node --test tests/worker.test.mjs`. Expected: FAIL, because `worker/main.mjs` does not exist.
7. [ ] Implement `worker/state.mjs` and `worker/main.mjs`. Every answer is kept only if the server's `dest` is still the one it was asked for. The last eight versions of each list are kept for pages that are still reading. `beginRead` numbers the reads of a server, `publish` drops one that is older than the last one published or than the last `changedModels`. When a page appears, servers and lists are marked out of date until their new answers arrive, and a check that goes on is followed by another one. `state` answers at once when `worker` is not its own id, else when the revision is higher than `since`, at least 400 ms times the number of open pages after its last answer and at most 25 s. `present` stays pending until its signal aborts or the worker answers it: it is answered to ask whether the page is still there, right before each request that only an open panel allows is sent, after its turn has come, and every 10 s, and a page that sends no other one for 3 s is gone, or at once when its window shows a new page. Every answer goes through one function that measures it as JSON and gives an error of kind `too-large` instead of one that Orca would drop.
8. [ ] Run `node --test tests/worker.test.mjs`. Expected: PASS.
9. [ ] Create a placeholder `panel/ollama.html` with a heading, then run `orca plugin validate .`. Expected: exit 0 and no warning about a host method.
10. [ ] Prove the tests can fail: keep an answer without comparing `dest`, and stop counting pages, then run `node --test tests/worker.test.mjs`. Expected: FAIL in the tests for a changed address and for two pages. Restore the code and run it again. Expected: PASS.

### Task 1.5: Panel with servers and forms

- Satisfies: R1, R2, R5, R6, R7, R25
- Scenarios: R1-S1, R2-S2, R2-S7, R5-S5, R6-S2, R6-S5, R7-S1, R25-S2
- Depends on: 1.4
- Files: create `panel/index.html`, `panel/style.css`, `panel/core.js`, `panel/servers.js`, `panel/start.js`, `tools/build.mjs`, `panel/ollama.html` (generated), `tests/page.mjs`; test `tests/ui-servers.test.mjs`
- Interfaces: consumes the page requests of task 1.4; produces, for the page's later files, which the build joins into one script in the order `core.js`, `servers.js`, `models.js`, `operations.js`, `local.js`, `start.js`, leaving out those that do not exist yet:
  - `el(tag, props, ...children)` (text only through `textContent`), `ask(name, input)`, which passes `timeoutMs` 120000 for `present`, 45000 for `state` and 60000 for the rest, `readList(kind, onDone)`, which gives a list only when it is complete, `app.state`, `app.on(fn)`, `TEXT` (every visible text in one object)
  - `openDialog({ title, body, actions })`, `openSheet(...)`, `openMenu(anchor, items)`, `toast(text, tone)`, `emptyState(...)`, `icon(name)`
  - `tests/page.mjs`: `openPage({ width, theme, orca })` returns the browser page and the worker behind it; `--show` opens a visible window
- Skills: mstack-web-ui (designs the panel's states, dialogs and keyboard use); better-ui (polishes spacing, alignment and detail of compact controls)
- Read first: `../orca-git-extension/panel/style.css` lines 9 to 78 and the running Git Control sidebar (the look to match, nothing is copied); Orca authoring guide, "Files and assets" (theme variables and the network fence)
- Tier: most capable
- TDD: red-green
- Done when: `node tools/build.mjs --check && node --test tests/ui-servers.test.mjs` exits 0 with every test passing

Steps

1. [ ] Write `tools/build.mjs`: it puts `style.css` and the page's scripts into `panel/ollama.html`, escapes `</style` and `</script`, and with `--check` exits 1 when the file on disk differs from a fresh build. Write `tests/page.mjs`: the built page in the installed Chrome, Chromium or Edge through `puppeteer-core`, network blocked, `window.orca` answered by the real worker on `tests/fake-orca.mjs`. No browser found is a failure that names the paths tried, never a skip.
2. [ ] Write the failing tests in `tests/ui-servers.test.mjs`: on first use This computer is listed and selected, and its menu offers neither edit nor remove; Test connection shows the version, or the reason, and saves nothing; a saved token shows as saved with Replace and Remove, and the token is nowhere in the page; typing a token and then changing scheme, host, port or path empties the field, and the next Test connection sends none; after changing the host, port or path of a server with a saved token, Test connection and Save both ask to enter the token again or to remove it; a token on an `http` address is refused with the reason and no request is sent; a server without `https` that asks for sign-in explains why and offers no token field.
3. [ ] Add the failing tests for the look: no sideways scrolling at 280, 400 and 700 pixels; every control has an accessible name and a visible focus ring; a dialog keeps focus inside, Escape closes it and focus returns; after a theme change without a reload every visible text has a contrast of at least 4.5 to 1 in light and in dark.
4. [ ] Add the failing tests for a worker that Orca restarts under an open page: the page reports itself again and shows the new worker's whole state although its revision is lower, also when the restart comes between two parts of a list whose order changed; a read is asked again; an action without an answer is not sent again, the page says that it may have been carried out and reads the state; a page paused for 3 minutes shows what it had with the time it was read, and is up to date within 3 s after it runs again. Run `node --test tests/ui-servers.test.mjs`. Expected: FAIL, because the page has no content.
5. [ ] Implement the page files. Colors come from Orca's `--orca-*` variables mixed in steps. The page sends a `present` request and sends the next one as soon as it is answered with `again: true`; after a failed request it tries again after 500 ms, then 1 s, then every 2 s (after `retryAfterMs` when Orca refused it as one too many), and at once when the page becomes visible or runs again after a pause. After an action without an answer it asks for `state` with `worker` `null`, which is answered at once. What the state marks as out of date is shown with the time it was read.
6. [ ] Run `node tools/build.mjs && node --test tests/ui-servers.test.mjs`. Expected: PASS.
7. [ ] Look at screenshots of the list, both forms, an error, the empty and the loading state at 280 and 400 pixels in both themes, saved to `tests/out/`, next to Git Control's sidebar, and fix what looks unfinished. Observable: no control has the browser's default look.
8. [ ] Prove the tests can fail: keep the typed token when the address changes, then run `node tools/build.mjs && node --test tests/ui-servers.test.mjs`. Expected: FAIL in the test for the emptied field. Restore, build and run it again. Expected: PASS.

### Task 1.6: Panel with models, details and models in memory

- Satisfies: R5, R11, R12, R20, R24, R25
- Scenarios: R5-S4, R11-S1, R11-S2, R11-S3, R11-S4, R11-S7, R12-S1, R12-S2, R20-S2, R20-S3, R24-S1, R24-S2, R25-S1
- Depends on: 1.5
- Files: create `panel/models.js`; modify `panel/core.js`, `panel/start.js`, `panel/style.css`, `panel/ollama.html` (generated), `worker/main.mjs`; test `tests/ui-models.test.mjs`
- Interfaces: consumes `el`, `ask`, `app`, `openSheet`, `emptyState`, `icon`; produces `modelRow(model)` and `modelActions(model)`, a list later tasks add to with `modelActions.add(fn)`
- Skills: mstack-web-ui (designs dense lists, details and out-of-date notes); better-ui (polishes rows and badges at 280 pixels)
- Read first: `plan.md` › Page protocol (parts of the model list)
- Tier: standard
- TDD: red-green
- Done when: `node tools/build.mjs --check && node --test tests/ui-models.test.mjs` exits 0 with every test passing

Steps

1. [ ] Write the failing tests in `tests/ui-models.test.mjs`: of ten models, `GEM` in the filter and sorting by size leave only names with `gem`, largest first, and the total counts all installed ones; a remote model has a Remote badge and no load action; no models gives the empty state with Pull; a failing list shows the reason and never the empty state; 2,000 models are all found by filter and sort; server A's late answer never replaces B's models.
2. [ ] Add the failing tests for details: a model without capabilities leaves that field out; a model that is gone says so and the list is read again; a license with `<img src=x onerror=...>` is shown as text, creates no element and runs nothing; a license, a template and parameters of 2 MB each as JSON, once of three-byte characters and once of characters that JSON writes as six, are shown up to the limit in one answer that Orca accepts, and each says that the rest was left out.
3. [ ] Add the failing tests for memory: a model without a time limit reads Until unloaded; a failed refresh keeps the list with the time it was read and a note that it is out of date; at 280 pixels a 60-character name does not scroll the page sideways and every action can be reached by keyboard.
4. [ ] Run `node tools/build.mjs && node --test tests/ui-models.test.mjs`. Expected: FAIL, because the page shows no models.
5. [ ] Implement `panel/models.js` and start it from `panel/start.js`. Rows outside the view get `content-visibility: auto`. `model.show` cuts license, template and parameters to 250,000 bytes each and every other text to 2,000 characters, with `cutText`, and names the cut fields in its answer.
6. [ ] Run `node tools/build.mjs && node --test tests/ui-models.test.mjs`. Expected: PASS.
7. [ ] Run `npm test`. Expected: exit 0, every test of phase 1 passes.
8. [ ] Prove the tests can fail: write the license with `innerHTML`, then run `node tools/build.mjs && node --test tests/ui-models.test.mjs`. Expected: FAIL in the test for markup. Restore, build and run it again. Expected: PASS.
