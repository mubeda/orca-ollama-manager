# Phase 2: Change models

- Goal: a person pulls, updates, deletes, loads and unloads models on any listed server, follows every operation in one place, and is told when a download ends.
- Round: 2
- Depends on: 1
- Owns: `worker/operations.mjs`, `worker/status.mjs`, `panel/operations.js`, `tests/operations.test.mjs`, `tests/ui-operations.test.mjs`, `tests/status.test.mjs`
- Must not touch: `docs/specs/`
- Skills: ponytail (keeps operations to one small store)
- Read first: `docs/plans/2026-12-21-ollama-manager/plan.md` (page protocol, decisions); `worker/state.mjs` and `worker/main.mjs` from phase 1 (this phase adds to them)
- Checkpoint: `npm test` exits 0, and in `node tests/page.mjs --show` a pull on the stand-in server moves to Done while the panel is switched to another server

## Tasks

### Task 2.1: Pull models

- Satisfies: R2, R11, R13, R14, R15, R16
- Scenarios: R2-S5, R2-S6, R11-S5, R13-S1, R13-S2, R13-S3, R13-S4, R13-S5, R13-S6, R14-S1, R14-S2, R14-S3, R14-S4, R15-S1, R15-S2, R15-S3, R15-S4, R15-S5, R16-S1, R16-S2, R16-S3, R16-S4
- Depends on: 1.6
- Files: create `worker/operations.mjs`, `panel/operations.js`; modify `worker/main.mjs`, `worker/state.mjs`, `worker/servers.mjs`, `panel/core.js`, `panel/style.css`, `panel/ollama.html` (generated); test `tests/operations.test.mjs`, `tests/ui-operations.test.mjs`
- Interfaces: consumes `clientFor(id, dest)`, `canonicalName`, `modelActions`; produces, from `worker/operations.mjs`:
  - `openOperations({ storage, servers, clientFor, now, timings })`, which runs each pull and load over `clientFor(...).own()` and keeps one map of claims by server and canonical model name for pull, update, load, unload and deletion alike, a claim being `waiting` (a pull behind a deletion) or `active` (from before its first write or request to its end), returns `{ list(), pull({ serverId, dest, model }), cancel(id), resume(id), dismiss(id), clearEnded(), busy(serverId), claim({ serverId, dest, model, kind }), removeServer(id), onChange(fn), onEnded(fn) }`
  - an operation is `{ id, kind: 'pull' | 'update' | 'load', serverId, serverName, dest, model, state: 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted', status, completed, total, reason, result, resumable, startedAt, endedAt }`
  - page requests `model.pull { serverId, dest, model }`, `operation.cancel`, `operation.resume`, `operation.dismiss` with `{ id }`, and `operation.clearEnded {}`
- Skills: ponytail (one map of operations, saved only when a state changes); mstack-web-ui (designs progress, results and the Operations view)
- Read first: Ollama API reference, pull (progress is per part, several digests)
- Tier: most capable
- TDD: red-green
- Done when: `node tools/build.mjs --check && node --test tests/operations.test.mjs tests/ui-operations.test.mjs` exits 0 with every test passing

Steps

