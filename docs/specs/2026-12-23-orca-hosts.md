# Hosts that Orca is connected to

Status: Approved 2026-12-23 (by Codex `gpt-6.3-astra`, approvals delegated by the user)
Size: full    Mode: quick    Type: feature
Source: conversation 2026-12-23. In release 0.1.0 an Ollama on an SSH host that Orca is connected to was not listed. The diagnosis of the same day: the list holds This computer and the added servers, and nothing else.
Scenario format: v1
Revision: 6

This spec adds to `docs/specs/2026-12-21-ollama-manager.md` (revision 5, "the first spec"; the same text as `docs/plans/2026-12-21-ollama-manager/spec.md`), which stays in force. It changes none of its requirements. Its terms (This computer, added server, SSH settings, the panel, the form for a server) mean the same here.

## Problem

A person whose Orca works on an SSH host that runs Ollama opens the panel and sees only This computer. Nothing tells them that the host has to be added by hand, and every fresh install starts with an empty list. Evidence, 2026-12-23, release 0.1.0 in Orca 1.4.317 on macOS: Orca named the host as a connected SSH host, the person's SSH settings named it too, and the panel listed one server.

## Goals

1. A person sees the SSH hosts that Orca is connected to in the panel without typing, and has one as a server after confirming a form that is filled in already. Known by R1-S1, R2-S1 and R2-S2, in tests and once in Orca with a real host.
2. Offering a host contacts no machine. Known by R2-S4.

## Non-goals

- Checking a connected host for Ollama before the person adds it. It would open SSH connections to hosts that the person never gave to the plugin.
- Adding a host without the person confirming the form. Orca gives a plugin the name of a host and no address, so the plugin cannot know that the same name in the SSH settings is the same machine. The person can.
- Hosts whose name the SSH settings do not hold, names that carry a user or a port, and Orca servers that are paired with this Orca. The system's SSH client could not reach them by that name.
- Following Orca's connections while the panel stays open. The offers are what Orca said at the latest read; Refresh reads again.
- A way to hide an offered host. A host leaves the list when it is added or when a read no longer reports it as connected.
- Moving added servers from a development copy of the plugin to an installed one. Only a developer's machine has both.
- Another meaning of This computer, and any change of the selection. R1-S2 and R1-S3 of the first spec stay.
- Anti-goals. The change has failed if offering a host starts an SSH process or sends a request to it, if a server is added without the person saving the form, if a host is offered that the latest read of Orca's hosts did not report as connected, or if a failure of Orca's own list hides or blocks the added servers.

## Users and scenarios

As a developer whose Orca works on an SSH host that runs Ollama, I want that host offered in the panel, so that I manage its models without finding out that it has to be added and typing its name.

## Requirements

