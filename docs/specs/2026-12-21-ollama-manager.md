# Ollama Manager for Orca

Status: Approved 2026-12-22 (revision 5, by Codex `gpt-6.3-astra`, approvals delegated by the user)
Size: full    Mode: quick    Type: feature
Source: conversation 2026-12-21 (a new Orca plugin to control local and remote Ollama servers, using the Git Control plugin and File-Burrito as examples)
Scenario format: v1
Revision: 5

## Problem

People who run Ollama on their own computer and on other machines manage each server separately, with `ollama` commands in a terminal or an SSH session per machine. Orca, where they work, shows nothing about those servers. Ollama listens only on the machine it runs on by default (Ollama FAQ, "How can I expose Ollama on my network?"), so a tool that connects by address alone cannot reach most remote installations.

## Goals

1. A person sees every Ollama server they use, on this computer and on other machines, and its state, in one place inside Orca.
2. A person installs, updates, deletes, loads and unloads models on any of those servers without a terminal.
3. A person manages an Ollama that listens only on its own machine, over the SSH access they already have, without changing that machine's Ollama configuration.
4. A person can close the view, switch servers or restart Orca without losing track of a download.

## Non-goals

- Chat with a model. It needs its own decisions on conversations, streaming and privacy, and gets its own spec after this one.
- A full editor tab. Orca opens a tab only for a file inside a project, and managing servers must not write into the person's projects.
- Copying, renaming, creating and publishing models, and Ollama cloud accounts. The request is about controlling servers.
- Installing or updating Ollama, and any change to a remote machine other than through Ollama's HTTP interface. That is system administration of another machine.
- Basic sign-in, custom headers and private certificate settings. A bearer token covers the common proxy, and SSH covers the rest.
- Languages other than English, and a phone layout. Texts are kept in one place so languages can follow.
- Anti-goals. The version has failed, even if everything else works, if it deletes a model other than the one confirmed, acts on another server than the one shown, sends a token anywhere but its own server, or reports a download as finished when it is not.

## Users and scenarios

1. As a developer with Ollama on a GPU machine I reach over SSH, I want to pull and unload models there from Orca, so that I do not keep a second terminal for it.
2. As a developer with Ollama on this computer, I want to see which models are installed and in memory, so that I can free disk and memory.
3. As a member of a team whose Ollama sits behind a proxy with a token, I want to add it once, so that I can use it like my own.
4. As anyone downloading a large model, I want to keep working and be told when it ends.

## Terms

- **Server**: one Ollama the plugin knows. "This computer", an address server or an SSH server.
- **Panel**: the plugin's page in Orca's right sidebar.
- **Open and closed**: the panel is open while at least one Orca window shows it in the sidebar. Orca closes its page in a window when another sidebar tab is picked there or the sidebar is hidden, and the panel counts as closed from the moment no window shows it. The selected server is the same in every window. Opening the panel means showing it in any window.
- **Operation**: a pull or a load that the plugin runs on one server. It is running, or it has ended as Done, Failed, Cancelled or Interrupted.
- **Destination**: where a server entry points: scheme, host, port and path of an address, or SSH host and Ollama port. Every change starts a new destination, also a change back to an earlier one. Every action that waits and every answer belongs to one server and one destination, and is dropped when that destination is no longer current.
- **This computer**: the machine the Orca desktop app runs on, also while the focused project is on SSH or in WSL.

## Requirements

### R1. Server list  [Must]
The panel SHALL list This computer, at `http://127.0.0.1:11434`, and every added server, each with its state and, where known, its Ollama version, installed model count and loaded model count.
#### Scenario: R1-S1 First use
- GIVEN no server was added
- WHEN the person opens the panel
- THEN This computer is listed and selected.
#### Scenario: R1-S2 Selection is remembered
- GIVEN the person selected an added server
- WHEN Orca restarts and the panel opens
- THEN that server is selected.
#### Scenario: R1-S3 Focus moves to another project
- GIVEN a server is selected
- WHEN the person switches to a project on an SSH host
- THEN the selection and the meaning of This computer do not change.

### R2. Adding, changing and removing servers  [Must]
WHEN a person saves a server, the plugin SHALL store its name with either an address or an SSH host and Ollama port, and list it.
#### Scenario: R2-S1 Address without a scheme
- GIVEN the add form
- WHEN the person enters `192.0.2.7:11434` and no name
- THEN the server is saved as `http://192.0.2.7:11434` and named `192.0.2.7`.
#### Scenario: R2-S2 Test connection
- GIVEN an address or SSH host in the form
- WHEN the person presses Test connection
- THEN the form shows the Ollama version or the reason it failed, and nothing is saved.
#### Scenario: R2-S3 Server that does not answer
- GIVEN a well-formed address at which nothing answers
- WHEN the person saves it
- THEN it is saved and listed as Not answering.
#### Scenario: R2-S4 SSH host suggestions
- GIVEN hosts named in the person's SSH configuration
- WHEN the person opens the form for an SSH server
- THEN those names are suggested, and no host is contacted before the person presses Test connection or Save.
#### Scenario: R2-S5 Server with a running operation
- GIVEN a pull, a load or a deletion is running on a server
- WHEN the person tries to remove it or change its address, SSH host, port or token
- THEN the plugin refuses and names what is running, which is not affected.
#### Scenario: R2-S6 Remove
- GIVEN an added server without a running operation
- WHEN the person confirms Remove
- THEN the server, its token and its operations, interrupted ones included, are gone, and This computer is selected if the removed one was.
#### Scenario: R2-S7 This computer is fixed
- GIVEN the server list
- WHEN the person opens the actions of This computer
- THEN no edit or remove action is offered.
#### Scenario: R2-S8 Name already in use
- GIVEN a server named `GPU box`
- WHEN the person saves another server as `gpu box` or as `This computer`
- THEN the form says that the name is in use, and nothing is stored.
#### Scenario: R2-S9 Same destination twice
- GIVEN This computer in the list
- WHEN the person saves `http://localhost:11434`
- THEN the form says that this server is already listed as This computer, and nothing is stored.
#### Scenario: R2-S10 SSH host with user and port
- GIVEN the add form for an SSH server
- WHEN the person enters `alice@gpu-box:2222`
- THEN the plugin connects as `alice` to `gpu-box` on SSH port 2222, and the Ollama port stays a field of its own.

### R3. Unusable server entries  [Must]
IF an entry holds an address that is not `http` or `https`, has no host, or carries a user name, password, query or fragment, or an SSH host that is empty, starts with `-` or contains anything but letters, digits and `. - _ @ : [ ] %`, or a port outside 1 to 65535, or a token with characters an HTTP header cannot carry, THEN the plugin SHALL refuse it and say which part is wrong.
#### Scenario: R3-S1 Password in the address
- GIVEN the add form
- WHEN the person saves `http://me:secret@gpu-box:11434`
- THEN the form says that a user name and password cannot be part of the address, and nothing is stored.
#### Scenario: R3-S2 SSH host that looks like an option
- GIVEN the add form for an SSH server
- WHEN the person saves the host `-oProxyCommand=x`
- THEN the form refuses it, and no SSH process starts.
#### Scenario: R3-S3 Shell characters in an SSH host
- GIVEN the add form for an SSH server
- WHEN the person saves the host `gpu-box;$(id)`
- THEN the form refuses it, so that no command the panel shows for copying can carry it.
#### Scenario: R3-S4 Pasted token
- GIVEN the token field of an `https` server
- WHEN the person pastes a token followed by a line break, or one with a line break in the middle
- THEN the first is used without the line break, and the second is refused with the reason.