1. [ ] Write the failing tests for pulls in `tests/operations.test.mjs`: pulls on two servers are active together with their own progress; the same model by any of its five names starts no second pull and returns the running one; only spaces sends nothing; a status without a total has no percentage; with three parts reported repeatedly each part counts once and the percentage stays under 100 until `success`; while the server reports every 100 ms, `state` names a new version of the list `running` and its parts bring new numbers, at least every 2 s; an unknown model is Failed with the server's own text, as a status 404 and as an `error` line under status 200 after progress; a stream that ends at 60 percent is Interrupted; Cancel closes the request within 2 s and gives Cancelled, resumable; no data for `silenceMs` gives Interrupted with that reason; the first end counts, so that Cancel, silence or a closed socket after `success` leaves Done, and `success` after Cancel leaves Cancelled. Add the failing tests for two at once: two starts of the same model in one tick send one request; from the tick of its start, also while it is still being saved, a change of its server's destination or token and its removal are refused; a start, a resume and a waiting pull whose server is being changed at that moment send nothing and leave no claim and no stored record that looks like a running pull; after an older read of the models that ends late, the list still shows what a second pull or a deletion changed meanwhile.
2. [ ] Add the failing tests for restarts: with 51 pulls running when the worker ends, a new start lists all 51 as Interrupted and sends no pull; Resume sends the same model to the same server; a pull whose server got a new destination names the change and is not resumable, also after a change back; when storage refuses to save, no pull request is sent and the reason is returned; while the first of two starts is being written the second write has not begun, and after both the stored list and a restart show both; when the end of a pull cannot be saved the panel shows the right end and the problem, and the next write saves it; a stored list that cannot be read is kept aside and reported.
3. [ ] Add the failing tests for the list: 51 ended operations keep the newest 50; Clear ended leaves running and interrupted ones; Dismiss removes an interrupted one and sends nothing; a server with a running pull refuses removal and every change but its name, and says which pull runs; removing a server without a running one removes its operations, also when the worker ends between the two writes or the second one fails: the list of servers is written first, and at the next start operations of servers that a readable list does not have are removed, while an unreadable list of servers removes none.
4. [ ] Add the failing tests for what is stored and sent: 500 interrupted pulls with reasons of 2,000 characters reach the page complete through `list`; a proxy that repeats the token in a status and in an error leaves it in no stored value, state, log line or notification; with the panel closed, the list is read once at the end of a pull and nothing after that; an address server that closes every connection after its answer shows the pulled model. Run `node --test tests/operations.test.mjs`. Expected: FAIL, because `worker/operations.mjs` does not exist.
5. [ ] Implement `worker/operations.mjs`. The claim is taken in the same tick in which `servers.changing`, `dest` and the other claims are looked at, before anything is awaited, and given back on every way out. A waiting pull does the same when the deletion has ended, and is Interrupted with the reason when its server has changed. All writes to storage go one after another, each with the whole current list. A pull is saved under the storage key `operations` before its request is sent, and its `dest` is compared once more right before that; if that ever fails, its record becomes Interrupted. Progress is kept in memory only. After `success` it calls `changedModels`, reads the models over its own connection, over a new one when the server has closed it, and then shows Done. Task 3.2 adds the one exception: no new SSH connection while a lost refresh connection has not been replaced.
6. [ ] Run `node --test tests/operations.test.mjs`. Expected: PASS.
7. [ ] Write the failing page tests in `tests/ui-operations.test.mjs`: a pull keeps running and is shown again after the panel was closed for a while and after another server was selected, with its server's name beside it; a new model appears without Refresh and the filter and sort order stay; Cancel, Resume, Dismiss and Clear ended work by keyboard; no element for the percentage exists before a total is known.
8. [ ] Run `node --test tests/ui-operations.test.mjs`. Expected: FAIL, because the page has no Operations view.
9. [ ] Commit and review the worker's part (steps 1 to 6) before this step. Implement `panel/operations.js` with the pull form and the Operations view. Run `node tools/build.mjs && node --test tests/ui-operations.test.mjs`. Expected: PASS.
10. [ ] Prove the tests can fail: end a pull as Done when its stream closes, then run `node --test tests/operations.test.mjs`. Expected: FAIL in the test for a stream that ends early. Restore the code and run it again. Expected: PASS.

### Task 2.2: Update and delete models

- Satisfies: R5, R11, R18, R19, R25
- Scenarios: R5-S8, R11-S5, R18-S1, R18-S2, R18-S3, R19-S1, R19-S2, R19-S3, R19-S4, R19-S5, R19-S6, R19-S7, R25-S3
- Depends on: 2.1
- Files: modify `worker/operations.mjs`, `worker/main.mjs`, `panel/core.js`, `panel/operations.js`, `panel/models.js`, `panel/ollama.html` (generated); test `tests/operations.test.mjs`, `tests/ui-operations.test.mjs`
- Interfaces: consumes `openOperations` and its claims; produces `update({ serverId, dest, model })`, `remove({ serverId, dest, model, digest })`, page requests `model.update` and `model.delete` with the same fields; an ended update has `result: 'current' | 'updated' | 'unknown'`
- Skills: ponytail (the claims of task 2.1, no second lock); mstack-web-ui (designs the confirmation and its changed-model case)
- Read first: spec R18 and R19 in full (this is where a wrong model could be lost)
- Tier: most capable
- TDD: red-green
- Done when: `node tools/build.mjs --check && node --test tests/operations.test.mjs tests/ui-operations.test.mjs` exits 0 with every test passing