### R1. Offered hosts  [Must]
WHILE the panel is open, the plugin SHALL list under the heading Connected in Orca, below the added servers, each host that the latest read of Orca's hosts reported as a connected SSH host, that the names read from the person's SSH settings hold in the same spelling, that the form for a server would take as an SSH host without a user, without a port and without changing its spelling, and that is the host of no added SSH server, each with its name, the words In your SSH settings, and an Add control.
#### Scenario: R1-S1 A connected host is offered
- GIVEN Orca is connected to the SSH host `box`, the SSH settings have a host `box`, no added server has that host, a server other than This computer is selected, and Orca passes the page's messages on without delay
- WHEN the person opens the panel and Orca's command line answers within 1 second of being asked
- THEN within 2 seconds of that answer the heading Connected in Orca shows one row `box` with an Add control, and the selected server is the one that was selected before.
#### Scenario: R1-S2 A host that is added already
- GIVEN an added SSH server whose host is `box`, with any user, any SSH port and any Ollama port
- WHEN the panel opens while Orca is connected to `box`
- THEN no row `box` is offered, and without another offered host the heading is absent.
#### Scenario: R1-S3 What is not offered
- GIVEN Orca reports each of these and nothing else by the same name: an SSH host it is not connected to, an Orca server it is paired with, a connected SSH host whose name the SSH settings do not hold, a connected `Box` where the SSH settings hold only `box`, and connected hosts named `box:2222`, `alice@box`, `[::1]` and `box` with a space before and after, which the SSH settings hold in exactly that spelling
- WHEN the panel opens
- THEN none of them is offered. A connected `::1` without brackets that the SSH settings hold is offered, because the form takes it unchanged. An added server keeps its row whatever Orca reports.
#### Scenario: R1-S4 Several connections with one name
- GIVEN Orca reports two SSH connections named `box`, either one of them or both connected
- WHEN the panel opens
- THEN `box` is offered once.
#### Scenario: R1-S5 Refresh reads again
- GIVEN the panel is open, and Orca then connects to `box` and leaves `old`, which was offered
- WHEN the person activates Refresh
- THEN `box` is offered and `old` is not, in every window that shows the panel. Before Refresh the rows are those of the latest read.
#### Scenario: R1-S6 A slow answer
- GIVEN Orca answers the read after 5 seconds
- WHEN the panel opens
- THEN the added servers are listed and usable during those 5 seconds, and the offered hosts appear when the answer is there.
#### Scenario: R1-S7 Closing and opening again
- GIVEN `box` was offered, and the panel is then closed in every window while no operation runs
- WHEN 10 minutes pass and the panel opens again
- THEN during those 10 minutes the plugin did not read Orca's hosts and started no program for it, and after the opening no host is offered until a read that began after it has answered. What was read before the closing, and the answer of a read that was under way at the closing, count no more. The one exception is that of the first spec (R22): a word that a page sent before it closed and that Orca delivers late still counts for the read it was asked for, so that read can start, and what it brings counts no more.
#### Scenario: R1-S10 A second window
- GIVEN `box` is offered in one window
- WHEN the panel opens in a second window
- THEN nothing is offered in either window until the read of that opening has answered, or a read that began after it (R3-S3), and that answer decides for both. The added servers stay listed and usable in both windows meanwhile.
#### Scenario: R1-S8 Many hosts
- GIVEN Orca is connected to 25 hosts that qualify, `Zebra` and `box` among 23 names that begin with `a`
- WHEN the panel opens
- THEN the first 20 in the order of their names are offered, with a line that says 5 more are not shown and can be added with Add server. Names are put in order by their lower-case form, code unit by code unit, and two that differ only in case by their own spelling, so `box` comes before `Zebra`. When a server is added or removed, the 20 and the number in the line are worked out again from all hosts that qualify.
#### Scenario: R1-S9 The added servers change
- GIVEN `box` is offered in two windows, and Orca passes their messages on without delay
- WHEN a server with the host `box` is added in one of them, and later removed
- THEN within 3 seconds of each change the row `box` is gone, and back, in both windows, without another read of Orca's hosts. With more messages than Orca passes on at once, the change comes later and is not lost.
### R2. Adding an offered host  [Must]
WHEN the person activates the Add control of an offered host, the panel SHALL open the form for a new server with SSH chosen, the host filled in with the offered name, port 11434, and a line that says that Orca gave only this name and that the SSH settings of this computer decide which machine it is, and SHALL add nothing before the person saves that form.
#### Scenario: R2-S1 The form opens filled in
- GIVEN `box` is offered
- WHEN the person activates Add, by pointer or by keyboard
- THEN the form for a new server is open with SSH chosen, `box` as the SSH host, 11434 as the port and the line about the SSH settings, no server was added, and the row `box` is still offered behind it.
#### Scenario: R2-S2 Save
- GIVEN that form is open for `box`
- WHEN the person saves it
- THEN `box` is an added server as the first spec has it for a new SSH server (R2, R4, R5): its row shows its state, and its version when it runs; the selection does not change; and when the person selects it, the panel shows its models or, when it cannot be used, the reason and the command where the first spec gives one. It is no longer offered, and it can be changed and removed like any added server.
#### Scenario: R2-S3 Cancel, or other values
- GIVEN that form is open for `box`
- WHEN the person closes it without saving
- THEN nothing was added, and `box` is offered as before. A person who changes the host, the port or the name before saving gets the server the form shows.
#### Scenario: R2-S4 Offering contacts nothing
- GIVEN `box` is offered, no added server uses `box` as its host or on its way to its host, the panel stays open for 10 minutes, and the person opens the form with Add and closes it again
- WHEN the person neither saves nor activates Test connection
- THEN the plugin started no SSH process for `box` and sent it no request. With added servers that do use `box`, the plugin starts as many SSH processes and sends as many requests as it does with the same servers and no offer.
#### Scenario: R2-S5 What the form refuses
- GIVEN `box` is offered and an added server that is reached by address has the name `box`
- WHEN the person saves the form as it opened
- THEN the form shows the first spec's message that the name is in use at the name, nothing is added, and `box` is still offered.
#### Scenario: R2-S6 Another window adds the host meanwhile
- GIVEN the form is open for `box` in one window, as it opened
- WHEN a server with the host `box` is added in another window
- THEN the form stays open with what the person typed, and the row behind it goes (R1-S9). Closing the form adds nothing, and `box` is not offered. Saving the form follows the first spec's rules for a new server (R2): when the other server has the name `box`, the form shows at the name that the name is in use; when it has another name and the same user, SSH port and Ollama port, the form shows at the host that this server is listed already; and when it differs in user, SSH port or Ollama port and has another name, the form's server is added beside it.
#### Scenario: R2-S7 Focus after the form
- GIVEN the person opened the form for `box` by keyboard
- WHEN the form has closed and the list of offered hosts has followed what was saved
- THEN the focus is on the Add control of `box` when that row is still there. When it is gone, whether before the form closed or after it, the focus is on the Add control of a host that is still offered, and without one on Add server. At no moment is the focus on nothing.
### R3. When Orca's hosts cannot be read  [Must]
IF the latest read of Orca's hosts fails, THEN the plugin SHALL show This computer and the added servers as it does without this change, with no offered host, no heading Connected in Orca and no message.
#### Scenario: R3-S1 No answer when the panel opens
- GIVEN Orca's command line is missing, ends with an error, gives something that is no list of hosts, or does not answer within 15 seconds
- WHEN the panel opens
- THEN the added servers are listed and usable as before, no host is offered, and no error is shown.
#### Scenario: R3-S2 A failed Refresh
- GIVEN `box` is offered
- WHEN the person activates Refresh and that read fails
- THEN `box` is no longer offered, and the refresh of the selected server ends as it does without this change.
#### Scenario: R3-S3 An older read
- GIVEN the read of the opening is still under way and the person activates Refresh, in this or another window
- WHEN the read of Refresh has its result first, and the older read ends after it
- THEN only the read of Refresh counts, whichever way each of the two ended: `box` is offered when the read of Refresh reported it, also when the older read then fails or answers without it, and is not offered when the read of Refresh failed or answered without it, also when the older read then answers with it. A read counts as later by when it began.
#### Scenario: R3-S4 Too many names in the SSH settings
- GIVEN the SSH settings hold 1,001 names, `box` last, where the plugin collects at most 1,000 for the suggestions of the form
- WHEN the panel opens while Orca is connected to `box`
- THEN `box` is not offered, and Add server still takes it. A host is offered exactly when the suggestions of the form hold its name: a name or a file that this reader skips for its size does not keep the names after it out.
## Constraints and assumptions