### R4. SSH servers  [Must]
WHEN an SSH server is needed, the plugin SHALL reach the Ollama port on that host's own loopback address through this computer's SSH client, without opening a port on this computer, using the person's SSH configuration, keys and agent, and end its SSH processes 60 seconds after the last panel or operation stopped using them.
#### Scenario: R4-S1 Ollama that listens only on its own machine
- GIVEN an SSH host whose Ollama listens on 127.0.0.1:11434 only
- WHEN the person selects that server
- THEN its models are listed.
#### Scenario: R4-S3 Unknown or changed host key
- GIVEN a host whose key is unknown or has changed
- WHEN the person selects that server
- THEN the server shows Not connected with the reason and the command to run in a terminal, and the plugin neither accepts the key nor waits for an answer, also when the person's SSH configuration accepts new keys by itself, skips the check for this computer or behind a proxy command, trusts keys published in DNS, or lets a Kerberos exchange replace the host key.
#### Scenario: R4-S4 Host that asks for a password
- GIVEN a host that accepts no key the person has
- WHEN the person selects that server
- THEN it shows Not connected within 20 seconds with the steps to set up a key, and no password is asked for.
#### Scenario: R4-S5 Tunnel drops during a pull
- GIVEN a pull on an SSH server
- WHEN the connection is lost
- THEN the pull shows Interrupted with Resume.
#### Scenario: R4-S6 No tunnel before it is needed
- GIVEN two SSH servers without a connection or an operation, and This computer selected
- WHEN the panel opens
- THEN both show Not connected, and no SSH process starts until one is selected or Connect is pressed.
#### Scenario: R4-S8 Failed or lost connection
- GIVEN the selected SSH server whose connection failed or was lost, with no other working connection to it
- WHEN time passes
- THEN it stays Not connected, and no new attempt starts until the person presses Connect or Refresh, selects the server again, opens the panel, or starts an action on that server.
#### Scenario: R4-S9 Tunnel in use by an operation
- GIVEN a pull or a load runs on an SSH server that is not selected
- WHEN the panel is opened
- THEN that server shows Running if it has already answered. Until its first answer, it shows Not checked (Connecting…), never Not connected while the connection is under way.
#### Scenario: R4-S11 Late answer from a lost connection
- GIVEN an SSH server whose connection was lost while an answer was pending, and that was connected again
- WHEN the old answer arrives
- THEN it is discarded, and changes nothing the new connection reported.
#### Scenario: R4-S12 No port on this computer
- GIVEN a connected SSH server with a running pull
- WHEN the ports that the plugin and its SSH processes listen on are listed
- THEN there is none, so no other machine, account or program can use the connection or be taken for the server.
#### Scenario: R4-S13 Last connection lost
- GIVEN a connected SSH server with pending requests on its only SSH process
- WHEN that process ends without the plugin having ended it
- THEN those requests end within 2 seconds, as they do for any lost process, and the server shows Not connected.
#### Scenario: R4-S14 Forwards and shared connections in the person's SSH configuration
- GIVEN an SSH host whose configuration forwards a local port that is already in use and shares connections
- WHEN the person selects that server
- THEN it connects through an SSH process of the plugin's own, and no forward is opened.
#### Scenario: R4-S15 Refresh loses its connection during an operation
- GIVEN a pull or a load on an SSH server that uses a connection of its own
- WHEN the connection used for refreshing is lost
- THEN the operation goes on, the server stays Running, its installed models and models in memory are marked as out of date with the time they were read, and the regular refresh stops until the person does one of the things R4-S8 names and a new connection is open. The one read after a finished pull (R4-S22) still happens: it updates the installed models and their time, and the models in memory stay marked.
#### Scenario: R4-S16 An operation loses its connection
- GIVEN a pull and a load on an SSH server, and a separate working connection for refreshing
- WHEN the pull's connection is lost, and then the load's
- THEN only the pull shows Interrupted, then only the load shows Failed with the lost connection as its reason, and the server stays Running.
#### Scenario: R4-S17 Connection the plugin ended itself
- GIVEN a connected SSH server
- WHEN the person cancels a pull or a load there, or an unused connection is closed after 60 seconds
- THEN neither is reported as a lost connection.
#### Scenario: R4-S18 Jump host with looser rules
- GIVEN an SSH host reached through one jump host, whose configuration accepts new keys by itself and allows passwords
- WHEN the person selects that server and the jump host's key is unknown, or it accepts no key the person has
- THEN the server shows Not connected with the jump host named in the reason, no key is accepted, no password is asked for, and the SSH host is not contacted directly instead.
#### Scenario: R4-S19 Several jump hosts
- GIVEN an SSH host reached through two jump hosts, or through one that has a jump host of its own, also when the person's configuration sets this only for connections without a command
- WHEN the person selects that server
- THEN it shows Not connected and says that only one jump host is supported, and no SSH connection starts.
#### Scenario: R4-S20 Ollama stopped on the SSH host
- GIVEN an SSH host that accepts the person's key and on which nothing listens on the Ollama port
- WHEN the person selects that server
- THEN it shows Not answering, says that SSH works and Ollama does not answer on that port, and is not tried again by itself.
#### Scenario: R4-S21 The other side closes a connection after its answer
- GIVEN an SSH server that has answered completely over its refresh connection, with no request pending there
- WHEN the other side closes that connection normally
- THEN the server keeps its state. If it shows Running, the next refresh opens one new connection; in every other state none opens until the person does one of the things R4-S8 names.
#### Scenario: R4-S22 A pull is done after the refresh connection was lost
- GIVEN a running pull or update on an SSH server whose refresh connection was lost
- WHEN the server reports success
- THEN the installed models are read once over the pull's own connection and the list shows the change. If that connection has already closed, the pull is still Done, the list stays marked as out of date, an update says that the change could not be verified, and no new connection opens by itself.
#### Scenario: R4-S23 The last connection ends with its operation
- GIVEN a pull or a load on an SSH server whose refresh connection was lost, and no other working connection to it
- WHEN that operation ends in any way, Cancel included
- THEN the server shows Not connected, the operation shows how it ended, and a cancelled one is not reported as a lost connection.

