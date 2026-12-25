# Ollama Manager for Orca

Status: Approved 2026-12-21 (by Codex `gpt-6.3-astra`, approvals delegated by the user)
Spec: spec.md (Status line: Approved 2026-12-22, revision 5, sha256 df8c71c3451e)
Repository: this repository
Base: main
Scenario coverage: v1

## Goal

1. A person sees every Ollama server they use, on this computer and on other machines, with its state, in Orca's sidebar.
2. A person pulls, updates, deletes, loads and unloads models on any of them without a terminal, also where Ollama listens only on its own machine.
3. A person closes the panel, switches servers or restarts Orca without losing track of a download.

## Global constraints

- Orca `>=1.4.291`, `pluginApi` 1, `manifestVersion` 2, `execution` `trusted-worker`, id `ollama-manager`, capabilities `notifications:show`, `storage:own`, `secrets:own`, `settings:own` and no others (spec, Constraints).
- The plugin has no runtime dependency. Development dependency: `puppeteer-core` 26.3.0 only (spec D7).
- The page has no network. A page request takes at most 64 KiB, answers at most 1 MiB and 10,000 objects, and lasts at most 120 s (spec, Constraints).
- This computer is `http://127.0.0.1:11434` and nothing else (R1).
- Ollama 0.5.0 or later. Older ones show Too old (R5).
- A token goes only over `https`, only to the scheme, host, port and path it was entered for, and appears in no answer, log, stored list or error (R6, R7).
- No redirect is followed (R8). The computer's own trust decides about every new TLS connection, before any byte of a request (R8).
- Every action and every answer carries the server's `dest`, and is dropped when it is no longer the current one (spec, Terms).
- Limits: 16 MB per answer, 1 MB per progress line, 10 minutes of silence for a pull, 10 minutes for a load, 2,000 models, 50 ended operations (spec, Constraints).
- While no panel is open and no operation runs, no server is contacted (R22).
- Text from a server reaches the page through `textContent` only (R24).
- Every visible text is in one object in `panel/core.js`, in English.
- No code or style is copied from Git Control (spec D8). Its look is matched (R25-S4).
- No test touches a real Ollama, `~/.ssh`, the trust settings or the Orca of the person who runs it. Tests end only processes they started, by id.
- Names in tests and examples are invented (`gpu-box`, `192.0.2.7`, `alice`).

## Page protocol

The page asks and the worker answers with `orca.plugin.request`. Every answer is `{ ok: true, ... }` or `{ ok: false, error: { field, kind, message } }`, because Orca passes only a code on when a handler throws.

