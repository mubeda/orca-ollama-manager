# Ollama Manager for Orca

An [Orca](https://orca.dev) plugin that manages Ollama servers from the sidebar: the one on this computer, others in your network, and those you reach over HTTPS or SSH.

![The Ollama panel in Orca's sidebar with three servers, a download in progress and a model in memory](assets/cover.png)

This is an independent project. It is not made or endorsed by Ollama or Orca.

## What it does

- Shows each server with its state and version. When one cannot be used, the panel gives the reason and the next step.
- Lists the installed models with size, quantization and details, and lets you search, pull, update and delete them.
- Shows what is in memory and how much of it is on the GPU. You can load a model for 5 minutes, 30 minutes, an hour or until you unload it.
- Lets you chat with an installed model of the selected server, on this computer or on another one.
- Keeps a pull running while the panel is closed and tells you when it ends. If Orca quits during a pull, the panel offers to resume it.
- Starts Ollama on this computer, and stops it again if the panel started it with the `ollama` command.

You need Orca 1.4.291 or later and Ollama 0.5.0 or later.

## Install

```bash
orca plugin install mubeda/orca-ollama-manager
```

On Linux, type `orca-ide` instead of `orca`, which is often the desktop's screen reader. If your terminal does not know the command, see [Orca's page about it](https://orca.dev/docs/cli/overview).

Orca shows what the plugin may do and asks you to approve it. The plugin runs its own code with your user account's access to the computer. It asks for four things: showing notifications, and keeping its own data, secrets and settings.

Open the panel from its tab in the right sidebar. With a project open, the Ollama item in the status bar and the command "Ollama: Open the panel" do the same.

## Add a server

This computer is always in the list, at `http://127.0.0.1:11434`. For any other server choose **Add server**.

| Server | What you enter | When to use it |
|---|---|---|
| Address | `http://gpu-box:11434` | Ollama listens in your network |
| Address with a token | `https://ollama.example.com` and an access token | A proxy in front of Ollama asks for a bearer token |
| SSH | `alice@gpu-box` and Ollama's port on that computer | Ollama listens only on `127.0.0.1` there |

**Test connection** checks what stands in the form and saves nothing.

**Connected in Orca** lists the SSH hosts that Orca is connected to, when your SSH settings hold a host of the same name. **Add** opens the form with that host filled in. Orca gives the plugin only the name, so your SSH settings decide which machine it is. Listing a host and opening its form connect to nothing; that happens when you choose **Save server** or **Test connection**. A server that you already have can still go through such a host, when your SSH settings name it as its jump host.

An SSH server uses the `ssh` command of your system and your own `~/.ssh/config`. The plugin never answers a question from `ssh`, so the host key must be known and the login must work with a key or an agent. If it does not, the panel shows the command to run once in a terminal.

## Chat with a model

Select a server and choose **Chat**, or choose **Chat** in the menu of a model. Return sends the message, and Shift and Return starts a new line. **Stop** or Escape ends an answer and keeps what has arrived. **Regenerate** asks the selected model for the last answer again.

- Each server has one conversation, which every window of Orca shows. It is kept in the plugin's memory only. **New chat** discards it, and so do quitting Orca, restarting the plugin, removing the server, and changing its address, SSH host, port or token.
- An answer goes on while the panel is closed, and is there when you open it again.
- Every message sends the whole conversation to the server. Over plain `http` to another computer it is not encrypted, and the chat says so. A model marked **Remote** passes it on to a server outside, and the chat says that, too.
- A message loads the model if it is not in memory. How long it stays there is the server's own setting.
- What a reasoning model thinks is not shown.
- Links in an answer open only when you click them or press Return on them, and Orca asks before it opens a host for the first time. Pictures and HTML in an answer are shown as text.

A model cannot be deleted or unloaded while it answers.

## What it never does

- Send a token to another address than the one you entered it for, or over plain `http`.
- Follow a redirect, or skip a certificate check. Certificates are checked by your operating system, so a private authority works if your computer trusts it.
- Accept an unknown SSH host key or ask for an SSH password.
- Open a port on this computer. Each SSH connection carries its data through the input and output of one `ssh` process.
- Contact a server while the panel is closed and no pull, load or answer is running.
- Write a conversation to the disk, to Orca's storage or to a log.
- Stop an Ollama that it did not start. It tells you where to stop it instead.

## Where tokens are kept

Orca keeps them in the key store of your operating system. On a Linux session without a key store the plugin refuses to save a token, and servers without one still work. A saved token is never shown again; you can replace or remove it.

## Known limits

- The chat sends text only, with no pictures, files, system prompt or model settings.
- An answer ends at 256 KB, and a conversation at 2 MB. Start a new chat then.
- An SSH server can be reached through one jump host, not through several.
- A host that Orca is connected to is offered only when your SSH settings hold its name, without a user or a port. Any other one, and a paired Orca server, is added with **Add server**.
- The offered hosts are those of the last time the panel was opened or **Refresh** was used.
- A token needs an `https` address.
- When Ollama is a systemd service on Linux, the panel shows the command that starts or stops it and does not run it.
- The panel looks for this computer's Ollama at `127.0.0.1:11434` only. An `ollama serve` that it starts listens there, whatever `OLLAMA_HOST` says. The Ollama app keeps its own settings, so one that is set to listen in your network still does.
- After Orca was started again, the panel can no longer stop an Ollama that it started before. It shows the command that does.

## Development

You need Node 24 or later, `openssl`, and Google Chrome, Chromium or Microsoft Edge. On macOS the tests also use `lsof`, on Linux `ss`. Where `sshd` is installed, the SSH tests start one of their own; elsewhere they skip that part.

```bash
npm ci
npm test
```

The panel is one HTML file, `panel/ollama.html`. `npm run build` makes it from the other files in `panel/`, and `npm test` stops if you forgot to.

The tests use stand-ins for Ollama and `ssh`. They never start your Ollama, change its models or read your SSH configuration.

`tests/trust-system.mjs` adds and removes trusted certificate authorities for real, so it runs only on GitHub's own machines and refuses to run anywhere else.

## What was checked where

| Check | macOS | Linux | Windows |
|---|---|---|---|
| Automated tests | yes | yes | yes |
| Certificates trusted and distrusted on the real system | yes | yes | yes |
| The system's own SSH client keeps to the plugin's rules | yes | yes | yes |
| The plugin in Orca | pending: drawn and token storage yes, opened from the status bar by a press through the accessibility interface, not yet by a mouse click | yes | yes |
| A real SSH host, from the plugin in Orca | yes | yes | pending: no SSH server there |
| A host that Orca is connected to is offered, from the plugin in Orca | pending: offered yes, form opened filled in, the saved host seen Running with its models; the press on Save itself was not seen | not planned | not planned |
| Start and Stop with a stand-in `ollama`, from the plugin in Orca | yes | yes | yes |
| Start with the real Ollama | yes | not planned | not planned |
| Chat, with a stand-in for Ollama, in Chrome | yes | pending | pending |
| Chat, with a stand-in for Ollama, from the plugin in Orca | pending | pending: seen working when a program pressed the buttons, not yet by hand, and Copy not confirmed | pending |
| Chat, with a real Ollama | pending | pending | pending |

"Pending" means that nobody has seen it work there yet. [docs/verification.md](docs/verification.md) has the versions, the dates and the reasons.

## License

[Apache License 2.0](LICENSE)