### R5. Server states  [Must]
The panel SHALL show each server as one of Running, Not running (This computer only), Not installed (This computer only), Not answering, Not connected, Sign-in needed, Not Ollama, Too old or Not checked, with the reason and the next step for every state other than Running and Not checked.
#### Scenario: R5-S1 Something else answers
- GIVEN a web server that is not Ollama at the address
- WHEN the server is checked
- THEN it shows Not Ollama, and no model action is offered.
#### Scenario: R5-S2 Token missing or wrong
- GIVEN a proxy at an `https` address that answers 401 or 403
- WHEN the server is checked
- THEN it shows Sign-in needed with an action to enter a token.
#### Scenario: R5-S3 Slow server
- GIVEN an address that accepts connections and never answers
- WHEN the server is checked
- THEN it shows Not answering within 10 seconds, and the other servers stay usable meanwhile. A server is asked one thing at a time. So the time counts from when what a person asked of it before, such as a deletion or the details of a model, has its answer or has failed. A request also goes out only when a page has said that it is there (R22), which takes a moment, and up to 3 seconds in a busy window.
#### Scenario: R5-S4 Late answer for another server
- GIVEN a slow answer from server A is pending
- WHEN the person selects server B and the answer of A arrives
- THEN the panel keeps showing the models of B.
#### Scenario: R5-S5 Sign-in where no token can be used
- GIVEN This computer, an `http` address or an SSH server that answers 401 or 403
- WHEN the server is checked
- THEN it shows Sign-in needed, says that a token needs an `https` address, and offers no token field.
#### Scenario: R5-S6 Late answer from an earlier destination
- GIVEN a slow answer from a server is pending
- WHEN the person changes that server's destination and the answer arrives
- THEN it is discarded, and the panel shows only what the new destination reports.
#### Scenario: R5-S7 Old Ollama
- GIVEN a server that runs Ollama 0.4.7
- WHEN it is checked
- THEN it shows Too old, says that 0.5.0 or later is needed, and no model action is offered.
#### Scenario: R5-S8 Action waiting while the destination changes
- GIVEN a pull that waits for a deletion of the same model on a server
- WHEN the server's destination is changed after the deletion ended and before the pull request was sent
- THEN no pull request goes to either destination, and the pull shows Interrupted with the change as its reason.
#### Scenario: R5-S9 Address changed away and back
- GIVEN a slow answer from a server is pending
- WHEN the person changes its address to another one and back, and the answer arrives
- THEN it is discarded, and the panel shows only what was read after the last change.

### R6. Access token  [Must]
WHERE an `https` address server has a token, the plugin SHALL keep it in the operating system's key store through Orca and send it, as a bearer token, only to the destination it was entered for.
#### Scenario: R6-S1 Token in use
- GIVEN an HTTPS proxy that requires a token
- WHEN the person adds the server with the right token
- THEN it shows Running.
#### Scenario: R6-S2 Token is never shown again
- GIVEN a server with a token
- WHEN the person edits the server
- THEN the form says that a token is saved, offers Replace and Remove, and does not contain the token.
#### Scenario: R6-S3 Token stays out of records
- GIVEN a server with a token
- WHEN requests to it succeed or fail
- THEN the plugin's log, stored server list, operations and error messages do not contain the token.
#### Scenario: R6-S4 Address changed to another host
- GIVEN an `https` server with a saved token
- WHEN the person changes its host, port or path and presses Test connection or Save without entering a token
- THEN the saved token is not sent to the new address, and the form asks for the token again or for its removal.
#### Scenario: R6-S5 Address changed after a token was typed
- GIVEN a form in which a token was typed but not saved
- WHEN the person changes the scheme, host, port or path
- THEN the token field is emptied, and Test connection and Save send no token until one is typed again.

### R7. Tokens that cannot be protected  [Must]
IF a token is given for an address that is not `https`, or the operating system's key store is unavailable, THEN the plugin SHALL refuse the token before any request carries it, and say why.
#### Scenario: R7-S1 Plain HTTP
- GIVEN the address `http://gpu-box:11434` or `http://127.0.0.1:11435`
- WHEN the person enters a token and presses Test connection or Save
- THEN the form says that a token needs `https`, no request is sent, and neither token nor server is stored.
#### Scenario: R7-S2 No key store
- GIVEN a Linux session without a key store
- WHEN the person saves a server with a token
- THEN the form says that the token cannot be stored safely, the token is written nowhere, and servers without a token still work.
#### Scenario: R7-S3 Address changed from https to http
- GIVEN an `https` server with a token
- WHEN the person changes its address to `http`
- THEN the change is refused until the token is removed.

### R8. Redirects and certificates  [Must]
IF a server answers with a redirect or presents a certificate this computer does not trust, THEN the plugin SHALL stop the request and show the reason.
#### Scenario: R8-S1 Redirect to another host
- GIVEN a server with a token that redirects to another host
- WHEN the server is checked
- THEN it shows Not answering with the redirect as the reason, and the other host receives no request.
#### Scenario: R8-S2 Untrusted certificate
- GIVEN an `https` server with a self-signed certificate
- WHEN the server is checked
- THEN it shows Not answering with the certificate as the reason, and no way to skip the check is offered.
#### Scenario: R8-S3 Private certificate authority the computer trusts
- GIVEN an `https` server whose certificate comes from a private authority that this computer trusts, for all hosts or, where the system offers it as macOS does, for this host only
- WHEN the server is checked
- THEN it shows Running.
#### Scenario: R8-S4 Certificate for another host
- GIVEN a certificate from a trusted authority that names another host
- WHEN the server is checked
- THEN it shows Not answering with the certificate as the reason, and no token is sent.
#### Scenario: R8-S5 Authority the person distrusted
- GIVEN an `https` server with a token, whose certificate comes from a public authority that is marked as not trusted on this computer
- WHEN the server is checked
- THEN it shows Not answering with the certificate as the reason, and neither the request nor the token is sent.
#### Scenario: R8-S6 System check cannot run
- GIVEN the system's own certificate check cannot be started
- WHEN an `https` server is checked
- THEN it shows Not answering with that reason, and nothing is sent.
#### Scenario: R8-S7 Trust withdrawn while the plugin runs
- GIVEN an `https` server that showed Running
- WHEN its authority is marked as not trusted on this computer, or the system's check can no longer run, and the plugin opens a new connection to that server
- THEN the connection is refused, and neither a request nor a token is sent on it.

### R9. Starting Ollama on this computer  [Must]
WHEN a person presses Start for This computer, the plugin SHALL open the installed Ollama app or, without one, run `ollama serve`, and show Running once the server answers.
#### Scenario: R9-S1 App installed
- GIVEN the Ollama app is installed and its server is stopped
- WHEN the person presses Start
- THEN the app opens and the state becomes Running without a manual refresh.
#### Scenario: R9-S2 Command only
- GIVEN only the `ollama` command is installed
- WHEN the person presses Start
- THEN the server starts and keeps running after Orca quits.
#### Scenario: R9-S3 Server does not come up
- GIVEN Ollama exits at once or does not answer within 30 seconds
- WHEN the person presses Start
- THEN the panel shows that it did not start, with the last lines Ollama printed when the plugin ran the command.
#### Scenario: R9-S4 Not installed
- GIVEN neither app nor command is found, and nothing answers at This computer's address
- WHEN the panel shows This computer
- THEN it shows Not installed with the address of Ollama's download page, and no Start.
#### Scenario: R9-S5 Answering without a known installation
- GIVEN Ollama runs in a container that answers at `127.0.0.1:11434`, and neither app nor command is found
- WHEN the panel shows This computer
- THEN it shows Running with its models.
#### Scenario: R9-S6 Linux system service
- GIVEN a Linux computer where Ollama is installed as a system service that is stopped
- WHEN the panel shows This computer
- THEN it shows Not running with the command that starts the service, ready to copy, and no Start, because a second server under the person's account would not see the service's models.
#### Scenario: R9-S7 The person's own Ollama settings
- GIVEN only the `ollama` command is installed, and the person's account sets `OLLAMA_MODELS` to another folder
- WHEN the person presses Start
- THEN the server uses that folder, as it does when the person runs `ollama serve` in a terminal.
#### Scenario: R9-S8 Configured to listen elsewhere
- GIVEN the person's account sets `OLLAMA_HOST` to `0.0.0.0` or to another port
- WHEN the person presses Start and the plugin runs the command
- THEN the server listens on `127.0.0.1:11434` only, and the panel says that the setting was not used.