- `present { page }` stays pending while the page lives. The worker answers it with `again: true` to ask whether the page is still there, and the page then sends the next one at once. A page that sends none for 3 s counts as closed. The worker asks right before each request that only an open panel allows is sent (`when` in `worker/ollama.mjs`: once when its turn in the client's queue has come, before a connection is made, and once when the connection stands), before a notification, and every 10 s, and the first page that is there decides. A page that was heard from in the last 500 ms, counted from when it was asked, is not asked again, except before a notification and before the first request over a new SSH connection (`ssh` takes a request at once and delivers it when it is through). This time does not depend on the number of pages, because it is how long a closed one can go unnoticed (R22). A deletion asks only the pages that were open when it reached the worker; a window that opens between the confirmation in the page and that, some 100 ms, is a known limit. A new page with the same `panel.id`, which Orca gives each window's panel, ends the older one. So no request gets near its time limit, without a timer in the page, which a browser slows down in a window in the background. `again: false` says that the worker ends. Orca 1.4.317 aborts the request only when the window closes or at its time limit, not when the panel closes, as its guide says; an abort counts at once. The worker counts pages, not requests, and the selected server is one for all pages.
- The page passes `timeoutMs`: 120 s for `present`, 45 s for `state`, 60 s for everything else, because Orca's default of 30 s would end them early.
- `state { worker, since }` answers with the selected server, a problem to show and the version of each list, as soon as its revision is higher than `since`, at most every 400 ms times the number of open pages (see P2), or after 25 s without a change. When `worker` is not the id of the running worker, it answers at once, so a restart of the worker cannot leave a page behind. The answer has a fixed small size.
- `list { kind, serverId, dest, version, from }` answers with a part of the servers, the running operations' progress, the operations, the models or the models in memory, `next` for the following part, and `null` at the end. A part has at most 2,000 objects and 512 KiB, measured as JSON in UTF-8. A version is a random id, so parts of two workers never fit together. The worker keeps the last eight versions of each list; for an older one it answers with the current version, and the page starts again. The page shows a list only when it is complete, and drops one it is reading when the worker's id, the selected server or its `dest` changes.
- A read without an answer is asked again. An action without an answer is never sent again by itself: the page says that it may have been carried out and asks for the state at once.
- Every action on a listed server names it and the `dest` the page showed, and for a deletion also the digest that the confirmation showed. The worker compares `dest` when the action arrives, and again after everything it waited for and before it sends or saves something.

## Review focus

1. A second place in the code that opens a TLS socket without the system's check, for example for pulls. Pinned by task 1.2, step 5.
2. An SSH process that stays behind after the worker is killed or a jump host's connection is ended. Pinned by task 3.2, step 1.
3. Short requests sent together that each open an SSH process or a certificate check, because Node's agent does not hold `maxSockets` while a connection is still being checked. Pinned by task 1.1, step 3, and task 3.2, step 1.
4. A worker that Orca restarts while a page is open: the page must report itself again and lose no action silently. Pinned by task 1.5, step 4.
5. Two actions on one model or one server at the same moment, from two windows or before a write to storage has ended. Pinned by task 1.3, step 4, task 2.1, step 1, and task 2.2, step 2.

## Out of scope

- Chat with a model: it gets its own spec.
- A full editor tab: Orca needs a file inside a project for it.
- Copying, renaming, creating and publishing models, and Ollama cloud accounts: not asked for.
- Installing or updating Ollama, and changes to a remote machine other than through Ollama's HTTP interface: administration of another machine.
- Basic sign-in, custom headers and private certificate settings: a bearer token and SSH cover the common cases.
- Other languages and a phone layout: texts are kept in one place so that languages can follow.

## Sources

- Repository rules: none in this repository. The person's own rules: no private data in commits, notes or requests.
- Repository docs: `docs/specs/2026-12-21-ollama-manager.md` (the approved spec, copied to `spec.md`).
- External: Orca plugin authoring guide and host API reference at v1.4.317, https://github.com/stablyai/orca/tree/v1.4.317/docs/reference (limits, manifest, abort signal, `orca plugin` commands).
- External: Ollama API reference, FAQ, Linux guide and `server/routes.go` at v0.40.25, https://github.com/ollama/ollama/tree/v0.40.25 (endpoints, loading and unloading, service).
- External: OpenSSH manuals, https://man.openbsd.org/ssh and https://man.openbsd.org/ssh_config (`-W`, `-G`, the options of P8).
- Example: `../orca-git-extension` (look, test approach; read only).

## Stack and commands

- Worker: JavaScript modules on Orca's Node 24.23. Page: HTML, CSS and JavaScript, joined into one file.
- Build: `node tools/build.mjs`, check: `node tools/build.mjs --check` (created by task 1.5).
- Tests: `npm test`, one file: `node --test tests/<name>.test.mjs`.
- Manifest: `orca plugin validate .` (Orca 1.4.317 is installed here).
- Lint and format: none in this repository. Two spaces, no semicolons, single quotes, as in the first file.

## Phases

| Phase | File | Goal | Round | Depends on | Tier |
|---|---|---|---|---|---|
| 1 | phases/PHASE-01-servers-and-models.md | See servers and their models | 1 | none | most capable |
| 2 | phases/PHASE-02-change-models.md | Change models | 2 | 1 | most capable |
| 3 | phases/PHASE-03-ssh-and-this-computer.md | SSH servers and this computer | 3 | 2 | most capable |
| 4 | phases/PHASE-04-ready-to-use.md | Ready to use | 4 | 3 | standard |

One phase per round: the worker's wiring and the page are shared, and each phase builds on the one before.

## File map

| Path or external change | Action | Phase | Verification |
|---|---|---|---|
| `package.json`, `package-lock.json`, `.gitignore` | create | 1 | `npm test` |
| `orca-plugin.json` | create (2.4 and 4.1 add entries) | 1 | `orca plugin validate .` |
| `worker/ollama.mjs` | create | 1 | `node --test tests/ollama.test.mjs` |
| `worker/trust.mjs` | create | 1 | `node --test tests/trust.test.mjs` |
| `worker/servers.mjs` | create | 1 | `node --test tests/servers.test.mjs` |
| `worker/state.mjs`, `worker/main.mjs` | create (phases 2 and 3 add to them) | 1 | `node --test tests/worker.test.mjs` |
| `panel/index.html`, `panel/style.css`, `panel/core.js`, `panel/servers.js`, `panel/models.js`, `panel/start.js` | create (phases 2 and 3 add to them) | 1 | `node --test tests/ui-servers.test.mjs tests/ui-models.test.mjs` |
| `tools/build.mjs`, `panel/ollama.html` (generated) | create | 1 | `node tools/build.mjs --check` |
| `tests/fake-ollama.mjs`, `tests/fake-verify.mjs`, `tests/certificates.mjs`, `tests/fake-orca.mjs`, `tests/page.mjs` | create | 1 | `npm test` |
| `tests/ollama.test.mjs`, `tests/trust.test.mjs`, `tests/servers.test.mjs`, `tests/worker.test.mjs`, `tests/ui-servers.test.mjs`, `tests/ui-models.test.mjs` | create | 1 | `npm test` |
| `worker/operations.mjs`, `panel/operations.js` | create | 2 | `node --test tests/operations.test.mjs tests/ui-operations.test.mjs` |
| `worker/status.mjs` | create | 2 | `node --test tests/status.test.mjs` |
| `tests/operations.test.mjs`, `tests/ui-operations.test.mjs`, `tests/status.test.mjs` | create | 2 | `npm test` |
| `worker/ssh-command.mjs`, `worker/ssh.mjs` | create | 3 | `node --test tests/ssh-command.test.mjs tests/ssh.test.mjs` |
| `worker/local.mjs`, `panel/local.js` | create | 3 | `node --test tests/local.test.mjs` |
| `tests/fake-ssh.mjs`, `tests/sshd.mjs`, `tests/fake-ollama-command.mjs`, `tests/ssh-command.test.mjs`, `tests/ssh.test.mjs`, `tests/local.test.mjs`, `tests/ui-ssh-local.test.mjs` | create | 3 | `npm test` |
| `README.md` | modify | 4 | read against the spec |
| `assets/icon.png`, `assets/cover.png` | create | 4 | `orca plugin validate .` |
| `.github/workflows/test.yml`, `tests/trust-system.mjs`, `tests/manifest.test.mjs` | create | 4 | the workflow on three systems |
| `tests/shots.mjs`, `tests/check-copy.mjs`, `docs/verification.md` | create | 4 | read the images and the record |
| The user's Orca, a Linux and a Windows virtual machine | plugin loaded for a check, with the user's yes | 4 | `docs/verification.md` |

Shared files reserved for the executor: `progress.md`.
Parallel conflicts: none, because every round has one phase.

## Traceability

| Requirement | Tasks |
|---|---|
| R1 | 1.4, 1.5, 4.2 |
| R2 | 1.3, 1.4, 1.5, 2.1, 2.3, 3.1, 3.2 |
| R3 | 1.3, 3.1 |
| R4 | 3.1, 3.2, 4.1, 4.2 |
| R5 | 1.1, 1.4, 1.5, 1.6, 2.2, 3.3 |
| R6 | 1.3, 1.4, 1.5 |
| R7 | 1.3, 1.5 |
| R8 | 1.1, 1.2, 4.1 |
| R9 | 3.3, 4.2 |
| R10 | 3.3, 4.2 |
| R11 | 1.4, 1.6, 2.1, 2.2 |
| R12 | 1.6 |
| R13 | 1.1, 2.1 |
| R14 | 2.1 |
| R15 | 2.1 |
| R16 | 2.1 |
| R17 | 2.4, 4.2 |
| R18 | 2.2 |
| R19 | 2.2 |
| R20 | 1.4, 1.6 |
| R21 | 2.3 |
| R22 | 1.4, 2.4, 3.2 |
| R23 | 2.4, 4.2 |
| R24 | 1.1, 1.6 |
| R25 | 1.5, 1.6, 2.2, 4.2 |

## Scenario exclusions

| ID | Date | Reason | Approval |
|---|---|---|---|

## End-to-end verification

1. `npm test` exits 0 on macOS, Linux and Windows, from the workflow of task 4.1.
2. `node tests/trust-system.mjs` exits 0 on the three machines that GitHub Actions makes for the run, and the tests of the SSH client's effective settings ran there.
3. `orca plugin validate .` exits 0.
4. The plugin runs in Orca on macOS, Linux and Windows and passes the spec's table of checks. Results are in `docs/verification.md`, "pending" where a check was not run.
5. Screenshots beside Git Control were judged by both reviewers (R25-S4).
6. After all tests, no process and no port of theirs is left.

## Risks

- A certificate check on Windows takes 0.9 to 1.6 s (measured) and runs for every new connection -> connections are kept and used again, and requests wait in one queue (P9).
- Real distrust can only be tested on throwaway machines -> the workflow does it, and the stand-in covers it everywhere (tasks 1.2 and 4.1).
- The virtual machines have no Orca, and installing it needs the user's yes -> those checks stay "pending" and the README says so (P12).
- `worker/main.mjs` and the page's files grow over three phases -> each phase brings its own modules, and `main.mjs` only wires them.
- Orca changes its command that opens a panel -> the panel's own tab in the sidebar keeps working (R23-S3).

## Decisions

- P1. One branch and one pull request, phases one after another. Alternatives: a pull request per phase, which leaves half a plugin on `main`. Decided by: Codex, delegated by the user.
- P2. The page keeps one `present` request pending with a time limit of 120 s, apart from `state`, and the worker answers it when it has to know whether the page is still there. Replaces the two requests of the first version, which relied on Orca to end them when the panel closes; Orca 1.4.317 does not. Orca takes 120 messages in 10 s from all pages together (its guide says 200), so the pause between two answers to `state` is 0.4 s times the number of pages. With two pages a pull and a Start right after both were opened need about 100 of them, and the times of R13 and R20-S1 hold: 5 s until the next reading, 1 s for the answer and 0.8 s for the pause. The pages are asked 0.4 s before a reading is due, so their answer takes nothing from it, and 0.2 s are left for the way of the state and of the list. This counts lists of one part each (up to 1,990 models and 498 KiB); each further part is one more message per page. A request waits for the page's word, up to 3 s in a busy window, and its time limit counts from when it goes out, so a silent server can show that much later than R5-S3 says. Each selection of another server needs about 9 more. With more pages, or with two and several selections within 10 s, updates are best effort: Orca can refuse messages, and the page waits as long as `retryAfterMs` says before it sends `state`, `present`, `list`, `model.show` or `ssh.hosts` again. An action is never sent again. The time in which a page that was heard from is not asked again stays 500 ms for any number of pages, because it is how long a request can still go out after closing (R22). A page whose `present` is refused for more than 3 s counts as closed until it is heard again, so with too many windows refreshing pauses, but nothing is sent for a closed panel. Alternatives: a short rhythm at all times, which spends those messages and still lets a request through after closing; a last word of the page, which does not come when Orca ends its process. Decided by: Codex, delegated by the user, approved 2026-12-22.
- P3. Tests use Node's own runner, and the installed Chrome, Chromium or Edge through `puppeteer-core`. Alternatives: a test framework, which adds dependencies. Decided by: Codex, delegated by the user.
- P4. A GitHub Actions workflow runs the tests on three systems. It was not asked for, but gives evidence on every change. Alternatives: only the virtual machines, by hand. Decided by: Codex, delegated by the user.
- P5. A model is loaded with an empty `/api/generate`, and with `/api/embed` and empty input when the server says that it cannot generate. Unloading is an empty `/api/generate` with `keep_alive` 0, which Ollama handles before it looks at what a model can do. Alternatives: guessing from the model's family. Decided by: Codex, delegated by the user.
- P6. Linux: Node checks the chain against the bundle file of the system, read for every connection. macOS and Windows: the system's own program decides, and Node checks the host name. No result is kept and no TLS session is resumed. Alternatives: Node's list of system authorities, which held 9 on macOS and failed for every public site tried, and which Node keeps for as long as it runs; Node's own list, which ignores what the person distrusted. Decided by: Codex, delegated by the user.
- P7. Claude writes the code, and Codex (`gpt-6.3-astra`, high) and Antigravity (`gemini-4-neon-high`) review it. Decided by: user.
- P8. SSH options, on the host's and the jump host's process alike: `ClearAllForwardings=yes`, `StrictHostKeyChecking=yes`, `BatchMode=yes`, `NoHostAuthenticationForLocalhost=no`, `VerifyHostKeyDNS=no`, `UpdateHostKeys=no`, `CheckHostIP=no`, `ControlMaster=no` with `-S none`, `PermitLocalCommand=no`, `ForwardAgent=no`, `ForwardX11=no`, `Tunnel=no`, `RemoteCommand=none`, `AddKeysToAgent=no`, `ConnectionAttempts=1`, `LogLevel=INFO`, `ConnectTimeout=15`; and where `ssh -G` lists them `NoHostAuthenticationForProxyCommand=no`, `GSSAPIKeyExchange=no`, `ForkAfterAuthentication=no`. With a jump host the host's process also gets `ProxyUseFdpass=no`, because the command that replaces `ProxyJump` hands over a stream and not a socket. Both processes run without a controlling terminal and with `SSH_ASKPASS_REQUIRE=never`. `ssh -G` runs twice for a connection. The first call finds out which options this client knows and whether there is a jump host; it has the fixed options, the same `-W` and the same destination. The second one checks the result: it has exactly the arguments of the connection, `ProxyCommand` and the options found included, and the connection starts only when the effective values are the strict ones. Alternatives: only the options the spec names. Decided by: Codex, delegated by the user.
- P9. Short requests to one server run one after another over one kept connection; a pull and a load have their own. A trial in Orca's Node showed that an agent whose connection is handed over later opens one connection per request despite `maxSockets: 1`, so the client has its own queue. With `ssh -W`, several requests used one process on macOS and on Windows, a jump host worked on both, and a lost process ended the open request. When the worker is killed, `ssh` ends by itself: at once where the connection stood, after its `ConnectTimeout` of 15 s where the host, or the host behind a jump host, had not answered (tried on macOS; the tests repeat it on every system), so no program of the plugin has to watch over it. Alternatives: a connection per request, which asks a hardware key for a touch each time. Decided by: agent's call, from trials on 2026-12-21.
- P10. The system's check looks for no revocation online, as Node does not either. Alternatives: an online check, which fails without a network to the authority and slows every connection. Decided by: agent's call.
- P11. `ollama serve` gets the person's `OLLAMA_*` and proxy settings from their login shell, or from the user environment on Windows, and always `OLLAMA_HOST=127.0.0.1:11434`. Alternatives: Orca's own environment, which holds only a part. Decided by: agent's call, from spec R9-S7 and R9-S8.
- P12. Loading the plugin into the user's own Orca, and downloading or installing Orca in the virtual machines, each need the user's own yes. The same holds for starting their real Ollama. Codex's delegation covers specs, plans and code, not access to the user's programs. Decided by: agent's call, from Orca's authoring guide and the user's rules.
- P13. The plugin finds its own key in `orca plugin list --json`: it writes a line with a random id to its own log with `orca.log`, and of the entries whose key ends with `.` and the manifest's `id` it takes the one whose `orca plugin logs <key> --json` has that line, also when there is only one such entry, because Orca keeps a log per installation. The key found is kept until the worker ends. When none or more than one has it, nothing is opened and the command fails with its reason. Alternatives: the first key that ends with the id, or the name of the folder, which both can point to another copy. Two copies of one plugin side by side are real: Git Control is installed twice on this computer. Decided by: agent's call, after both plan reviews.
- P14. The checks inside Orca use a copy of the plugin with an id of its own and stand-ins given to `start`. Alternatives: a hidden test setting in the plugin itself, or tests with the person's own list, tokens and Ollama. Decided by: agent's call, after both plan reviews.
- P15. Every token value gets its own key, and the list names it. Alternatives: one key per server, which loses the old token when a later write fails. Decided by: agent's call, after both plan reviews.

Skill gaps: no installed skill covers how systems trust certificates (task 1.2) or OpenSSH (tasks 3.1 and 3.2). Both reviewers get these tasks with that focus.

## Appendix: questions record

- 2026-12-21 Q: Outline, decisions P1 to P7 and spec revision 2 / Recommended: as drafted / Decision: P2 and P6 replaced, P8 added, the rest accepted (Codex, nine rounds).
- 2026-12-21 Evidence: trial of HTTP over `ssh -W` on macOS and from Windows 11, direct and through a jump host, with an unknown jump host key / Decision: P8 and P9.
- 2026-12-21 Q: What did the first reviewer of revision 2 miss? / Recommended: take over Antigravity's eight findings as revision 3 / Decision: approved (Codex).
- 2026-12-22 Q: What does R4-S9 ask before the first answer? / Recommended: Connecting / Decision: approved as spec revision 4; no task changes (Codex).
- 2026-12-22 Evidence: Orca 1.4.317 keeps the requests of a closed panel until their time limit / Decision: P2 replaced, spec revision 5, tasks 1.4, 1.5 and 2.4 corrected, approved (Codex).
- 2026-12-21 Evidence: `ssh -W` ends normally when the far side closes after its answer, and with exit 255 and "open failed" when nothing listens on the port / Decision: five kinds of end in task 3.2.
- 2026-12-21 Q: Plan review by Codex and Antigravity, 32 findings / Decision: see `reviews/plan-review-1.md`.
- 2026-12-21 Evidence: `ssh -G` prints a `proxyjump` line on macOS (10.6), Linux and Windows (9.5); a `Duplex` made from a process works as a kept connection in Orca's Node only with five socket methods added; `ssh -W` ended at once after its parent was killed in three states and after 13 s in a fourth / Decision: P8, P9 and task 3.2.
- 2026-12-21 Evidence: trial of the certificate check in Orca's Node 24.23 on macOS (0 request bytes after a refusal, addresses with an IP work), and of the Windows chain engine from Node (0.9 to 1.6 s) / Decision: P6, P9 and P10.
- 2026-12-21 Evidence: `security verify-cert`, PowerShell and OpenSSH come with the systems they are used on; the OpenSSH of the Linux and Windows test machines refuses the option `NoHostAuthenticationForProxyCommand` / Decision: options are asked for with `ssh -G` first.