Steps

1. [ ] Write the failing tests for Update in `tests/operations.test.mjs`: the digest is read directly before and directly after the pull, over the pull's own connection, and the page's older one is never used; equal digests give `current`; different ones give `updated`, and the list shows the new size and time; `unknown` comes in each of four cases, server not readable before, not readable after, no digest before, no digest after.
2. [ ] Add the failing tests for Delete: it is sent only if the digest read at that moment equals the confirmed one; a changed digest, a server that does not answer, and a missing digest each send no delete and say why; a running pull or update of the same model, by any of its names and also when it began after the confirmation was opened, blocks it and is named, and so does a claim of kind `load` taken with `claim`; a pull that starts during a deletion is sent after the deletion ended; a new destination, also when both hold the same model, sends nothing to either; a pull that waits for a deletion is Interrupted and sends nothing when the destination changes after the deletion ended and before the pull's turn; an answer of status 200 without a body counts as deleted, and the model leaves the list at once, also when the list cannot be read afterwards.
3. [ ] Run `node --test tests/operations.test.mjs`. Expected: FAIL, because `update` and `remove` do not exist.
4. [ ] Implement both. Run `node --test tests/operations.test.mjs`. Expected: PASS.
5. [ ] Write the failing page tests in `tests/ui-operations.test.mjs`: the confirmation names model, size and server, and nothing is sent before it is confirmed; after a changed digest it says that the model changed and asks again; a deleted model leaves the list without Refresh, and filter and sort order stay; adding a server, pulling a model and deleting it works with the keyboard alone, with focus inside each dialog, Escape closing it and focus back on the control that opened it.
6. [ ] Run `node tools/build.mjs && node --test tests/ui-operations.test.mjs`. Expected: FAIL, because the page offers neither action.
7. [ ] Implement the page part. Run `node tools/build.mjs && node --test tests/ui-operations.test.mjs`. Expected: PASS.
8. [ ] Prove the tests can fail: delete without reading the digest again, then run `node --test tests/operations.test.mjs`. Expected: FAIL in the test for a changed model. Restore the code and run it again. Expected: PASS.

### Task 2.3: Load and unload models