### R10. Stopping Ollama on this computer  [Must]
The panel SHALL offer Stop for This computer only while an `ollama serve` process that the running plugin itself started is alive.
#### Scenario: R10-S1 Stop
- GIVEN the plugin started `ollama serve` in this run
- WHEN the person confirms Stop
- THEN that process ends and This computer shows Not running.
#### Scenario: R10-S2 Server started by something else
- GIVEN Ollama was started by its app, a system service, a terminal, or the plugin before a restart
- WHEN the panel shows This computer
- THEN Stop is not offered and the panel says where to stop it.
#### Scenario: R10-S3 Stop during an operation
- GIVEN a pull or a load is running on This computer
- WHEN the person presses Stop
- THEN the confirmation names the operation that will be interrupted.

### R11. Installed models  [Must]
The panel SHALL list the selected server's installed models with name, size on disk, modified time, family, parameter size and quantization, their number and total size, a filter by name, sorting by name, size and modified time, and Refresh.
#### Scenario: R11-S1 Filter and sort
- GIVEN ten installed models
- WHEN the person types `gem` and sorts by size
- THEN only models whose name contains `gem`, in any letter case, are listed, largest first.
#### Scenario: R11-S2 Model on another host
- GIVEN a model that Ollama serves from another host
- WHEN it is listed
- THEN it has a Remote badge and no load action.
#### Scenario: R11-S3 No models
- GIVEN a running server without models
- WHEN it is selected
- THEN the panel says that no models are installed and offers Pull.
#### Scenario: R11-S4 List cannot be read
- GIVEN the server fails while listing models
- WHEN the panel refreshes
- THEN the reason is shown, and the panel does not claim that no models are installed.
#### Scenario: R11-S5 After a pull or a deletion
- GIVEN the list of a server is shown with a filter and a sort order
- WHEN a pull of a new model is done or a model is deleted there
- THEN the list shows the change without Refresh, and keeps filter and sort order. The only exception is a pull after which R4-S22 leaves the list marked as out of date; a deletion always shows.
#### Scenario: R11-S6 Refresh
- GIVEN a model was installed in a terminal
- WHEN the person presses Refresh
- THEN the server's state, installed models and models in memory are read again and the model is listed, This computer and the address servers are checked again, and no SSH connection is opened to a server that is not selected.
#### Scenario: R11-S7 Very many models
- GIVEN a server with 2,000 models with names of 200 characters, and 50 ended operations
- WHEN it is selected
- THEN all models are listed with their full names, and filter and sort cover all of them.

### R12. Model details  [Must]
WHEN a person opens a model, the panel SHALL show its family, parameter size, quantization, format, context length, capabilities, parameters, template and license as the server reports them.
#### Scenario: R12-S1 Field the server does not report
- GIVEN an Ollama that reports no capabilities
- WHEN the person opens a model
- THEN the other details are shown and that field is left out.
#### Scenario: R12-S2 Model gone
- GIVEN a model deleted in a terminal after the list was read
- WHEN the person opens it
- THEN the panel says that the model is no longer installed and refreshes the list.

### R13. Pulling models  [Must]
WHEN a person pulls a model by name, the plugin SHALL download it to the selected server and show the reported status, the downloaded bytes and, once the server gives a total, a percentage, updated at least every 2 seconds while the server reports progress. This holds with the panel open in up to two windows at once. Orca limits the messages of all windows together, so updates can come later with more windows, and also with two when the person selects one server after another meanwhile (see Constraints and assumptions, where it says how a page tells that it is open).
#### Scenario: R13-S1 Two pulls at once
- GIVEN a pull runs on server A
- WHEN the person starts a pull of another model on server B
- THEN both run and show their own progress.
#### Scenario: R13-S2 Same model twice
- GIVEN `gemma3:4b` is being pulled on a server
- WHEN the person pulls `gemma3:4b` on that server again
- THEN no second pull starts and the running one is shown.
#### Scenario: R13-S3 Name without a tag
- GIVEN `gemma3` is being pulled
- WHEN the person pulls `gemma3:latest`, `Gemma3`, `library/gemma3:latest` or `registry.ollama.ai/library/gemma3:latest` on that server
- THEN each counts as the same model, here and wherever this spec speaks of the same model.
#### Scenario: R13-S4 Empty name
- GIVEN the pull form
- WHEN the person submits only spaces
- THEN nothing is sent and the form asks for a name.
#### Scenario: R13-S5 No total yet
- GIVEN a pull for which the server has only reported a status
- WHEN the panel shows it
- THEN it shows that status with a bar without a percentage.
#### Scenario: R13-S6 Several parts
- GIVEN a model that the server downloads in several parts, reporting each part repeatedly
- WHEN the first part is complete and others are not
- THEN each part is counted once, and the pull does not show 100 percent before the server reported success.

### R14. How a pull ends  [Must]
The plugin SHALL show a pull as Done only after the server reported success, as Failed with the server's own message when it reported an error, as Cancelled when the person cancelled it, and as Interrupted in every other case.
#### Scenario: R14-S1 Unknown model
- GIVEN a name that does not exist in the library
- WHEN the person pulls it
- THEN the pull shows Failed with Ollama's message.
#### Scenario: R14-S2 Stream ends early
- GIVEN a pull at 60 percent
- WHEN the connection closes without a success report
- THEN the pull shows Interrupted, never Done.
#### Scenario: R14-S3 Cancel
- GIVEN a running pull
- WHEN the person presses Cancel
- THEN the plugin ends its request within 2 seconds, and the pull shows Cancelled with Resume.
#### Scenario: R14-S4 Server goes silent
- GIVEN a running pull
- WHEN no data arrives for 10 minutes
- THEN the pull shows Interrupted with that reason.

### R15. Interrupted pulls  [Must]
WHEN the plugin starts again after it stopped during a pull, the plugin SHALL show that pull as Interrupted with Resume and Dismiss, without resuming it by itself.
#### Scenario: R15-S1 Orca quits during a pull
- GIVEN a pull at 40 percent
- WHEN Orca quits and starts again
- THEN the pull shows Interrupted, and the server receives no pull request before the person presses Resume.
#### Scenario: R15-S2 Resume
- GIVEN an interrupted pull
- WHEN the person presses Resume
- THEN the same model is pulled on the same server, continuing from what the server kept.
#### Scenario: R15-S3 Server now points elsewhere
- GIVEN an interrupted or cancelled pull on a server whose destination was changed afterwards
- WHEN the panel shows the pull
- THEN it names the change and offers Dismiss, and does not offer Resume.
#### Scenario: R15-S4 Pull that cannot be recorded
- GIVEN Orca's storage refuses to save
- WHEN the person starts a pull
- THEN no pull request is sent, and the reason is shown.
#### Scenario: R15-S5 Many interrupted pulls
- GIVEN 51 pulls were running when Orca quit
- WHEN the plugin starts again
- THEN all 51 show Interrupted, and each stays until it is resumed, dismissed or its server is removed.

### R16. Operations  [Must]
The plugin SHALL keep every operation running, and bound to the server it was started on, when the panel closes or another server is selected, and list the operations of all servers in one Operations view.
#### Scenario: R16-S1 Panel closed and reopened
- GIVEN a pull at 20 percent
- WHEN the person closes the panel and opens it after a minute
- THEN the pull is shown with its current progress.
#### Scenario: R16-S2 Another server selected
- GIVEN a pull runs on server A
- WHEN the person selects server B
- THEN the pull stays on A, and Operations names A beside it.
#### Scenario: R16-S3 Clearing ended operations
- GIVEN operations that are Done, Failed or Cancelled
- WHEN the person presses Clear ended
- THEN they leave the list, and running and interrupted ones stay.
#### Scenario: R16-S4 Dismiss
- GIVEN a pull that was interrupted for any reason
- WHEN the person presses Dismiss
- THEN it leaves the list, and nothing is sent to the server.

