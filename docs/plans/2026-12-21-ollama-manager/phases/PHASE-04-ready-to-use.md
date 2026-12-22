# Phase 4: Ready to use

- Goal: anyone can install the plugin from its repository and read what it does, its tests run on three systems on every change, and it was seen working inside Orca on each of them.
- Round: 4
- Depends on: 3
- Owns: `README.md`, `assets/`, `.github/workflows/test.yml`, `tests/trust-system.mjs`, `tests/manifest.test.mjs`, `tests/shots.mjs`, `tests/check-copy.mjs`, `docs/verification.md`
- Must not touch: the person's own Orca plugins, projects, SSH configuration, trust settings and Ollama models
- Skills: ponytail (one workflow, one README)
- Read first: `docs/plans/2026-12-21-ollama-manager/plan.md`, section End-to-end verification
- Checkpoint: the workflow is green on three systems, and `docs/verification.md` has a dated result or "pending" for every cell of the spec's table

## Tasks

### Task 4.1: README, images and tests on three systems

- Satisfies: R4, R8
- Scenarios: R8-S3, R8-S5, R8-S7
- Depends on: 3.3
- Files: modify `README.md`, `orca-plugin.json`; create `assets/icon.png`, `assets/cover.png`, `.github/workflows/test.yml`, `tests/trust-system.mjs`; test `tests/manifest.test.mjs`
- Interfaces: consumes `createTlsAgent`, `makeAuthority`; produces `tests/trust-system.mjs`, which refuses to run unless `GITHUB_ACTIONS` is `true` and `RUNNER_ENVIRONMENT` is `github-hosted`, because it changes what the computer trusts
- Skills: humanizer (keeps the README plain and free of filler)
- Read first: Orca authoring guide, sections 3 and 4 (validation and what a listing needs); spec, Verification, "R8 on each system"
- Tier: standard
- TDD: red-green
- Done when: `npm test` exits 0, `orca plugin validate .` exits 0, and the workflow file passes `node --test tests/manifest.test.mjs`

Steps

1. [ ] Write the failing test `tests/manifest.test.mjs`: every file the manifest names exists, `icon` is a square PNG of at least 128 pixels and at most 256 KB, `cover` has a path and an `alt` text, `tests/trust-system.mjs` changes nothing and exits 1 without the two variables of a GitHub machine, the capabilities are exactly the four of the spec, the workflow runs on `macos-latest`, `ubuntu-24.04` and `windows-latest`, no action is used without a full commit hash, and the workflow's permissions are `contents: read`.
2. [ ] Run `node --test tests/manifest.test.mjs`. Expected: FAIL, because the workflow and the images do not exist.
3. [ ] Write `tests/trust-system.mjs`. Its servers answer on `127.0.0.1`, and the names it uses are given to the client through a `lookup` of its own. Every refusal must have kind `certificate` and 0 bytes of application data received; any other error fails the script. In this order: an authority of its own is refused, then added to the system's trust and accepted; on macOS a second one is trusted for `localhost` only, accepted there and refused for `other.test`; the first one is marked as not trusted while the same agent lives, its open connection is closed, and the next connection is refused; on Windows server authentication is taken away from a trusted authority, which is then refused; the root of `letsencrypt.org`, which must be accepted before, is marked as not trusted, and the site is refused although Node's own list has that root. On macOS `security authorizationdb write com.apple.trust-settings.admin allow` comes first. Each change is read back, and the script fails when it did not take effect.
4. [ ] Write `.github/workflows/test.yml`: on each system `npm ci`, `npm test`, then `node tests/trust-system.mjs`. The tests of task 3.1 with the system's real `ssh -G` belong to `npm test` on all three, and the job fails when one of them says "not executed" for a missing `ssh`. `ubuntu-24.04` comes with OpenSSH 9.6; the job prints `ssh -V` and fails when it is another minor version, so that the older parser stays covered.
5. [ ] Draw `assets/icon.png` and `assets/cover.png` for this plugin, without Ollama's or Orca's logo.
6. [ ] Run `node --test tests/manifest.test.mjs`. Expected: PASS. Run `orca plugin validate .`. Expected: exit 0.
7. [ ] Write `README.md`: what it does, how to install it, adding each kind of server, what it never does, where tokens are kept, known limits (one jump host, a token only over `https`, no Start for a Linux service), how to run the tests, and what was checked on which system, "pending" where it was not.
8. [ ] Run `npm test`. Expected: exit 0 with every test passing.

### Task 4.2: Seen working in Orca on three systems

- Satisfies: R1, R4, R9, R10, R17, R23, R25
- Scenarios: R25-S4
- Depends on: 4.1
- Files: create `tests/shots.mjs`, `tests/check-copy.mjs`, `docs/verification.md`; modify `README.md`, and `panel/style.css` with `panel/ollama.html` (generated) where step 2 shows a difference
- Interfaces: consumes `openPage`; produces `docs/verification.md`, one line per check with system, versions, date, result and how it was seen
- Skills: mstack-web-ui (judges the panel's look beside Git Control's); webapp-testing (drives the panel and takes the screenshots)
- Read first: spec, Verification, the table of checks per system; `plan.md` › Decisions P12 (what needs the user's own yes)
- Tier: most capable
- TDD: exempt (runs checks and records results, adds no behavior)
- Done when: observable in `docs/verification.md`: every cell of the spec's table has a dated result, or "pending" with the reason

Steps

1. [ ] Write `tests/shots.mjs`: screenshots of filled, empty, loading, error and confirmation states at 280 and 400 pixels, light and dark, each beside Git Control's own `panel/sidebar.html` at the same width and theme in the nearest state, drawn with made-up data the way its `tests/sidebar.mjs` does and read from `../orca-git-extension` without changing it, saved to `tests/out/`, which is not committed. Run `node tests/shots.mjs`. Expected: exit 0 and 20 images.
2. [ ] Give the images to both reviewers with R25-S4 as the only question. Fix what they show to be different, and record both answers.
3. [ ] Before anything is installed or approved, ask the user for each of these, and go on with the rest when one is refused: loading a copy of the plugin for this check, and the plugin itself, into their own Orca with its four capabilities, starting their real Ollama once (when it starts, Ollama itself removes parts of old downloads that no model uses), downloading Orca 1.4.317 into the Linux and the Windows virtual machine, and installing it there.
4. [ ] Write `tests/check-copy.mjs`: it makes a copy of the plugin in `tests/out/check-plugin` with the id `ollama-manager-check`, so that Orca gives it storage and secrets of its own, and with a `main` that calls the same `start` with `deps.local` (the stand-in `ollama` command as the only one found), `deps.localUrl` (a free port) and `deps.sshConfigFile` (an SSH configuration of the test). Run `node tests/check-copy.mjs`. Expected: exit 0 and a folder that passes `orca plugin validate`. macOS, with the user's yes: load the copy, take the panel with `orca plugin shot`, open it from the status bar, save a server with a test token and see it after a restart of the plugin, reach a stand-in Ollama over a real `sshd`, start and stop the stand-in `ollama` command, and end a pull from the stand-in with the panel closed and see one notification. Then load the plugin itself once, see the panel and, with that yes, start the real Ollama when none is running. Nothing is pulled into, loaded in or deleted from the person's Ollama.
5. [ ] Linux and Windows, with the user's yes: the same with the copy, without the real Ollama.
6. [ ] Remove the test servers and the test token again, unload the copy, unload the plugin from the user's Orca unless they want to keep it, and end every process that was started, by its id.
7. [ ] Write `docs/verification.md` and bring the README's table up to date. Run `npm test`. Expected: exit 0.