- The manifest allows Orca 1.4.291 and later. Orca 1.4.317 lists its hosts through its command line with a kind, a name and, for an SSH host, whether it is connected; it gives no address, user or port, and two SSH hosts can have one name (read on 2026-12-23). An SSH host of Orca is a target saved in Orca under a name (its command line calls it a "saved SSH target"), so the same name in the SSH settings need not be the same machine. An Orca that cannot list its hosts falls under R3.
- The plugin gets no new right: the four it has stay as they are (manifest of release 0.1.0).
- Port 11434 is Ollama's default, as in the first spec.
- The rules of the first spec for a new server (R2), for SSH servers (R4), for versions (R5), for a closed panel (R22: a page has to have said that it is there before anything is done for it), for data from outside (R24: a name from Orca reaches the page as text only) and for look and keyboard use (R25) hold for an offered host, for the form it opens and for the server it becomes.
- The names of the SSH settings are those the form for a server already suggests, read from files with the same limits, and compared with Orca's names letter for letter (agent's call: the system's SSH client tells `Box` from `box`).
- Qualifying hosts are first freed of doubles, then put in the order of their names (R1-S8), then cut to 20 (agent's call for the number and the order: a longer list pushes the models out of a 280 pixel panel, and an order by code units is the same on every system and in every language).
- The times of R1-S1 and R1-S9 hold while Orca passes messages on without delay, the SSH settings can be read without waiting, and the plugin counts at most four windows as showing the panel: it spaces its answers to a window by 0.4 seconds for each of them, because Orca limits the messages of all windows together (first spec, Constraints). A window whose panel was closed counts until the plugin has noticed, which can take 13 seconds, and a pause that began while more windows counted runs to its end. The first spec says how long a page can take to count as there (R22 and its Constraints, up to 3 seconds in a busy window), and that time comes before the read.
- One rule orders all reads, of every window: a read that began later counts, and the result of an earlier one is dropped, whether it is an answer or a failure. When the panel is closed in every window, nothing that was read counts any more.
- Orca's hosts are read when a panel opens and when the person refreshes, not on a timer (agent's call: connecting to a host in Orca is rare, and each read starts a program).
- The version becomes 0.2.0 (agent's call: a new capability for the person, nothing that worked changes).

## Decisions

D1. Connected hosts are offered and not checked. Alternatives considered: check each one for Ollama while the panel is open, which lost because it connects to hosts the person never gave to the plugin and adds states for hosts without Ollama; add them without asking, which lost because the list of added servers is the person's. Decided by: agent's call. Source: interview record, line 2.
D2. The names come from the command line of the Orca that runs. Alternatives considered: Orca's interface for plugins, which names the host of a project only by an id and would need a new right; Orca's own files, whose form is private. Decided by: agent's call. Source: interview record, line 3.
D3. Only names that the SSH settings hold, as plain host names, are offered. Alternatives considered: offer every name, which lost because the system's SSH client reaches only what its settings or the network name; offer names with a user or a port, which lost because the form would read `box:2222` as the host `box` on port 2222 and not as the entry of that name. Decided by: agent's call. Source: interview record, lines 4 and 7.
D4. Add opens the form filled in, and the person saves it. Alternative considered: add the host with one activation, which lost in review because Orca gives no address, so nothing shows that the name in the SSH settings is the machine Orca is connected to, and the first spec counts acting on another server than the one shown as failure. Decided by: agent's call. Source: interview record, line 7.
D5. The offers are what the latest read said. Alternatives considered: read on a timer, which lost because every read starts a program and R22 of the first spec keeps a closed panel silent; a time beside each row, which lost because Refresh is one activation away. Decided by: agent's call. Source: interview record, line 7.

## Verification

- R1, R3: tests of the worker with a stand-in for Orca's command line and with SSH settings of the test, on macOS, Linux and Windows.
- R1, R2: the real page in a headless browser at 280 and 400 pixels, light and dark, with Add activated by keyboard, in two pages for R1-S9.
- R2-S4, R1-S7: tests that count the programs the plugin starts and the requests the stand-in servers get.
- Once in Orca on macOS with a real SSH host that Orca is connected to: offered, the form filled in, saved, its row Running, and after selecting it its models.
- R2-S7: the three ways the form closes (saved, closed, closed after another window added the host), by keyboard, each looked at after the list has followed.
- Inputs no scenario covers: a name longer than 255 characters is not offered; a host that Orca reports without a name, or with a name that is no text, is not offered; an answer with more than 1,000 hosts is treated as a failed read.

## Scenario history v1

### Highest issued

| Requirement | Highest issued |
|---|---|
| R1 | 10 |
| R2 | 7 |
| R3 | 4 |

### Retired scenarios

| ID | Revision retired | Reason | Successor |
|---|---|---|---|

## Appendix: interview record

- 2026-12-23 Evidence: diagnosis in the conversation (installed plugin without saved data, list built from This computer and the added servers, Orca's host list names the host as connected) / Decision: the cause is a missing capability, not a fault of the release.
- 2026-12-23 Q: offer connected hosts, or check them for Ollama and list those that answer? / Recommended: offer, connect only after the person acts / Decision: offer (agent's call; the person asked for a fix for production and delegated approvals to Codex).
- 2026-12-23 Evidence: Orca 1.4.317, its command line and the types of its interface for plugins / Decision: the command line is the source of the names; it gives no address.
- 2026-12-23 Evidence: the plugin's SSH servers use the system's SSH client with the person's settings (first spec, R4) / Decision: only names of the SSH settings are offered.
- 2026-12-23 Q: one activation, or the form filled in? / Recommended: one activation with port 11434 / Decision: one activation (agent's call), replaced by line 7.
- 2026-12-23 Q: can an offered host be hidden? / Recommended: no / Decision: no (agent's call), listed under Non-goals.
- 2026-12-23 Evidence: two independent reviews of the first draft (Codex, Antigravity), each finding checked against the code and Orca's command line / Decision: Add opens the form filled in instead of adding at once; names with a user or a port are not offered; the offers are a snapshot of the last read, emptied by a failed read; the first spec is cited at revision 5.
- 2026-12-23 Evidence: second reviews of both reviewers, each finding checked against the code / Decision: one rule orders all reads; closing every window empties the offers; the order of names and the host rule are exact; what a saved offer shows follows the first spec, with the selection unchanged; a form that is open while another window adds the host stays open; focus after the form is defined.
- 2026-12-23 Evidence: third reviews of both reviewers (4 findings), each checked against the code / Decision: what saving an open form gives after another window added the host follows the first spec's checks in their order (name, then place); focus is judged after the list has followed; the scenario about the limits of the SSH settings names only the limit that keeps a name out.
- 2026-12-23 Evidence: review of the plan by both reviewers: the worker keeps a closed page until it has asked it, so a panel that opens in another window cannot be told from a second window without asking the first / Decision: revision 2, R1-S10 says that the first window is asked before its offers count for the second.
- 2026-12-23 Evidence: third review of the plan by both reviewers: asking the first window whether it is still there left ways for a closed window's offers to come back (a late answer, a third window, a list the page had read before) / Decision: revision 3, R1-S10: a window that opens empties the offers in every window until its own read has answered. The offers are away for the time of one read, and nothing has to be asked.
- 2026-12-23 Evidence: fourth review of the plan (Codex): a read after Refresh can overtake the read of an opening; a page's word can arrive after it closed; the pause between answers grows with the number of windows / Decision: revision 4: R1-S10 follows the rule of the read that began last, R1-S7 names the first spec's exception for a late word, and the times hold for up to four windows.
- 2026-12-23 Evidence: fifth review of the plan (Codex): the pause between answers counts the pages that the plugin still keeps, also of a panel that was closed a moment ago / Decision: revision 5: the four windows of the Constraints are those that the plugin counts.
- 2026-12-23 Evidence: sixth review of the plan (Codex): a pause between answers is set when it begins and is not shortened when windows close / Decision: revision 6: the Constraints say so.