### R17. Notification  [Should]
WHEN a pull ends as Done, Failed or Interrupted while the panel is closed, the plugin SHALL show one desktop notification that names the model, the server and the result, unless the person turned notifications off.
#### Scenario: R17-S1 Panel closed
- GIVEN a pull runs and the panel is closed
- WHEN the pull is done
- THEN one notification appears.
#### Scenario: R17-S2 No notification
- GIVEN the panel is open, or notifications are off, or the person cancelled the pull
- WHEN the pull ends
- THEN no notification appears.
#### Scenario: R17-S3 Interrupted while Orca was not running
- GIVEN Orca quit during two pulls
- WHEN the plugin starts again and the panel is closed
- THEN one notification says that two downloads were interrupted, and it is not repeated at the next start.
#### Scenario: R17-S4 Closed just before the end
- GIVEN the panel was closed 1 second ago
- WHEN a pull is done
- THEN one notification appears.

### R18. Updating a model  [Must]
WHEN a person presses Update on an installed model, the plugin SHALL pull the same name again and report whether the model changed, by comparing what the name points to, read from the server directly before and directly after the pull.
#### Scenario: R18-S1 Already current
- GIVEN the installed model equals the library's, and the panel's list still shows an earlier version
- WHEN the person updates it
- THEN the result says that it is already up to date.
#### Scenario: R18-S2 New version
- GIVEN the library has a newer version, and the panel's list was read before the model was last changed
- WHEN the person updates it
- THEN the result says that it was updated, and the list shows the new size and time.
#### Scenario: R18-S3 Change cannot be told
- GIVEN the panel's list holds an earlier reading of the model, and directly before or directly after a successful pull the server cannot be read or does not report which model the name points to
- WHEN the update is done
- THEN each of these four cases says "Download complete, change could not be verified", and the earlier reading is not used for the comparison.

### R19. Deleting a model  [Must]
WHEN a person confirms the deletion of a model, the plugin SHALL delete it only if its name still points to the model that the confirmation named and no operation of the plugin on that model is running there.
#### Scenario: R19-S1 Confirmation
- GIVEN an installed model
- WHEN the person presses Delete
- THEN a confirmation names the model, its size and the server, and nothing is deleted before the person confirms.
#### Scenario: R19-S2 Name now points to another model
- GIVEN an open confirmation
- WHEN the name was pulled again elsewhere and now points to another model, and the person confirms
- THEN nothing is deleted, and the plugin says that the model changed and asks again.
#### Scenario: R19-S3 Check fails
- GIVEN an open confirmation
- WHEN the server stops answering and the person confirms
- THEN no delete request is sent, and the reason is shown.
#### Scenario: R19-S4 Update still running
- GIVEN an update of the model is running on that server
- WHEN the person presses Delete, or confirms a deletion that was open before the update started
- THEN nothing is deleted, and the plugin names the running update.
#### Scenario: R19-S5 Identity not reported
- GIVEN a server that does not report which model a name points to
- WHEN the person confirms the deletion
- THEN nothing is deleted, and the plugin says why.
#### Scenario: R19-S6 Pull during a deletion
- GIVEN a deletion is being carried out
- WHEN the person pulls the same model on that server
- THEN the pull request is sent only after the deletion ended.
#### Scenario: R19-S7 Server changed under an open confirmation
- GIVEN an open confirmation for a model on a server
- WHEN that server's destination was changed in another Orca window, and the person confirms
- THEN nothing is deleted on either destination, also when both hold the same model, and the plugin asks again.

### R20. Models in memory  [Must]
WHILE the panel shows a running server, the panel SHALL list the models that server holds in memory with their memory, the part in GPU memory, context length and time until unload, refreshed every 5 seconds. The time of R20-S1 holds with the panel open in up to two windows at once.
#### Scenario: R20-S1 Loaded from elsewhere
- GIVEN the panel shows a server without loaded models, the connection for refreshing is open, and no other request to that server is running
- WHEN another program loads one, and the server answers within 1 second
- THEN it appears within 7 seconds.
#### Scenario: R20-S2 Kept until unloaded
- GIVEN a model loaded without a time limit
- WHEN it is listed
- THEN its time reads Until unloaded, not a date centuries ahead.
#### Scenario: R20-S3 Refresh fails
- GIVEN models in memory are listed
- WHEN the next refresh fails
- THEN the list stays with the time it was read and a note that it is out of date.

### R21. Loading and unloading  [Must]
WHEN a person loads or unloads an installed model, the plugin SHALL ask that server to do so and show the result, with a choice when loading of the server's default time, 5 minutes, 30 minutes, 1 hour or until unloaded.
#### Scenario: R21-S1 Load for an hour
- GIVEN an installed model that is not in memory
- WHEN the person loads it for 1 hour
- THEN it appears among the models in memory with about an hour left.
#### Scenario: R21-S2 Embedding model
- GIVEN a model that only computes embeddings
- WHEN the person loads it
- THEN it is loaded like any other.
#### Scenario: R21-S3 Not enough memory
- GIVEN a model that does not fit in memory
- WHEN the person loads it
- THEN Ollama's message is shown, and the model is not listed as in memory.
#### Scenario: R21-S4 Unload
- GIVEN a model in memory
- WHEN the person presses Unload
- THEN it leaves the list and stays installed.
#### Scenario: R21-S5 Server keeps the load waiting
- GIVEN the server queues the load because other models hold its memory
- WHEN the person closes the panel and opens it again
- THEN the load is listed as running with Cancel, and Cancel ends the plugin's request within 2 seconds.
#### Scenario: R21-S6 Load without an answer
- GIVEN a running load
- WHEN 10 minutes pass without an answer
- THEN it shows Failed with that reason, and the server can be edited again.
#### Scenario: R21-S7 Plugin restarts during a load
- GIVEN a running load
- WHEN the plugin stops and starts again
- THEN the load is no longer listed, no notification appears, and the models in memory show whether it is loaded.
#### Scenario: R21-S8 Load or unload while a load runs
- GIVEN a model is being loaded
- WHEN the person looks at that model
- THEN the running load with Cancel is shown in place of Load and Unload.

### R22. No unseen traffic  [Must]
WHILE the panel is closed and no operation runs, the plugin SHALL send no request to any server, starting half a second after the closing at the latest, whatever the number of windows. The one exception is a word that the page sent before it closed and that Orca delivers late: it still counts for the request it was asked for. An SSH connection that was being prepared at the closing can still open, and deliver a request that was given to it before the closing. No later request goes through it, and it ends a minute after the last answer that came through it.
#### Scenario: R22-S1 Orca open all day
- GIVEN added servers and a closed panel
- WHEN 10 minutes pass without an operation
- THEN no server, This computer included, receives a request, and no SSH process of the plugin runs.
#### Scenario: R22-S2 Closed just before a refresh
- GIVEN the next refresh is due in 1 second
- WHEN the panel is closed
- THEN that refresh is not sent.
#### Scenario: R22-S3 One of two windows closed
- GIVEN the panel is open in two Orca windows
- WHEN one of them is closed
- THEN refreshing goes on, and it stops when the other is closed too.
#### Scenario: R22-S4 Window that was paused
- GIVEN the panel is open in a window that the system paused for so long that all its requests to the worker ran out
- WHEN the window runs again
- THEN within 3 seconds the panel counts as open again and its servers are checked as when it is opened, and until those answers arrive what it shows is marked with the time it was read.

