# Phase 3: SSH servers and this computer

- Goal: a person manages an Ollama that listens only on its own machine over the SSH access they have, and starts and stops Ollama on this computer.
- Round: 3
- Depends on: 2
- Owns: `worker/ssh-command.mjs`, `worker/ssh.mjs`, `worker/local.mjs`, `panel/local.js`, `tests/fake-ssh.mjs`, `tests/sshd.mjs`, `tests/fake-ollama-command.mjs`, `tests/ssh-command.test.mjs`, `tests/ssh.test.mjs`, `tests/local.test.mjs`, `tests/ui-ssh-local.test.mjs`
- Must not touch: `docs/specs/`, the person's own `~/.ssh`, any Ollama that is really installed
- Skills: ponytail (one SSH process per connection, no tunnel manager)
- Read first: `docs/plans/2026-12-21-ollama-manager/plan.md` (decisions P5, P8, P9, P11); `worker/ollama.mjs` and `worker/state.mjs` (this phase plugs into them)
- Checkpoint: `npm test` exits 0 on macOS, and `ps` shows no `ssh` of the tests afterwards

## Tasks

### Task 3.1: SSH command that nothing can loosen

- Satisfies: R2, R3, R4
- Scenarios: R2-S4, R2-S10, R3-S2, R4-S3, R4-S4, R4-S14, R4-S18, R4-S19
- Depends on: 2.4
- Files: create `worker/ssh-command.mjs`, `tests/fake-ssh.mjs`, `tests/sshd.mjs`; test `tests/ssh-command.test.mjs`
- Interfaces: consumes the SSH record of `parseServer`; produces, from `worker/ssh-command.mjs`:
  - `STRICT`: the options of decision P8, each as `Name=value`, and `WHERE_KNOWN`: those passed only when `ssh -G` lists them
  - `sshProgram({ platform, env })`: `%SystemRoot%\System32\OpenSSH\ssh.exe` on Windows when it exists, else `ssh`
  - `sshArguments({ server, program, configFile, run })` returns `{ args, host, hop }`, or throws `OllamaError` of kind `ssh`
  - `explain(stderr, { host, hop })` returns `{ reason, command }`, `command` being the one to run in a terminal
  - `hostSuggestions({ home })` returns host names from the SSH configuration and its `Include` files
  - from `tests/sshd.mjs`: `startSshd()` returns `null` where the system has no `sshd`, else `{ port, key, knownHosts, close }`
- Skills: ponytail (a pure function that builds arguments, tested apart from processes)
- Read first: `man ssh` and `man ssh_config` on this computer (`-W`, `ProxyCommand`, `ProxyJump`, `-G`); spec R4 and its constraints on host keys and jump hosts
- Tier: most capable
- TDD: red-green
- Done when: `node --test tests/ssh-command.test.mjs` exits 0 with every test passing

Steps

