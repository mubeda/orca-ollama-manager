# What was seen where

One line per check, with the system, the versions, the date and how it was seen. "Pending" means that nobody has seen it work there yet, and says why. The README has the short form.

## Automated tests

| System | Result | How |
|---|---|---|
| macOS 27.3, Node 26.15, Chrome 159, OpenSSH 10.6 | 2026-12-22: all pass, 1 left out because it is for another system | `npm test` |
| Linux | Pending: `npm test` runs with the first push | All tests without a browser passed on 2026-12-22 on a virtual machine with Node 26.13 and OpenSSH 10.6 |
| Windows | Pending: `npm test` runs with the first push | On 2026-12-22 the tests without a browser ran on a virtual machine with Windows 11, Node 26.12 and OpenSSH 9.5. Those that need `openssl` could not run there. Of the SSH tests, different ones ran out of time in each run while the machine was very busy, and passed when they ran alone, so the run on GitHub decides |

## Trust in certificates, changed for real

| System | Result |
|---|---|
| macOS, Linux and Windows | Pending: `tests/trust-system.mjs` runs only on the machines that GitHub makes for one run, so with the first push |

## The system's own SSH client keeps to the plugin's rules

The client is asked for its settings under a configuration that says the opposite of each, for the host and for a jump host.

| System | Result |
|---|---|
| macOS, OpenSSH 10.6 | 2026-12-22: passes |
| Linux, OpenSSH 10.6 | 2026-12-22: passes on a virtual machine. OpenSSH 9.6 is pending until the first push |
| Windows 11, OpenSSH 9.5 | 2026-12-22: passes on a virtual machine |

## In Orca

These use a copy of the plugin with an id of its own, whose Ollama, `ollama` program and SSH settings are made up (`node tests/check-copy.mjs --serve`). The whole chain was tried on 2026-12-22 on macOS outside Orca's window, with the Node that comes with Orca 1.4.317: start, stop, a server over a real `sshd`, and a pull that ended with one notification after the panel had closed.

| Check | macOS | Linux | Windows |
|---|---|---|---|
| The panel is drawn, opens from the status bar, and a token is kept after a restart of the plugin | Pending: needs the owner's yes to load it into their Orca | Pending: Orca is not installed there | Pending: Orca is not installed there |
| A real SSH host | Pending, as above | Pending, as above | Pending, as above |
| Start and Stop with a stand-in `ollama` | Pending, as above | Pending, as above | Pending, as above |
| Start with the real Ollama | Pending: needs the owner's yes, because Ollama removes parts of old downloads when it starts | Not planned | Not planned |

## The look beside Git Control

2026-12-22: filled, empty, loading, error and confirmation, at 280 and 400 pixels, in both themes (`node tests/shots.mjs`). Codex `gpt-6.3-astra` and Antigravity `gemini-4-neon-high` judged the 20 pictures separately. Both found differences in the first rounds and none in the last.