### R23. Status bar  [Should]
The plugin SHALL show one status bar item that opens the panel, with the number of running operations and, in its tooltip, the last known state of the selected server and when it was known.
#### Scenario: R23-S1 Pulls running
- GIVEN two running pulls and a closed panel
- WHEN the person looks at the status bar
- THEN the item shows the number 2.
#### Scenario: R23-S2 Old information
- GIVEN the panel was closed an hour ago
- WHEN the person points at the item
- THEN the tooltip gives the state with the time it was seen, and does not present it as current.
#### Scenario: R23-S3 Panel cannot be opened
- GIVEN no project is showing in Orca
- WHEN the person presses the item
- THEN Orca says that the command could not run, and the item's tooltip says to open a project first until the panel was opened.

### R24. Data from servers  [Must]
The plugin SHALL show every text that comes from a server, such as names, templates, licenses and messages, as plain text, and stop reading an answer that passes 16 MB, or 1 MB for one progress report.
#### Scenario: R24-S1 Markup in a license
- GIVEN a model whose license holds `<img src=x onerror=...>`
- WHEN the person opens its details
- THEN the characters are shown, and no element is created and no script runs.
#### Scenario: R24-S2 Very large details
- GIVEN a model whose license is 2 MB long
- WHEN the person opens its details
- THEN the panel shows the first part and says that the rest was left out.
#### Scenario: R24-S3 Answer without an end
- GIVEN a server that keeps sending data without finishing its answer
- WHEN the limit is passed
- THEN the plugin ends the request, shows that the answer was too large, and other servers and operations go on.

### R25. Look and keyboard use  [Must]
The panel SHALL follow Orca's light or dark theme, work at widths from 280 pixels without horizontal scrolling of the page, and offer every action by keyboard with a visible focus and an accessible name.
#### Scenario: R25-S1 Narrow sidebar
- GIVEN a panel 280 pixels wide
- WHEN a server with a 60-character model name is shown
- THEN every action can be reached and the page does not scroll sideways.
#### Scenario: R25-S2 Theme change
- GIVEN the panel is open
- WHEN Orca switches from dark to light
- THEN the panel follows without a reload, and its text keeps a contrast of at least 4.5 to 1.
#### Scenario: R25-S3 Keyboard only
- GIVEN no mouse
- WHEN the person adds a server, pulls a model and deletes it
- THEN each step works, focus stays inside an open dialog, Escape closes it, and focus returns to the control that opened it.
#### Scenario: R25-S4 Same family as Git Control
- GIVEN this panel and Git Control's sidebar at the same width and theme
- WHEN screenshots of both are put side by side
- THEN they share the stepped surfaces, compact toolbar and rows, state colors, pill badges, side sheets, and designed empty, loading, error and confirmation states, and no control has the browser's default look.

## Constraints and assumptions