1. [ ] Write `tests/fake-ssh.mjs`, a Node script that plays `ssh`: for `-G` it prints a configuration given by the test, for `-W` it connects its input and output to a local port, and it can refuse with OpenSSH's texts for an unknown key, a changed key and a refused login. It records its arguments, whether it has a controlling terminal, and `SSH_ASKPASS_REQUIRE`. Write `tests/sshd.mjs`: a `sshd` of the test's own on `127.0.0.1` with a free port, its own keys and configuration, ended by its process id.
2. [ ] Write the failing tests for arguments in `tests/ssh-command.test.mjs`: every option of `STRICT` is on the command line of the host and of the jump host; with a jump host the host's command also has `ProxyUseFdpass=no`, and its effective value is `no` when the configuration says `yes`, while a person's own `ProxyCommand` keeps their value; options of `WHERE_KNOWN` only when `ssh -G` lists them; the first `-G` call has the fixed options, the `-W` and the destination of the connection, the second one exactly its arguments, and when an effective value is not the strict one no connection starts; `alice@gpu-box:2222` gives `-l alice -p 2222 -- gpu-box`; a host that starts with `-` never reaches a process.
3. [ ] Add the failing tests for jump hosts: one jump host gives a `ProxyCommand` with the program, every path and `[%h]:%p` in double quotes, and no `ProxyJump` option, also on Windows with a program and an identity file whose paths have `\` and spaces; two jump hosts, a jump host with its own jump host, and either of them set only under `Match sessiontype none` are refused with "only one jump host is supported" and no connection starts; a `ProxyCommand` of the person's own stays as it is.
4. [ ] Add the failing tests with the system's real `ssh -G`: a configuration sets the opposite of each option in P8, for host and jump host, and the effective value is still the strict one.
5. [ ] Add the failing tests with a real `sshd`, where `startSshd()` gives one: HTTP through `-W` works; through a jump host it works under `SHELL=/bin/sh` and, where installed, `/bin/zsh`; an unknown and a changed key are refused under `StrictHostKeyChecking accept-new`, `NoHostAuthenticationForLocalhost yes`, `VerifyHostKeyDNS yes` and `CheckHostIP yes`, for the host and for the jump host, and the known hosts file keeps its bytes; a login that needs a password ends within 20 s without a question; a `LocalForward` on a port in use and a shared connection in the configuration change nothing.
6. [ ] Add the failing tests for texts: an unknown key, a changed key, a refused login and an unreachable host each give a reason that names the host, or the jump host when it failed, and the command for a terminal with only checked characters. Suggestions list the names of `Host` lines without patterns, follow `Include`, and start no process.
7. [ ] Run `node --test tests/ssh-command.test.mjs`. Expected: FAIL, because `worker/ssh-command.mjs` does not exist.
8. [ ] Implement `worker/ssh-command.mjs`. The jump host is read from the `proxyjump` line of `ssh -G`. Inside `ProxyCommand` every `%` in a path, a host or a user is written `%%`. A value with a character that is read inside double quotes is refused with its reason: `"`, `$`, a backquote, `\` and `!` on macOS and Linux, `"` and a `\` at the end on Windows.
9. [ ] Run `node --test tests/ssh-command.test.mjs`. Expected: PASS. A test that needs a missing `sshd` says "not executed: no sshd on this system" in its name line.
10. [ ] Prove the tests can fail: leave `StrictHostKeyChecking` off the jump host's command, then run `node --test tests/ssh-command.test.mjs`. Expected: FAIL in the tests for the jump host. Restore the code and run it again. Expected: PASS.

### Task 3.2: SSH servers in the panel

- Satisfies: R2, R4, R22
- Scenarios: R2-S2, R4-S1, R4-S5, R4-S6, R4-S8, R4-S9, R4-S11, R4-S12, R4-S13, R4-S15, R4-S16, R4-S17, R4-S20, R4-S21, R4-S22, R4-S23, R22-S1
- Depends on: 3.1
- Files: create `worker/ssh.mjs`; modify `worker/main.mjs`, `worker/state.mjs`, `worker/operations.mjs`, `panel/core.js`, `panel/servers.js`, `panel/ollama.html` (generated); test `tests/ssh.test.mjs`, `tests/ui-ssh-local.test.mjs`
- Interfaces: consumes `sshArguments`, `explain`, `createClient`; produces, from `worker/ssh.mjs`: `createSshConnection({ server, program, configFile, idleMs, onEnd })` returns `{ agent(), use(), connected(), close() }`, where `agent(role)` gives an agent that starts one process for its one connection, `use()` returns a release function, and `onEnd({ how, role, left })` is told whose process ended, how many are left, and how: `closed` (by the other side, after a complete answer), `refused` (SSH works, nothing listens on the port), `lost`, `failed` (no SSH connection) or `ended` (by the plugin); `connect(server)` of task 1.4 accepts `kind: 'ssh'`; page requests `connect { serverId, dest }` and `ssh.hosts {}`
- Skills: ponytail (Node's http agent does the pooling); mstack-web-ui (designs Not connected with its reason and command)
- Read first: `plan.md` › Decisions P9 (what the trials showed about the agent and lost processes)
- Tier: most capable
- TDD: red-green
- Done when: `node tools/build.mjs --check && node --test tests/ssh.test.mjs tests/ui-ssh-local.test.mjs` exits 0 with every test passing

Steps

1. [ ] Write the failing tests for connections in `tests/ssh.test.mjs`, with the stand-in on every system and with the real `ssh` and `sshd` where there is one: an Ollama that listens on `127.0.0.1` only gives its models; ten short requests use one process; a pull and a load use a process each; none of these processes and the worker listen on any port; every process is started without a controlling terminal and with `SSH_ASKPASS_REQUIRE=never`; 60 s after the last use (short in the test) no process is left, a jump host's included; when the worker is killed with SIGKILL, none is left after 5 s where the connection stood, idle, during a silent request or during a pull, and none after 20 s where the SSH host, the jump host, or the SSH host behind a jump host that answers had not answered yet, a jump host's process included; `deactivate` ends all of them within 2 s.
2. [ ] Add the failing tests for lost connections: the only process ends, pending requests end within 2 s and the server is Not connected; the refresh process ends during a pull and during a load, the operation goes on, the server stays Running, its lists are out of date and no new process starts until Refresh, Connect, a new selection, an opened panel or an action there; the pull's process ends and only the pull is Interrupted with Resume, the load's process ends and only the load is Failed, and the server stays Running; a pull that is done after the refresh process was lost reads the list over its own connection; over the shared connection when only its own has closed; when neither is open, or its own closes after it was looked at and before the request, or closes before the answer, the pull is still Done, the list stays out of date, an update says that the change could not be verified, and no process starts; once the last process has ended with its operation, also after Cancel, a failure or a loaded model, the server is Not connected and the operation keeps its own result; Cancel and the idle end report nothing as lost; an answer from the lost connection that arrives after a new connection changes nothing.
3. [ ] Add the failing tests for ends that are no loss: nothing listens on the Ollama port, the server shows Not answering, says that SSH works, and starts no second process by itself; an SSH host that forbids forwarding, and a jump host that cannot reach the SSH host, are no such case: both read Not connected with their own reason; the other side closes after each answer, a Running server keeps its state, a refresh starts one process for each connection its requests need and never two at once, and a pull that is done there, with no connection open and none lost, reads the list over a new one; A server that shows Not Ollama or Sign-in needed keeps its state and starts none. Add the failing tests for when it connects: with two SSH servers and This computer selected, opening the panel starts no process and both read Not connected; a failed connection stays Not connected and is not tried again by itself; a server with a running pull that is not selected shows Running when the panel opens; Test connection and Save start one, the suggestions none; with the panel closed and nothing running there is no process and no request.
4. [ ] Run `node --test tests/ssh.test.mjs`. Expected: FAIL, because `worker/ssh.mjs` does not exist.
5. [ ] Implement `worker/ssh.mjs`: `createConnection` of a Node http agent starts the process and returns its input and output as one stream, `Duplex.from({ readable, writable })` with `setKeepAlive`, `setNoDelay`, `setTimeout`, `ref` and `unref` that do nothing and return it, because the agent calls them when it keeps and reuses a connection; the end of the process destroys the stream with its reason, and a destroyed stream ends the process. `refused` is `open failed: connect failed` without a message that the SSH connection itself closed (`Connection closed by`, `kex_exchange_identification`, `banner exchange`); `administratively prohibited` is `failed`. On macOS and Linux the process leads its own group and the whole group is ended; on Windows `taskkill` ends the tree. Wire it into `connect`, `state` and `operations`: `state` keeps for each SSH server whether its refresh connection was lost, until a new one is open; only then the pull calls `seal()` at `success`, so its last read opens no connection.
6. [ ] Run `node --test tests/ssh.test.mjs`. Expected: PASS.
7. [ ] Commit and review the worker's part (steps 1 to 6) before this step. Write the failing page tests in `tests/ui-ssh-local.test.mjs`: the form for an SSH server suggests hosts and takes `alice@gpu-box:2222` with the Ollama port in its own field; Not connected shows the reason, the command with Copy, and Connect.
8. [ ] Run `node --test tests/ui-ssh-local.test.mjs`. Expected: FAIL, because the form has no SSH part.
9. [ ] Implement the page part. Run `node tools/build.mjs && node --test tests/ui-ssh-local.test.mjs`. Expected: PASS.
10. [ ] Prove the tests can fail: treat every end of a process as a loss, then run `node --test tests/ssh.test.mjs`. Expected: FAIL in the tests for a lost pull connection and for a closed one. Restore the code and run it again. Expected: PASS.

### Task 3.3: Start and stop Ollama on this computer

- Satisfies: R5, R9, R10
- Scenarios: R9-S1, R9-S2, R9-S3, R9-S4, R9-S5, R9-S6, R9-S7, R9-S8, R10-S1, R10-S2, R10-S3
- Depends on: 3.2
- Files: create `worker/local.mjs`, `panel/local.js`, `tests/fake-ollama-command.mjs`; modify `worker/main.mjs`, `worker/state.mjs`, `panel/core.js`, `panel/style.css`, `panel/ollama.html` (generated); test `tests/local.test.mjs`, `tests/ui-ssh-local.test.mjs`
- Interfaces: consumes the state of `local`; produces, from `worker/local.mjs`: `createLocal({ platform, env, home, exists, run, spawn, answers, timings, localUrl })` returns `{ detect(), start(), stop(), canStop(), note() }`, `detect()` giving `{ app, command, service }`; page requests `local.start {}` and `local.stop {}`; the state of This computer gains `start`, `stop`, `stopHint` and `serviceCommand`
- Skills: ponytail (one place per system, no service manager); mstack-diagnose (finds why a started server does not come up)
- Read first: Ollama FAQ, "How do I configure Ollama server" (settings per system); Ollama Linux guide (the service); `plan.md` › Decisions P11
- Tier: standard
- TDD: red-green
- Done when: `node tools/build.mjs --check && node --test tests/local.test.mjs tests/ui-ssh-local.test.mjs` exits 0 with every test passing

Steps

1. [ ] Write `tests/fake-ollama-command.mjs`, a Node script that plays `ollama serve`: it prints its `OLLAMA_*` settings, answers like Ollama on the address it was given, or exits at once with a message.
2. [ ] Write the failing tests in `tests/local.test.mjs` with `platform`, `env`, `home` and `exists` given by the test: the app is found in `/Applications` and `~/Applications` on macOS and in `%LOCALAPPDATA%\Programs\Ollama` on Windows, and Start opens it; with the command only, Start runs `ollama serve`, the server answers, and it is still alive after the worker ended; an exit at once and 30 s without an answer (short in the test) say that it did not start, with the last lines printed; nothing found and nothing answering gives Not installed with the download address and no Start; nothing found but answering gives Running.
3. [ ] Add the failing tests for settings and the service: a systemd unit in `/etc/systemd/system`, `/usr/lib/systemd/system` or `/lib/systemd/system` gives Not running with `sudo systemctl start ollama` to copy and no Start; `OLLAMA_MODELS` from the person's login shell, or from their Windows user environment, reaches the command; `OLLAMA_HOST` of `0.0.0.0` or another port is replaced by `127.0.0.1:11434` and the panel says so; a login shell that hangs is ended after 5 s and Start goes on without its settings, saying so.
4. [ ] Add the failing tests for Stop: it ends the started process and its children and gives Not running; it is not offered for a server found running, for the app, for the service, or after the worker started again, and the panel says where to stop each; `local.stop` sent anyway is refused; the confirmation names a running pull or load.
5. [ ] Run `node --test tests/local.test.mjs`. Expected: FAIL, because `worker/local.mjs` does not exist.
6. [ ] Implement `worker/local.mjs`. The command runs in its own process group with its output in a file inside a folder made with `mkdtemp`, readable by the person only, so it does not end with the worker. From the login shell only `OLLAMA_*`, `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` and their lower-case forms are taken.
7. [ ] Run `node --test tests/local.test.mjs`. Expected: PASS.
8. [ ] Write the failing page tests in `tests/ui-ssh-local.test.mjs` for Start, Stop with its confirmation, the service command with Copy, and Not installed. Run `node --test tests/ui-ssh-local.test.mjs`. Expected: FAIL, because the page has none of them.
9. [ ] Implement `panel/local.js`. Run `node tools/build.mjs && node --test tests/ui-ssh-local.test.mjs`. Expected: PASS.
10. [ ] Run `npm test`. Expected: exit 0, every test of phases 1 to 3 passes.
11. [ ] Prove the tests can fail: offer Stop whenever the server runs, then run `node --test tests/local.test.mjs`. Expected: FAIL in the test for a server found running. Restore the code and run it again. Expected: PASS.