- Satisfies: R2, R21
- Scenarios: R2-S5, R21-S1, R21-S2, R21-S3, R21-S4, R21-S5, R21-S6, R21-S7, R21-S8
- Depends on: 2.2
- Files: modify `worker/operations.mjs`, `worker/main.mjs`, `panel/core.js`, `panel/operations.js`, `panel/models.js`, `panel/ollama.html` (generated); test `tests/operations.test.mjs`, `tests/ui-operations.test.mjs`
- Interfaces: consumes `openOperations`; produces `load({ serverId, dest, model, keepAlive })` with `keepAlive` `null` (server's default), `'5m'`, `'30m'`, `'1h'` or `-1`, `unload({ serverId, dest, model })`, and page requests `model.load` and `model.unload`
- Skills: ponytail (a load is an operation that is not saved); mstack-web-ui (designs the choice of time and the running load)
- Read first: `plan.md` › Decisions P5 (which request loads and which unloads)
- Tier: standard
- TDD: red-green
- Done when: `node tools/build.mjs --check && node --test tests/operations.test.mjs tests/ui-operations.test.mjs` exits 0 with every test passing

Steps

1. [ ] Write the failing tests in `tests/operations.test.mjs`: loading for 1 hour sends `keep_alive: "1h"` with an empty prompt, and the model is in memory with about an hour left; a model whose `/api/generate` answers that it does not support generate is loaded through `/api/embed` with empty input and the same `keep_alive`; not enough memory is Failed with the server's text; unload sends `keep_alive: 0`, the model leaves memory and stays installed; a waiting load survives a closed page and Cancel ends it within 2 s; 10 minutes without an answer (short in the test) is Failed and the server can be edited again; after a restart a running load is gone from the list and causes no notification; a second load, an unload, a pull or a deletion of a model that is loading is refused and names the load, and a load of a model that is being pulled or deleted is refused, in both orders and by any of the model's names.
2. [ ] Run `node --test tests/operations.test.mjs`. Expected: FAIL, because `load` does not exist.
3. [ ] Implement `load` and `unload`. Run `node --test tests/operations.test.mjs`. Expected: PASS.
4. [ ] Write the failing page tests in `tests/ui-operations.test.mjs`: the five choices of time are offered; while a model loads its row shows the load with Cancel in place of Load and Unload; a server with a running load or deletion refuses a new address and names what runs.
5. [ ] Run `node tools/build.mjs && node --test tests/ui-operations.test.mjs`. Expected: FAIL, because the page offers no load.
6. [ ] Implement the page part. Run `node tools/build.mjs && node --test tests/ui-operations.test.mjs`. Expected: PASS.
7. [ ] Prove the tests can fail: save loads like pulls, then run `node --test tests/operations.test.mjs`. Expected: FAIL in the test for a restart. Restore the code and run it again. Expected: PASS.

### Task 2.4: Status bar and notifications

- Satisfies: R17, R22, R23
- Scenarios: R17-S1, R17-S2, R17-S3, R17-S4, R22-S1, R23-S1, R23-S2, R23-S3
- Depends on: 2.3
- Files: create `worker/status.mjs`; modify `worker/main.mjs`, `orca-plugin.json`; test `tests/status.test.mjs`
- Interfaces: consumes `onEnded`, `onChange`, and `pages()` and `onPages(fn)` of `createState`; produces `createStatus({ orca, state, operations, runOrca, now })`; manifest entries: status bar item `ollama` with command `openPanel`, setting `notifyWhenPullEnds` (boolean, default true)
- Skills: ponytail (one status line and one notification call)
- Read first: Orca host API reference, `statusBar.update` and `notifications.show`; Orca authoring guide, "See the panel" (`orca plugin open` needs a workspace showing)
- Tier: standard
- TDD: red-green
- Done when: `node --test tests/status.test.mjs` exits 0, and `orca plugin validate .` exits 0

Steps

1. [ ] Write the failing tests in `tests/status.test.mjs`: a pull that ends as Done, Failed or Interrupted with no page present gives one notification that names model, server and result; none with a page present, with the setting off, or after Cancel; a page that closed 1 s earlier, whose request Orca did not end, counts as closed; after a restart with two running pulls one notification says that two downloads were interrupted, and none comes at the next start; none comes either when a page reports itself within 3 s after the start, because Orca draws an open panel only after the worker runs.
2. [ ] Add the failing tests for the status bar: two running pulls show the text `2`, none show no number; the tooltip has the selected server's last state with the time it was seen, never "now" when no page is present, and at most 256 characters; the command runs `orca plugin open` with the plugin's own key and the panel `ollama`; with a published and a development copy side by side, each opens its own panel, wherever their folders lie and whatever they are named; when the only entry in the list is another copy, or the logs do not tell them apart, nothing is opened; a key that `orca plugin list` does not have opens nothing; when that fails the command throws, and the tooltip says to open a project first until the panel was opened; the item is sent again every 60 s, because Orca can drop it when its window reloads.
3. [ ] Add the failing test for silence: with servers added, no page present and no operation, no server receives a request in 10 minutes of test time.
4. [ ] Run `node --test tests/status.test.mjs`. Expected: FAIL, because `worker/status.mjs` does not exist.
5. [ ] Implement `worker/status.mjs` and add the item, the command and the setting to the manifest. The Orca program is looked for beside the running app, then in `ORCA_CLI_COMMAND`, then on the path (`orca-ide` on Linux); the plugin's key is found as decision P13 says.
6. [ ] Run `node --test tests/status.test.mjs`. Expected: PASS.
7. [ ] Run `orca plugin validate .`. Expected: exit 0.
8. [ ] Run `npm test`. Expected: exit 0, every test of phases 1 and 2 passes.
9. [ ] Prove the tests can fail: notify also while a page is present, then run `node --test tests/status.test.mjs`. Expected: FAIL. Restore the code and run it again. Expected: PASS.