- Orca 1.4.291 or later. Its source at that version passes the SSH agent and Orca's own profile folder to a plugin's worker, which 1.4.248, the first release with status bar items, does not. Host API 1.
- Plugin id `ollama-manager`, name Ollama Manager. Ids that start with `orca-` are reserved (Orca authoring guide).
- Execution profile `trusted-worker` with the capabilities `notifications:show`, `storage:own`, `secrets:own` and `settings:own`, and no others.
- The page has no network. Page requests are limited to 120 s, 64 KiB in and 1 MiB out, and worker posts to 200 per 10 s and 256 KiB each, shared by the whole plugin (Orca authoring guide).
- Orca can stop or restart the worker at any time, and can close the page whenever it is hidden (Orca authoring guide).
- Ollama 0.5.0 or later. Earlier releases lack the list of models in memory or parts of loading (Ollama source, `server/routes.go`). Fields a server does not send are left out.
- Ollama may queue a load while other models hold the memory (Ollama FAQ, concurrent requests), and reports sizes per part of a model, not for the whole (Ollama API, pull).
- On Linux the recommended installation runs Ollama as a system service under its own user (Ollama Linux guide).
- Ollama deletes by name only, with no check on the server side, so another program can still change a name in the moment between the last check and the deletion.
- The repository is Apache-2.0. No code or styles are copied from Git Control, which is MIT by another author.
- SSH servers use the OpenSSH client that is on this computer (agent's call: it carries the person's configuration, keys and agent).
- When the panel opens, This computer, the address servers and a selected SSH server are checked once, and the selected one again every 30 seconds while it is connected. Other SSH servers are reached only when selected or connected by hand (agent's call: a view that is open should be current, and a tunnel should not open unasked).
- Each open page always has a request to the worker pending. The worker answers it when it has to know whether the panel is still open: right before each request that only an open panel allows goes out to a server, also when that request waited for its turn behind another one or for its connection, before a notification, and at the latest after 10 seconds. Only the requests of a running operation go out without this. A page that is there sends the next request at once, which counts for half a second from when the page was asked, and in any case for what it was asked for, because a page in a busy window can need longer and would otherwise never count as open, and with several windows the first that does so decides. Before a notification, and before the first request over a new SSH connection, it is always asked anew. A deletion asks only the pages that were open when it reached the worker, so a panel that is opened later does not send it. A known limit: a window that opens in the moment between the confirmation in the page and its arrival at the worker, some 100 ms, counts as one of them. Orca takes 120 messages in 10 seconds from all windows of a plugin together, so the pause between two updates of a window is 0.4 seconds times the number of windows. With two windows a pull and a Start right after both were opened need about 100 of them, and the times of R13 and R20-S1 hold. This counts lists that fit into one message each, which is up to 1,990 models and about 500 KiB; a longer list takes one more message for each further part in each window. Each selection of another server needs about 9 more, so several of them within 10 seconds can use up the rest. Then, and with more windows, updates come as soon as Orca takes them, and a panel whose answer Orca refuses for more than 3 seconds counts as closed until it is heard again: its lists are not refreshed in that time, and a pull that ends then is told in a notification. A message that Orca refuses is sent again when Orca says so, except an action, whose outcome the page reads from the state. One that sends none for 3 seconds counts as closed until it asks again, which it does as soon as it runs, and has then answered once. Where Orca ends a pending request, or shows a new page of the panel in the same window, the worker knows at once that the older page is gone. The Orca authoring guide says that this happens when the panel closes, but Orca 1.4.317 does it only when the window closes or the request's time limit ends (measured on Linux on 2026-12-22: 107 seconds after the panel was closed). This does not depend on timers in the page, which a browser slows down in a window in the background.
- The computer's own trust decides about certificates on every new connection, and no result is kept. On Linux that is its list of trusted authorities, read again for each connection, because Node keeps the list it read first for as long as the plugin runs. TLS sessions are not resumed. On macOS and Windows Node reads only part of it (tried 2026-12-21), so there the system's own check decides (SecTrust on macOS, the Windows certificate chain engine for the purpose of server authentication), with programs that come with the system. The host name is checked on every system. All of it happens before any part of a request is sent. No system is asked to look up revoked certificates online, so a private network without a way to the authority works the same on all three. Where a Linux computer has none of the usual files with trusted authorities, or an organization blocks PowerShell on Windows, no `https` server can be used, and the reason says so (R8-S6).
- The selected server's installed models are read again with its 30-second check.
- The panel is opened from the status bar through Orca's own command-line tool, because the host API has no method for it. That needs a project showing, and Orca shows a fixed message when a plugin's command fails (Orca authoring guide; Orca source at v1.4.317).
- Orca passes a worker only part of the person's environment (Orca authoring guide), so the person's Ollama settings are read separately before `ollama serve` runs.
- A host key is known when the person's or the computer's own SSH setup says so: the known hosts files, a certificate authority listed there, or a `KnownHostsCommand`, which organizations use to publish their host keys. The plugin trusts those sources as `ssh` does in a terminal, and never adds a key or an address to them (agent's call).
- To one server, all requests other than pulls and loads go one after another over one connection that is kept. A refresh that is due while another request runs, or while a new connection is being checked, comes right after it. Each pull and each load has a connection of its own, over which a pull also reads the model before and after it.
- The rules for host keys, passwords and forwards apply to the SSH host and to one jump host. A proxy command in the person's SSH configuration is their own program and runs as they wrote it. The SSH host's own key is checked strictly in every case, so a proxy or jump host can stop a connection but not read or change it (agent's call).
- SSH servers take no token, because SSH already signs the person in (agent's call).
- Limits chosen by the agent: 10 minutes of silence for a pull, 10 minutes for a load, 16 MB per answer, 1 MB per progress report. Of more than 2,000 models the first 2,000 are listed with a note.
- Orca accepts at most 10,000 objects in one answer to the page (Orca authoring guide). Longer lists are passed to the page in parts that stay below that and below 1 MiB, measured in bytes.
- A server started with `ollama serve` keeps running when Orca quits or the plugin restarts, and Stop is then no longer offered (agent's call: ending it could break other programs, and ownership cannot be proven after a restart).
- At most 50 operations that are Done, Failed or Cancelled are kept, the oldest leaving first (agent's call: the list must not grow without end). Interrupted ones do not count and never leave by themselves.

## Decisions

- D1. Remote servers are reached by address or through an SSH tunnel. Alternatives considered: address only, which misses servers that listen on their own machine; SSH only, which misses proxies. Decided by: Codex, delegated by the user. Source: decision round 1.
- D2. The sidebar panel is the only surface. Alternatives considered: panel and full tab, as Git Control has, which writes a file into the project; tab only. Decided by: Codex, delegated by the user, against the author's recommendation. Source: decision round 2.
- D3. Chat gets its own spec. Alternatives considered: chat in this version, which adds privacy and streaming decisions. Decided by: Codex, delegated by the user. Source: decision round 3.
- D4. Start opens the app or runs the command, and Stop is limited to a process the plugin started and still holds. Alternatives considered: status only; full control of any local server, which would end processes the plugin does not own. Decided by: Codex, delegated by the user. Source: decision round 4.
- D5. A token needs `https`, also on this computer. Alternatives considered: plain `http` after an explicit tick. Decided by: Codex, delegated by the user, against the author's recommendation. Source: decision round 8.
- D6. No background checks. Alternatives considered: a check every minute for the status bar. Decided by: Codex, delegated by the user, against the author's recommendation. Source: decision round 9.
- D7. One plain HTML, CSS and JavaScript page, packed into one file, with a worker without dependencies. Alternatives considered: Orca's components panel, which allows no look of its own; a framework bundle, which adds a dependency. Decided by: Codex, delegated by the user. Source: decision round 12.
- D8. New code in Git Control's visual style. Alternatives considered: reusing parts under their MIT notice. Decided by: Codex, delegated by the user, against the author's recommendation. Source: decision round 13.
- D10. SSH servers are reached through the SSH client's own input and output, one process per connection (`ssh -W 127.0.0.1:<port> -- <host>`). On the SSH host's and a jump host's process alike, the plugin overrides every setting of the person's configuration that would open a forward, share a connection, accept or add a host key by itself, replace or skip the host key check, or ask a question, as far as the SSH client on that computer knows the setting. The plan lists the options, and a test holds each of them against a configuration that sets the opposite, where the client knows it. Alternatives considered: a forwarded port on this computer, which another program can hold or take over, and which fails when the person's own forwards are in use. The cost: a pull or a load uses an SSH process of its own beside the one for refreshing, so a hardware key that asks for a touch asks once for each. Decided by: Codex, delegated by the user. Source: approval of revision 2, after a trial with OpenSSH on macOS.
- D9. One server per pull, several pulls at once. Alternatives considered: one pull sent to several servers, with partial failures. Decided by: Codex, delegated by the user. Source: decision round 6.

## Risks

- An action reaches the wrong server after a switch, an edit or a late answer -> every request and answer carries the server's identity, and a server with a running operation cannot be changed (R2-S5, R5-S4, R16-S2).
- A token or an open Ollama is exposed -> tokens only over `https` and only to the destination they were entered for, no redirects, and no port on this computer for SSH servers (R4-S12, R6 to R8).
- A download is reported wrongly after a restart or a lost message -> only the server's success report ends a pull as Done, a pull is recorded before it is requested, and the page asks for the full state when it opens (R14 to R16).
- A hardware key asks for a touch for every new SSH connection -> healthy connections are used again, and a failed one is never retried by itself (R4-S8, R4-S15).
- Starting, stopping and SSH differ between macOS, Windows and Linux -> each is tested on all three (Verification).
- Orca's command that opens the panel needs a project showing -> its tooltip says so, and the panel's own tab in the sidebar always works (R23-S3).

## Verification

- R1 to R8, R11 to R16, R18 to R22: automated tests of the worker against a stand-in Ollama server and a stand-in SSH client, run on macOS, Linux and Windows. No test pulls, loads or deletes on a real Ollama of the person.
- R4: with a stand-in SSH client on all three systems, also with a real SSH server started for the test where the system has one, and once from Orca against a real SSH host.
- R6 to R8: tests with a local HTTPS proxy that requires a token, one that redirects, one with an untrusted certificate and one with a wrong host name; the log and storage are searched for the token, and the proxy records that no token arrived in the refused cases.
- R8 on each system: the real system check is run against a trusted private authority, an untrusted one, a public one that was marked as not trusted, and one whose trust is withdrawn while the plugin runs. These cases change the system's trust settings, so they run only on the machines that GitHub Actions makes for one test run and removes afterwards, and never on the user's own computer.
- D10 on each system: the SSH client of that system is asked for its effective settings under a configuration that sets the opposite of each, for the SSH host and a jump host.
- R9, R10: tests with a stand-in `ollama` command on all three systems, and once with the real one.
- R17, R23: tests with a stand-in for Orca's interface, and seen once in Orca.
- R24, R25: the real page in a headless browser at 280, 400 and 700 pixels, light and dark, driven by keyboard, with contrast measured.
- R25-S4: screenshots of filled, empty, loading, error and confirmation states at 280 and 400 pixels in both themes, next to Git Control's, judged by both reviewers.
- On each system, against the real thing:

| Check | macOS | Linux (virtual machine) | Windows (virtual machine) |
|---|---|---|---|
| Automated tests | yes | yes | yes |
| Trust in certificates changed for real (GitHub Actions machine), on macOS also trust for one host only, with another host refused | yes | yes | yes |
| Effective settings of the system's own SSH client (GitHub Actions machine) | yes | yes | yes |
| Plugin in Orca: panel drawn, opened from the status bar, token storage | yes | yes | yes |
| System's own SSH client to a real SSH host, from the plugin in Orca | yes | yes | yes |
| Start and Stop with a stand-in `ollama` command, from the plugin in Orca | yes | yes | yes |
| Start with the real Ollama | yes | no | no |

- Installing Orca in the virtual machines needs the user's permission. Until a check in the table was run, acceptance for that system stays pending and the README says so. It is never counted as passed.
- The oldest supported Ollama, 0.5.0, and 0.4.7 are played by the stand-in server.
- Inputs no scenario covers: a server that sends invalid JSON counts as Not Ollama when checked and as a failed request elsewhere; an unknown field is ignored; a stored server list that cannot be read is kept aside and reported, never overwritten without notice.

## Scenario history v1

### Highest issued

| Requirement | Highest issued |
|---|---|
| R1 | 3 |
| R2 | 10 |
| R3 | 4 |
| R4 | 23 |
| R5 | 9 |
| R6 | 5 |
| R7 | 3 |
| R8 | 7 |
| R9 | 8 |
| R10 | 3 |
| R11 | 7 |
| R12 | 2 |
| R13 | 6 |
| R14 | 4 |
| R15 | 5 |
| R16 | 4 |
| R17 | 4 |
| R18 | 3 |
| R19 | 7 |
| R20 | 3 |
| R21 | 8 |
| R22 | 4 |
| R23 | 3 |
| R24 | 3 |
| R25 | 4 |

### Retired scenarios

| ID | Revision retired | Reason | Successor |
|---|---|---|---|
| R4-S2 | 2 | No port is opened on this computer any more | R4-S12 |
| R4-S7 | 2 | No port is opened on this computer any more | R4-S12 |
| R4-S10 | 2 | A lost connection leaves no port behind | R4-S13 |

## Appendix: interview record

The user asked that approvals go to Codex (`gpt-6.3-astra`, high). "Codex" below means a decision made under that delegation.

- 2026-12-21 Q: How is a remote server reached? / Recommended: address or SSH tunnel / Decision: as recommended (Codex).
- 2026-12-21 Q: Which surfaces? / Recommended: panel and full tab / Decision: panel only (Codex).
- 2026-12-21 Q: Chat in this version? / Recommended: a second spec / Decision: as recommended (Codex).
- 2026-12-21 Q: Start and stop of the local server? / Recommended: start, and stop only what the plugin started / Decision: as recommended, for a process still held (Codex).
- 2026-12-21 Q: Which model operations? / Recommended: list, details, pull, update, delete, load, unload / Decision: as recommended, plus a view of models in memory, a Remote badge and a choice of time when loading (Codex).
- 2026-12-21 Q: Pull targets? / Recommended: one server per pull / Decision: as recommended, without duplicates (Codex).
- 2026-12-21 Q: Sign-in? / Recommended: bearer token in the key store / Decision: as recommended (Codex).
- 2026-12-21 Q: Token over plain http? / Recommended: allow after a tick / Decision: refuse (Codex).
- 2026-12-21 Q: Background checks? / Recommended: once a minute / Decision: none, the status bar shows last known state with its age (Codex).
- 2026-12-21 Q: Pull cut off by a restart? / Recommended: Interrupted with Resume / Decision: as recommended (Codex).
- 2026-12-21 Q: Notification when a pull ends? / Recommended: yes, with a setting / Decision: as recommended, not after a cancel nor while the panel is open (Codex).
- 2026-12-21 Q: Technology? / Recommended: one plain page and a worker without dependencies / Decision: as recommended (Codex).
- 2026-12-21 Q: Reuse Git Control code? / Recommended: small parts with their notice / Decision: write new code in the same style (Codex).
- 2026-12-21 Q: Languages? / Recommended: English / Decision: as recommended, texts in one place (Codex).
- 2026-12-21 Q: Identity and capabilities? / Recommended: with workspace access / Decision: without workspace access (Codex).
- 2026-12-21 Q: This computer fixed at 127.0.0.1:11434? / Recommended: yes / Decision: yes (Codex).
- 2026-12-21 Q: Check the model again before deleting? / Recommended: yes / Decision: yes, with the remaining gap documented (Codex).
- 2026-12-21 Added by Codex: a servers overview, saving a server that does not answer, SSH host suggestions without contact, tunnels on demand, remote control through HTTP only, an Operations view, no plaintext token storage, tests in Orca on all three systems.
- 2026-12-21 Evidence: Orca source at v1.4.317, the window's file opening code / Decision: a tab without a project file is not possible.
- 2026-12-21 Evidence: Orca host API reference / Decision: secrets are kept in the system key store, and saving fails without one.
- 2026-12-21 Evidence: Ollama API reference / Decision: cancelled pulls continue from where they stopped, and a stream can end without a success report.
- 2026-12-21 Reviews of the draft by Codex (`gpt-6.3-astra`, high), Antigravity (`gemini-4-neon-high`) and an independent reader / Result: a token is bound to its destination and never leaves over `http`; interrupted pulls stay bound to their destination; pulls are recorded before they are requested; deletion and pulls of one model never overlap; loads got an end, a limit and Cancel; duplicate servers, SSH host characters and answer sizes are checked; Refresh, the Linux service, the person's Ollama settings and a check of the look were added; the checks per system are listed.
- 2026-12-21 Evidence: Orca source at v1.4.317, the status bar item's click handling / Decision: a plugin cannot word the message shown when its command fails.
- 2026-12-21 Approval round by Codex, delegated by the user / Result: ten of eleven open calls accepted, twelve changes asked for and made: actions bound to the destination, Orca 1.4.291 and Ollama 0.5.0 as minimum, a lost tunnel's port never reused, typed tokens cleared on an address change, `ollama serve` kept on this computer only, lists passed in parts, one identity per model name, interrupted pulls never dropped, closing noticed at once, updates that cannot be verified say so, and Orca checks on all three systems.
- 2026-12-21 Evidence: a trial of HTTP through `ssh -W` with OpenSSH on macOS (several requests over one process, a lost process ends the open request) / Decision: revision 2 replaces the forwarded port.
- 2026-12-21 Approval rounds of revision 2 by Codex, delegated by the user / Result: approved after nine rounds. Changed on the way: trust in certificates is decided by the computer on every new connection, a lost connection affects only what used it, one jump host is held to the same rules as the SSH host, and no setting of the person's SSH configuration can loosen the host key check.
- 2026-12-21 Review of revision 2 by Antigravity (`gemini-4-neon-high`) / Result: eight findings, all taken over in revision 3: a stopped Ollama and a normally closed connection behind SSH, loads beside pulls, what happens after a pull whose refresh connection was lost, several windows, no online lookup of revoked certificates, trust for one host only where the system offers it, SSH settings only where the client knows them, and two more checks per system.
- 2026-12-22 Q: What does an SSH server show whose pull or load has no answer yet (R4-S9), after the reviewers read it differently? / Recommended: Connecting until the first answer, because only an answer says that it runs / Decision: approved as revision 4, with no other change (Codex, delegated by the user).
- 2026-12-22 Evidence: in Orca 1.4.317 a closed panel's pending requests go on until their time limit, so no notification came and refreshing went on for up to two minutes, against R17-S4 and R22-S2 / Recommended: the worker asks the page before it acts, with every requirement unchanged / Decision: revision 5, approved (Codex), last with the wording after the code review of the same day.
