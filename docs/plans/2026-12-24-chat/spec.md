# Chat with a model

Status: Approved 2026-12-24 (by Codex `gpt-6.3-astra`, approvals delegated by the user)
Size: full    Mode: quick    Type: feature
Source: conversation 2026-12-24 (a chat section in the plugin, to chat with a model of a server, as File-Burrito has)
Scenario format: v1
Revision: 2

This spec adds to `docs/specs/2026-12-21-ollama-manager.md` (revision 5, "the first spec"), which named chat as a non-goal that gets its own spec. Its terms (server, panel, open and closed, operation, destination, This computer) mean the same here. Where this spec changes a requirement of the first spec, the section "Changes to the first spec" says so. Everything else stays in force.

## Problem

A person who manages Ollama servers in the panel can install and load a model there, but cannot ask it anything. To try a model on a remote server they open a terminal and an SSH session, or another app that has to be set up for the same server again. File-Burrito, the owner's own macOS app, has this chat; the plugin does not (first spec, Non-goals).

## Goals

1. A person chats with any installed chat model of the server that is selected in the panel, on this computer, by address or over SSH, without setting anything up again. Known by R1-S1, R3-S1 and R13-S1.
2. A person can look at another sidebar tab while an answer is written and finds it when they come back. Known by R7-S1.
3. What is said in a chat goes to the server that the chat names and to no other place, except by a Remote model, which the chat view says before the person sends, and by a link in an answer that the person activates, whose address can hold what was said and is shown in full before (R5-S5). Known by R9 and R10.

## Non-goals

- Saved conversations, a history, search and export. Nothing of a chat is kept on disk, as in File-Burrito.
- Several conversations with one server at the same time. The panel is one narrow column.
- Images and files in a message, tool calls, system prompts, temperature and other model settings.
- Showing the thinking text of a model. It is hidden, as in File-Burrito.
- A warning when a conversation is longer than the model's context. The server leaves out the oldest messages and does not say so.
- Tables, footnotes, formulas and colored code. They are shown as the model wrote them.
- Keeping a message that was typed and not sent when Orca closes the page.
- A notification when an answer ends while the panel is closed.
- Anti-goals. The change has failed if a message reaches another server than the one the chat names, if text of a conversation is found in the plugin's storage, settings, log, notifications or status bar, if something a model writes runs as code or loads something from the network, or if a closed panel leaves an answer running that nobody can see or stop.

## Users and scenarios

1. As a developer with models on a GPU machine behind SSH, I want to ask one of them something from Orca, so that I can judge it without a terminal.
2. As a developer who just pulled a model, I want to try it at once, so that I know whether to keep it.
3. As a developer who waits for a long answer, I want to go on working in another sidebar tab, so that the answer is there when I return.

## Terms

- **Chat model**: an installed model whose capabilities, as the server lists them, include completion, or for which the server lists none.
- **Conversation**: the messages of the person, the answers to them and the selected model, for one server as it is reached now. It is the same in every window. It is empty at first. A new address, SSH host, port or token of the server, or its removal, ends it.
- **Chat view**: what the panel shows in place of its lists while the person chats: a head with a way back, the server's name, the model menu and **New chat**; the conversation; and the message field with **Send**. Each window shows its lists or the chat view on its own, always for the selected server, which is the same in every window.
- **Answer**: the text a model writes to one message. It is being written, or it has ended as complete, stopped or failed.
- **Accepted**: a message, or **Regenerate**, is accepted when the plugin has read the server's list of models for it, the selected model is in that list as a chat model and is what the page showed (Remote or not), nothing newer is known about the server's models, and one of the pages that were open when the plugin got it is still open. Before that nothing of the conversation has left the plugin, the text stays in the field, the answer that is there stays, and every window says that a message is being sent. From the moment at which the plugin has it, it counts as an answer that is being written: no other message is taken (R3-S4, R3-S6), the status bar and the row of the server show it (R7-S3, R7-S4), the server cannot be changed (R9-S3), its model is neither deleted nor unloaded (R15), and the question of **Stop Ollama** names it. Only R7 differs: with the panel closed it does not go on.

## Requirements

### R1. Ways into a chat  [Must]
WHILE the selected server is Running and has a chat model among those that the panel lists, or has a conversation that is not empty or an answer that is being written, the panel SHALL offer **Chat** for that server, and in the menu of each listed chat model while it is Running, and open the chat view from either.
#### Scenario: R1-S1 From the list
- GIVEN a selected server that is Running with two chat models
- WHEN the person activates **Chat** beside the list
- THEN the chat view opens with that server's name, a model is selected, and the message field has the focus.
#### Scenario: R1-S2 From a model
- GIVEN the same server
- WHEN the person picks **Chat** in the menu of its second model
- THEN the chat view opens with that model selected. A conversation that is there already stays, and its next message goes to that model.
#### Scenario: R1-S3 Model that cannot chat
- GIVEN a model whose capabilities the server lists without completion
- WHEN the person opens its menu
- THEN **Chat** is not offered, and the model is not in the model menu of the chat view.
#### Scenario: R1-S4 Way back
- GIVEN the chat view is open
- WHEN the person activates the way back
- THEN the panel shows its lists again, the focus is on **Chat** beside the list where that is offered, and the conversation and a running answer are not affected.
#### Scenario: R1-S5 Panel closed in the chat view
- GIVEN a window shows the chat view
- WHEN another sidebar tab is picked there and then the panel again, while the plugin keeps running
- THEN the panel shows the chat view of the selected server again. A window that showed its lists shows its lists.
#### Scenario: R1-S6 Server that is away
- GIVEN an answer is being written on an address server, the person went back to the lists, and the server's lists can no longer be read while the answer goes on
- WHEN the panel shows that server, also after it was closed and opened again
- THEN **Chat** is offered beside the server's state, and in the chat view the answer goes on and can be stopped. The same holds for a first message that is not accepted yet, as long as a page is open that was open when the plugin got it (R3-S10).
#### Scenario: R1-S7 Last chat model is gone
- GIVEN a conversation that is not empty, and a list of models without a chat model
- WHEN the panel shows the lists
- THEN **Chat** is offered, and the conversation can be read.

### R2. Choosing the model  [Must]
The chat view SHALL offer a menu with every chat model among the models that the panel lists for its server, in the order of their names, and send each message to the model that is selected when it is sent.
#### Scenario: R2-S1 First selection
- GIVEN a conversation in which no model was used or picked
- WHEN the chat view opens from **Chat** beside the list
- THEN the first chat model by name is selected.
#### Scenario: R2-S2 Last used
- GIVEN the person sent a message to the second model and went back to the lists
- WHEN the chat view of that server opens again from **Chat** beside the list
- THEN the second model is selected.
#### Scenario: R2-S3 Change in the middle
- GIVEN a conversation with one answer of the first model
- WHEN the person selects the second model and sends a message
- THEN the request names the second model and holds the whole conversation, and each answer shows the name of the model that wrote it.
#### Scenario: R2-S4 Selected model is gone
- GIVEN the selected model was deleted
- WHEN the list of models was read again
- THEN the chat view says that this model is no longer in the list, sends nothing until another one is selected, and selects none by itself.
#### Scenario: R2-S5 No chat model
- GIVEN a chat view whose server has no chat model any more
- WHEN the list of models was read again
- THEN the chat view says so and offers the way back, and the conversation stays readable.
#### Scenario: R2-S6 More models than the panel lists
- GIVEN a server with 2,001 models, of which only the last can chat, and an empty conversation without a message that waits to be accepted
- WHEN the panel shows it
- THEN **Chat** is not offered, and the note about the first 2,000 models of the first spec is shown. With a conversation that is not empty R1-S7 holds, with a message that waits R1-S6 does, and a selected model that is not among the listed ones is treated as in R2-S4.

### R3. Sending  [Must]
WHEN the person sends a message that is not blank, the plugin SHALL accept it and then send the conversation with that message to the selected model on the server that the chat view names, once. IF it cannot be accepted, THEN the plugin SHALL send nothing of the conversation, change nothing in it, and say why, with the text still in the field.
#### Scenario: R3-S1 First message
- GIVEN an empty conversation and a text in the field
- WHEN the person presses Return or activates **Send**
- THEN the plugin reads the list of models, the message stands in the conversation, the field is empty, and the server gets one chat request with the model and that message.
#### Scenario: R3-S2 Line break
- GIVEN the focus is in the field
- WHEN the person presses Shift and Return, or Return while an input method is composing a character
- THEN nothing is sent. Shift and Return adds a line break.
#### Scenario: R3-S3 Blank message
- GIVEN the field holds nothing or only white space
- WHEN the person presses Return
- THEN nothing is sent and nothing is added to the conversation.
#### Scenario: R3-S4 While an answer is written
- GIVEN an answer is being written
- WHEN the person types and presses Return
- THEN nothing is sent, and the typed text stays in the field.
#### Scenario: R3-S5 What the model gets
- GIVEN a conversation with a complete answer, a stopped answer with text, a failed answer with text, a failed answer without text, and thinking text in some of them
- WHEN the person sends another message
- THEN the request holds every message of the person and every answer with text, in their order, and neither the failed answer without text nor any thinking text.
#### Scenario: R3-S6 Two windows
- GIVEN two windows show the chat view of one server
- WHEN the person sends a message in one of them, and one in the other before that shows the first, also when the first answer has ended by then
- THEN only the first is sent. The other window says that the conversation went on, shows it, and keeps its text in its field.
#### Scenario: R3-S7 The plugin does not say whether it took the message
- GIVEN the plugin's reply to a sent message is lost
- WHEN the panel reads the conversation again
- THEN a message that was accepted is in the conversation once, unless that was discarded since, and in both cases its text has left the field. The text of one that was not accepted is still in the field. It is not sent again without the person. What the person typed in the field since stays there, and the same text sent from another window is not taken for this one. When the plugin was started again in between, it cannot say so, and the text stays. R9-S4 comes first: when the server has another address, SSH host, port or token than when the message was sent, or was removed, the text leaves the field in every case, also when the plugin was started again since.
#### Scenario: R3-S8 Too long
- GIVEN a text in the field whose request would pass Orca's limit of 64 KiB for one message in the form in which Orca counts it, for example 40,000 quotation marks
- WHEN the person presses Return
- THEN nothing is sent, the field keeps the text, and the panel says that it is too long. A text of 30,000 quotation marks is sent whole.
#### Scenario: R3-S9 Another model was selected meanwhile
- GIVEN two windows show the chat view of one server, and another model is selected in one of them
- WHEN the person presses Return or activates **Regenerate** in the other one before it shows that
- THEN nothing is sent to either model, a typed text stays in the field, an answer stays as it is, and that window shows the model that is selected now with its line of R10-S3, if it has one. The same holds when the other model is selected after that and before the message or **Regenerate** is accepted.
#### Scenario: R3-S10 Panel closed before the message is accepted
- GIVEN the server takes 3 seconds to give its list of models
- WHEN the person sends a message and closes the panel in every window after 1 second
- THEN no chat request is sent when the list arrives, also when the panel was opened again after the plugin had got the message, in the same or another window, and the conversation is as it was. The text in the field is gone with the page, as every text that was not sent.
#### Scenario: R3-S11 List cannot be read
- GIVEN a server that does not answer, or answers with an error, when its list of models is read for a message
- WHEN that reading has failed
- THEN no chat request is sent, the text stays in the field, and the panel gives the reason.

### R4. Showing the answer  [Must]
WHILE an answer is being written, the chat view SHALL show its text as it arrives, within 1 second of its arrival with the panel open in one window and within 2 seconds with two, as long as Orca takes the page's messages, except an end that can be the beginning of the server's token or of a thinking mark.
#### Scenario: R4-S1 Text arrives in parts
- GIVEN the panel is open in one window, and the server sends a part of the answer every 100 ms
- WHEN 3 seconds have passed since the first part
- THEN the text that is shown is at most 1 second behind, and nothing that was shown is lost or shown twice. While Orca refuses messages of the page because there were too many, the text can be further behind; once Orca takes them again, it catches up by itself, with nothing lost or shown twice.
#### Scenario: R4-S2 Before the first text
- GIVEN the server has not sent any text of the answer
- WHEN the chat view shows the conversation
- THEN a line says that the model has not answered yet, and that a model that is not in memory is loaded first.
#### Scenario: R4-S3 Person has scrolled up
- GIVEN the person has scrolled up in the conversation while an answer is written
- WHEN more text arrives
- THEN the place that they read does not move. At the end of the conversation the view follows the text.
#### Scenario: R4-S4 Beside a download
- GIVEN the panel is open in two windows, both with the chat view, and a pull is running
- WHEN an answer is written for 60 seconds
- THEN Orca refuses no message of the pages because there were too many, once 10 seconds have passed since the second window opened.
#### Scenario: R4-S5 Read aloud
- GIVEN a person uses a screen reader
- WHEN an answer begins and when it ends
- THEN each is said once, and the text that arrives between them is not read out piece by piece.

### R5. Formatted answers  [Must]
The chat view SHALL show an answer with these forms of Markdown and no others: headings, paragraphs, line breaks, ordered and unordered lists with levels, quotes, thematic breaks, emphasis, strong emphasis, code in a line, fenced code blocks, and links to complete `http` and `https` addresses.
#### Scenario: R5-S1 Usual answer
- GIVEN an answer with a heading, a list of two levels, strong text, code in a line and a fenced code block
- WHEN it is shown
- THEN each has its form, and the code keeps its spaces and line breaks.
#### Scenario: R5-S2 Markup of a page
- GIVEN an answer that holds `<img src=x onerror=...>`, `<script>` and `<b>`, outside and inside of code
- WHEN it is shown, also while it arrives in parts
- THEN the characters are shown, no element is made of them, no script runs, and nothing is loaded.
#### Scenario: R5-S3 Image
- GIVEN an answer that holds `![a cat](https://example.com/cat.png)`
- WHEN it is shown
- THEN nothing is loaded, and it is shown as a link with the text a cat. Without that text it shows its address. The rule for addresses is the same as for links.
#### Scenario: R5-S4 Code block without an end
- GIVEN an answer whose code block has begun and has no closing fence yet
- WHEN more text arrives
- THEN what follows the opening fence is shown as code until the closing fence arrives.
#### Scenario: R5-S5 Link
- GIVEN an answer with a link to an `https` address
- WHEN the person activates it
- THEN Orca is asked to open that address in the browser. Before that nothing is opened, and the full address can be read by pointing at the link or giving it the focus, also when the model put words of the conversation into it. It holds `[token]` in place of the server's token. When Orca does not open it, the panel says so.
#### Scenario: R5-S6 Link of another kind
- GIVEN an answer with links and images to `javascript:`, `JavaScript:`, `file:`, `data:`, `orca:` and `mailto:` addresses, to `//example.com`, `/path` and to text that is no address
- WHEN it is shown
- THEN each is plain text that cannot be activated, and Orca is never asked to open one.
#### Scenario: R5-S7 Narrow panel
- GIVEN a panel 280 pixels wide and an answer with a code line of 200 characters and a word of 200 characters
- WHEN it is shown
- THEN the code block scrolls within itself, the word is broken, and the page does not scroll sideways.
#### Scenario: R5-S8 Message of the person
- GIVEN the person sent a message with Markdown and markup in it
- WHEN it is shown
- THEN its characters and line breaks are shown as typed.

### R6. Copying  [Must]
The chat view SHALL offer **Copy** on each ended answer with text, which copies the text as the model wrote it but without the server's token (R13-S2), and on each code block, which copies its code.
#### Scenario: R6-S1 Answer
- GIVEN an ended answer with a heading and a list
- WHEN the person activates its **Copy**
- THEN the clipboard holds the Markdown of the answer without any thinking text, and the button says Copied.
#### Scenario: R6-S2 Code block
- GIVEN an answer with two code blocks
- WHEN the person activates **Copy** on the second
- THEN the clipboard holds the code of the second and neither its fences nor the name of its language.
#### Scenario: R6-S3 Clipboard refused
- GIVEN the browser refuses to copy
- WHEN the person activates **Copy**
- THEN the panel says so, and the button does not say Copied.

### R7. Answers go on without the panel  [Must]
WHILE an answer is being written, the plugin SHALL go on with it when the panel is closed, another server is selected or the chat view is left.
#### Scenario: R7-S1 Another sidebar tab
- GIVEN an answer is being written
- WHEN the panel is closed, the server sends the rest, and the panel is opened again
- THEN the chat view shows the whole answer as complete.
#### Scenario: R7-S2 Two servers
- GIVEN an answer is being written on one server
- WHEN the person selects another server and sends a message there
- THEN both answers are written, each in the conversation of its own server.
#### Scenario: R7-S3 Seen from outside
- GIVEN an answer is being written and the panel is closed
- WHEN the person looks at the status bar
- THEN its number counts the answer, and no text of the chat is in the item or its tooltip.
#### Scenario: R7-S4 Seen in the list of servers
- GIVEN an answer is being written on a server
- WHEN the panel shows its lists, with this or another server selected
- THEN the row of that server says that it is answering.
#### Scenario: R7-S5 The plugin stops
- GIVEN a conversation with an answer that is being written
- WHEN the plugin stops and starts again while a page stays open
- THEN the request to the server has ended with the plugin, the conversation is empty, and that page says that the chat ended because the plugin was started again.
#### Scenario: R7-S6 Orca stops
- GIVEN the same conversation
- WHEN Orca quits and is started again
- THEN the request has ended, and the conversation is empty. Nothing says that there was one, because nothing of it was kept.

### R8. Stopping  [Must]
WHEN the person activates **Stop** or presses Escape in the chat view while an answer is being written, the plugin SHALL end that answer's request to the server within 2 seconds after Orca has passed the wish on, and keep the text that arrived, marked as stopped.
#### Scenario: R8-S1 Stop in the middle
- GIVEN an answer with some text is being written
- WHEN the person activates **Stop**
- THEN the connection of that request is closed within 2 seconds, the text stays with the mark Stopped, and a next message can be sent.
#### Scenario: R8-S2 Before the first text
- GIVEN the server loads the model and has sent nothing
- WHEN the person presses Escape
- THEN the request ends the same way, and the answer is shown as stopped without text.
#### Scenario: R8-S3 Escape with something open
- GIVEN an answer is being written and a menu or a dialog is open over the chat view
- WHEN the person presses Escape
- THEN only that closes, and the answer goes on.
#### Scenario: R8-S4 Escape at rest
- GIVEN no answer is being written
- WHEN the person presses Escape in the field
- THEN nothing is lost and the chat view stays.
#### Scenario: R8-S5 Orca takes no more messages
- GIVEN the pages of the plugin have used up Orca's messages while an answer is written
- WHEN the person activates **Stop**
- THEN the chat view says at once that it is stopping, and the wish is passed on as soon as Orca takes it, without another action of the person, for as long as the page is there. When the page is closed before that, the answer goes on, the status bar counts it, and the panel shows it with **Stop** when it is opened again.
#### Scenario: R8-S6 Another answer meanwhile
- GIVEN the answer that a window shows has ended, and another one is being written that it does not show yet
- WHEN the person activates **Stop** in that window
- THEN the other answer goes on.
#### Scenario: R8-S7 Before the message is accepted
- GIVEN the server has not given its list of models for a message or for **Regenerate** yet
- WHEN the person activates **Stop** or presses Escape
- THEN no chat request is sent, the text is in the field, and the conversation is as it was. That holds from when Orca has passed the wish on. When Orca keeps it back until the message is accepted, R8-S5 holds for the answer.

### R9. The right server  [Must]
The plugin SHALL keep one conversation for each server and send nothing of it, and nothing typed for it, to another server, to another destination or with another token.
#### Scenario: R9-S1 Another server is selected in another window
- GIVEN the chat view of one server is open with a text in its field
- WHEN another server is selected in another window
- THEN the chat view shows the name, the models and the conversation of that server, with its own field. When the first server is selected again in the same page, its text is in the field again.
#### Scenario: R9-S2 Sent in that moment
- GIVEN the same change, and the person presses Return before the page shows it
- WHEN the message arrives at the plugin
- THEN it goes to the server that the page named when it was sent.
#### Scenario: R9-S3 Server with an answer that is being written
- GIVEN an answer is being written on a server
- WHEN the person tries to remove that server or to change its address, SSH host, port or token
- THEN the plugin refuses and names the answer, which is not affected.
#### Scenario: R9-S7 Conversation began while the form was open
- GIVEN the form for a server, or the question before its removal, was opened while its conversation was empty
- WHEN a message is accepted in another window and its answer ends
- THEN the form or the question says now that such a change ends the chat. When the person confirms a removal or a new address, SSH host, port or token before it says so, nothing is changed or removed, and the panel says that a chat began. A new name alone is saved (R9-S5).
#### Scenario: R9-S4 Server was changed
- GIVEN a conversation with a server
- WHEN its address, SSH host, port or token is changed, or it is removed
- THEN the conversation is discarded, the text in the field of every window is removed, and nothing of either is sent to the new destination or with the new token. While there is a conversation that is not empty, the form for the server says beforehand that such a change ends the chat, and the question before the removal says it, too. The text stays only in a page that saw no such change, because it was paused and the plugin was started again meanwhile, and only when the server has the same address, SSH host, port and token again as when the page last saw it, so that it would go nowhere else (R3-S7).
#### Scenario: R9-S5 Server was renamed
- GIVEN a conversation with a server
- WHEN only its name is changed
- THEN the conversation stays and the chat view shows the new name.
#### Scenario: R9-S6 Sent before the page shows the change
- GIVEN a text in the field of one window, and the token or the address of the server is changed in another
- WHEN the person presses Return in the first window before it shows the change
- THEN nothing is sent to either destination, and the panel says that the server was changed.

### R10. What stays private  [Must]
The plugin SHALL keep conversations in its memory only and write no text of them to its storage, its settings, its log, a notification or the status bar.
#### Scenario: R10-S1 After a chat
- GIVEN a conversation with a message, an answer, thinking text and a failed answer whose error repeats the message, each with a word that is found nowhere else
- WHEN the storage, the settings, the log, the notifications and the status bar items of the plugin are searched for these words
- THEN none is found.
#### Scenario: R10-S2 Unencrypted server
- GIVEN a server with an `http` address whose host is not `localhost`, an IPv4 address in `127.0.0.0/8` or `[::1]`, for example `http://127.example.com:11434`
- WHEN its chat view is shown
- THEN a line above the field says that messages to this server are not encrypted.
#### Scenario: R10-S3 Model that runs elsewhere
- GIVEN the selected model is one that its server passes on to another host (the badge Remote of the first spec)
- WHEN the chat view is shown
- THEN a line above the field says that messages to this model leave the server, with the conversation so far. It is there as soon as the model is selected, before anything is sent.
#### Scenario: R10-S4 Nothing to say
- GIVEN This computer, an `http` server at one of the hosts that R10-S2 leaves out, an SSH server or an `https` server, and a model that is not Remote
- WHEN the chat view is shown
- THEN neither line is there.
#### Scenario: R10-S5 Model became Remote
- GIVEN the page shows a model that is not Remote, and the worker has read a list in which that name is Remote
- WHEN the person sends a message before the page shows that
- THEN nothing is sent, the text stays in the field, and the line of R10-S3 is shown.
#### Scenario: R10-S6 Model became Remote unseen
- GIVEN a model that is not Remote in the last list that the worker has read, and that became Remote on the server since
- WHEN the person sends a message or activates **Regenerate**
- THEN it is not accepted: nothing of the conversation is sent, the text stays in the field, the last answer stays as it is, the panel says that this model now passes messages on, and the line of R10-S3 is shown. The person can then send it.

### R11. New chat  [Must]
WHEN the person activates **New chat**, the plugin SHALL discard the conversation of that server after a confirmation and end an answer that is being written.
#### Scenario: R11-S1 Confirmed
- GIVEN a conversation with an answer that is being written
- WHEN the person activates **New chat** and confirms
- THEN the request to the server ends within 2 seconds after Orca has passed the wish on, the conversation is empty in every window, and the selected model stays.
#### Scenario: R11-S2 Not confirmed
- GIVEN the same conversation
- WHEN the person closes the question
- THEN nothing changes and the answer goes on.
#### Scenario: R11-S3 Empty conversation
- GIVEN an empty conversation
- WHEN the chat view is shown
- THEN **New chat** cannot be activated.
#### Scenario: R11-S4 Message to the old conversation
- GIVEN the conversation was discarded in one window
- WHEN another window sends a message before it shows that
- THEN nothing is sent, the text stays in the field, and that window shows the empty conversation.
#### Scenario: R11-S5 Conversation went on meanwhile
- GIVEN the question is open in one window, and in another a message is sent or **Regenerate** is activated
- WHEN the person confirms before the first window shows that, also when it is not accepted yet
- THEN nothing is discarded, what was sent goes on, and the panel says that the conversation went on.
#### Scenario: R11-S6 Before the message is accepted
- GIVEN a conversation that is not empty, and the server has not given its list of models for a further message or for **Regenerate** yet
- WHEN the person activates **New chat** and confirms in a window that shows that it waits
- THEN no chat request is sent, the conversation is empty, and the text of a message is still in its field. That holds from when Orca has passed the wish on. When Orca keeps it back until the message is accepted, R11-S1 holds, and the message or the new answer goes with the conversation. A first message is ended with **Stop** (R8-S7).
#### Scenario: R11-S7 Orca takes no more messages
- GIVEN the pages of the plugin have used up Orca's messages
- WHEN the person activates **New chat** and confirms
- THEN the chat view says at once that the conversation is being discarded, and the wish is passed on as soon as Orca takes it, without another action of the person, for as long as the page is there. It is about the conversation as the person saw it at the confirmation, with its last answer and the message or **Regenerate** that waited to be accepted, if there was one. That one goes with it, whether it still waits, was accepted (R11-S6) or was not. When any other message or **Regenerate** waits or was accepted since, R11-S5 holds, and that one goes on. When its reply is lost, it is not sent again, and the page reads what became of it.

### R12. Answering again  [Must]
WHILE no answer is being written, the chat view SHALL offer **Regenerate** on the last answer, which sends the conversation before it to the selected model and puts the new answer in its place.
#### Scenario: R12-S1 Another answer
- GIVEN a conversation of two messages and two answers, and another model was selected since
- WHEN the person activates **Regenerate**
- THEN the request names the selected model and holds the first message, the first answer and the second message, and the new answer takes the place of the last one.
#### Scenario: R12-S2 After a failure
- GIVEN the last answer failed or was stopped, with or without text
- WHEN the person activates **Regenerate**
- THEN the same message is sent again and is in the conversation once.
#### Scenario: R12-S3 Earlier answers
- GIVEN a conversation with two answers
- WHEN the chat view shows it
- THEN **Regenerate** is on the last one only.
#### Scenario: R12-S4 No longer the last one
- GIVEN a window shows an answer as the last one, and another window has sent a further message since
- WHEN the person activates **Regenerate** in the first window, also when the further answer has ended
- THEN nothing is discarded and nothing is sent, and the panel says that the conversation went on.
#### Scenario: R12-S5 Cannot be sent
- GIVEN the selected model is gone, is being deleted or became Remote, the server is not Running, or its list of models cannot be read
- WHEN the person activates **Regenerate**
- THEN the last answer stays as it is, nothing is sent, and the panel says why.

### R13. Every kind of server  [Must]
The plugin SHALL chat with This computer, address servers with and without a token, and SSH servers under the rules of the first spec for connections, tokens, certificates and redirects.
#### Scenario: R13-S1 Over SSH
- GIVEN an SSH server with a chat model
- WHEN the person sends a message
- THEN the list of models that is read for it and the answer come through one process of the system's SSH client, which is that message's own and ends with the answer, and no port is opened on this computer. So both come from the same machine, also when the SSH settings name another one for the host by then. When the connection closes between the two, no text is sent over another one, and the answer is shown as failed with that reason.
#### Scenario: R13-S2 With a token
- GIVEN an `https` server with a saved token, whose answer and error texts hold that token
- WHEN the person sends a message
- THEN the request carries the token to that server only, and in what the chat view shows, in what **Copy** gives and in later requests it is replaced by `[token]`. That holds also when it arrives split over several parts, at whichever place, and no beginning of it is shown before it is known not to be the token. An answer that is stopped or fails at such a beginning ends before it.
#### Scenario: R13-S3 Redirect
- GIVEN a server that answers the chat request with a redirect
- WHEN the person sends a message
- THEN it is not followed, the message goes nowhere else, and the answer is shown as failed with that reason.
#### Scenario: R13-S4 SSH name leads to another machine
- GIVEN a conversation with an SSH server, and the SSH settings, as they are read before the connection for a message starts, give its name another host name, user, port or way there than for the last message, or give a jump host on that way another one, by a change of the person or because they depend on the network
- WHEN the person sends a message or activates **Regenerate**
- THEN it is not accepted: nothing of the conversation and no typed text is sent, both stay, and the panel says that the name now leads to another machine and that a new chat is needed there.

### R14. When it fails  [Must]
IF a chat request fails or its answer ends early, THEN the plugin SHALL keep the text that arrived, show the answer as failed with the reason, and send nothing again by itself.
#### Scenario: R14-S1 Error of the server
- GIVEN a server that answers with an error, at once or after some text
- WHEN the error arrives
- THEN the server's message is shown under the text that arrived, and **Regenerate** is offered.
#### Scenario: R14-S2 Early end
- GIVEN an answer with some text
- WHEN the connection closes before the server said that the answer is complete
- THEN the answer is shown as failed and says that the connection was closed.
#### Scenario: R14-S3 Silence
- GIVEN an answer with some text
- WHEN the server sends neither text nor thinking text for 2 minutes, also when it sends lines without either
- THEN the request is ended and the answer is shown as failed with that reason.
#### Scenario: R14-S4 Model that takes long to load
- GIVEN the server loads the model first
- WHEN it sends its first text or thinking text after 9 minutes
- THEN the answer goes on. Without either for 10 minutes it fails with that reason.
#### Scenario: R14-S5 Model is gone on the server
- GIVEN the model was deleted on the server a moment ago
- WHEN the person sends a message
- THEN it is not accepted, the panel says that this model is no longer in the list, and no other model is asked. A model that goes after the list was read gives a failed answer with the server's error.
#### Scenario: R14-S7 Model can no longer chat
- GIVEN the name of the selected model stands for another model since the last list, and the server lists capabilities for it without completion
- WHEN the person sends a message or activates **Regenerate**
- THEN it is not accepted, and the panel says that this model cannot chat. From a server that lists no capabilities it is accepted, and R14-S1 holds.
#### Scenario: R14-S8 Changed while the list is read
- GIVEN the list that is read for a message comes late, and meanwhile an update of the model has ended and read a list of its own
- WHEN the late list arrives
- THEN it does not count, and the list is read again before the message is accepted.
#### Scenario: R14-S6 Server cannot be used
- GIVEN a chat view with a conversation
- WHEN the server is no longer Running
- THEN the conversation stays readable, the chat view shows the server's state with the reason and the next step of the first spec, and nothing can be sent until the server runs again.

### R15. Beside other work on a model  [Must]
IF a deletion or an unloading of a model and an answer of the same model on the same server would run at the same time, THEN the plugin SHALL refuse the later one and name the earlier one.
#### Scenario: R15-S1 Delete during an answer
- GIVEN an answer of a model is being written
- WHEN the person confirms its deletion or activates **Unload**
- THEN nothing is deleted or unloaded, and the panel says that this has to wait for the answer. **Delete** in the menu of the model says so before it asks.
#### Scenario: R15-S2 Message during a deletion
- GIVEN a model is being deleted
- WHEN the person sends a message to it
- THEN nothing is sent, the text stays in the field, and the panel names the deletion.
#### Scenario: R15-S3 Update and load
- GIVEN an update or a load of a model is running
- WHEN the person sends a message to that model
- THEN it is sent.
#### Scenario: R15-S4 Stop Ollama during an answer
- GIVEN an answer is being written on This computer
- WHEN the person activates **Stop Ollama**
- THEN the confirmation names the answer. An answer that began meanwhile and that the question does not name yet keeps Ollama running.

### R16. Limits  [Must]
IF the text of an answer passes 256 KB, or the text that a message would send, itself included, 2 MB, THEN the plugin SHALL end that answer or refuse the next message and say why.
#### Scenario: R16-S1 Answer without an end
- GIVEN a model that repeats itself without an end
- WHEN its text passes 256 KB
- THEN the request ends, the text stays, and the answer is shown as failed because it was too long.
#### Scenario: R16-S2 Thinking without an end
- GIVEN a model that only sends thinking text
- WHEN that passes 1 MB
- THEN the request ends, and the answer is shown as failed because it was too long.
#### Scenario: R16-S3 Long conversation
- GIVEN a conversation whose messages and answers hold, with the text in the field, more than 2 MB in UTF-8
- WHEN the person sends a message
- THEN nothing is sent, the text stays in the field, and the panel says that a new chat is needed. **Regenerate** sends less than was sent before and is not refused for this.
#### Scenario: R16-S4 Long conversation is shown
- GIVEN a conversation of nearly 2 MB
- WHEN the panel opens
- THEN the whole conversation is shown, in as many messages as Orca's limits of 1 MiB and 10,000 objects for each need in the form in which Orca counts them, also when one answer alone needs several. The same holds for a conversation of 5,000 messages and answers of one character each.

### R17. Thinking  [Must]
WHILE a model sends thinking text, separately or between `<think>` and `</think>` at the start of its answer, the chat view SHALL show the word Thinking in its place and never the text.
#### Scenario: R17-S1 Separate
- GIVEN a server that sends thinking text in a field of its own and then the answer
- WHEN both arrive
- THEN Thinking… is shown until the first text of the answer, and no thinking text is shown or copied at any time.
#### Scenario: R17-S2 In the answer
- GIVEN an answer that begins with `<think>`, with each mark split over two parts
- WHEN it arrives
- THEN it is the same as in R17-S1, and no part of a mark is shown.
#### Scenario: R17-S3 Marks later in the text
- GIVEN an answer about HTML that holds `<think>` after its first words
- WHEN it is shown
- THEN those characters are shown.
#### Scenario: R17-S5 Token that is part of a mark
- GIVEN a server whose saved token is `think`, and an answer that begins with `<think>hidden</think>visible`, in one part or split at any place
- WHEN it arrives
- THEN hidden is not shown, and visible is.
#### Scenario: R17-S6 Thinking without an end mark
- GIVEN an answer that begins with `<think>` and some words and holds no `</think>`
- WHEN it is stopped, fails, or ends as complete
- THEN none of these words is shown, copied or sent with a later message, and the answer is one without text. When it is complete, R17-S4 holds.
#### Scenario: R17-S4 Only thinking
- GIVEN an answer that ends as complete with thinking text and no other
- WHEN it has ended
- THEN the chat view says that the model gave no answer.

### R18. Numbers of an answer  [Should]
WHEN an answer is complete, the chat view SHALL show the number of its tokens, the tokens per second and the total time, as far as the server reported them.
#### Scenario: R18-S1 All numbers
- GIVEN a server that reports 120 tokens in 4 seconds and a total time of 6.2 seconds in a last line that has no text
- WHEN the answer is complete
- THEN a line under it reads 120 tokens, 30.0 tokens/s and 6.2 s.
#### Scenario: R18-S2 No numbers
- GIVEN a server that reports none of them
- WHEN the answer is complete
- THEN the line is absent.

### R19. Look and keyboard use  [Must]
The chat view SHALL follow R25 of the first spec, with the message field and its buttons always in view.
#### Scenario: R19-S1 Low and narrow panel
- GIVEN a panel 280 pixels wide and 400 pixels high and a long conversation
- WHEN the chat view is shown
- THEN the head, the field, **Send** or **Stop** and a part of the conversation are in view, and only the conversation scrolls.
#### Scenario: R19-S2 Keyboard only
- GIVEN no mouse
- WHEN the person opens the chat, selects a model, sends a message, stops the answer, copies it, regenerates it and goes back
- THEN each step works, and the focus is never lost.
#### Scenario: R19-S3 Long message
- GIVEN the field is empty
- WHEN the person types 30 lines
- THEN the field grows to at most a third of the panel's height and then scrolls within itself.

## Changes to the first spec

| Requirement of the first spec | Change |
|---|---|
| Non-goal "Chat with a model" | It is met by this spec. |
| R2-S5 (server with a running operation) | An answer that is being written counts as a running operation there (R9-S3). |
| R2 (changing a server), R2-S6 (removal) | The question before it says that the chat ends, while there is one (R9-S4). A removal, and a new address, SSH host, port or token, that is confirmed before the panel says so is refused (R9-S7). |
| R4 (SSH processes) | The connection of an answer counts as that of an operation. |
| R10-S3 (Stop during an operation) | The confirmation names answers, too (R15-S4). |
| R19 (deletion), R21 (unloading) | Both wait for an answer of the model that is being written, too (R15-S1). |
| Constraint: an action is not sent again when Orca refuses it | **Stop** and **New chat** of a chat are (R8-S5, R11-S7). Each names what it is about, so it does nothing a second time. |
| R22 (no unseen traffic) | An answer that is being written counts as a running operation: with the panel closed, its own request goes on and no other is sent for it. The list of models that is read before a message is accepted needs the open panel. Reading the conversation in the panel sends nothing to a server. |
| R23 (status bar) | The number counts answers that are being written (R7-S3). |
| R24 (data from servers) | An answer is shown with the forms of R5 in place of plain text. Everything else in R24 holds for it: no element comes from markup in a text, no script runs, and an answer line that passes 1 MB ends the request. |

The constraint about connections changes with it: each answer has a connection of its own, as each pull and each load has, so the lists are read while an answer is written.

An answer is not an operation in the other senses of the first spec. It is not listed under Operations, not saved, not found as Interrupted after a restart, and it gives no notification.

## Constraints and assumptions

- Ollama 0.5.0 or later. `POST /api/chat` takes the whole conversation and answers in lines, the last with `done: true` and the numbers of R18 in nanoseconds; an error after the first line comes as a line with `error` (Ollama `api/types.go` and `server/routes.go`, v0.5.0 and v0.40.23, read 2026-12-24).
- The list of installed models names capabilities in newer releases (`api/types.go` at v0.40.23) and not in 0.5.0. A model without them is offered for a chat, and the server's error says it if it cannot (R1-S3, R14-S1).
- The request names no time to keep the model in memory and does not ask for thinking to be switched on or off, so the server's own settings hold (agent's call: Load of the first spec sets the time).
- Orca takes 120 messages in 10 seconds from all pages of a plugin together, 64 KiB each, and gives answers of at most 1 MiB and 10,000 objects (Orca authoring guide; Orca source at v1.4.317). One update of the text costs one message, with a pause of 0.4 seconds times the number of windows, as for the state in the first spec.
- Orca keeps the worker of a plugin with a status bar item running while the plugin is enabled (Orca source at v1.4.317), so a conversation in memory outlives a closed panel. It ends with Orca, with an update of the plugin and with a restart of the worker.
- Orca opens a link only after a click or a key press, in its desktop app only, and asks the person before it opens a host for the first time (Orca host API, `shell.openExternal`).
- The page cannot use the browser's clipboard interface in Orca, so copying uses the way that the first version uses for commands.
- Each answer has a connection of its own, as each load does. The list of models that is read before a message is accepted comes over the same connection, and the lists in the panel take over what it says. An address server that closes that connection after the list gets the message over a new one to the same address, under the same checks; an SSH server does not (R13-S1). A model that is changed on the server in the moment between the two is not noticed, because a request names a model only by its name. Over SSH each message is one process more, so a hardware key that asks for a touch asks for each message (agent's call: the rules for connections of the first spec stay as they are).
- A server is what its address or its SSH name stands for on this computer, as in the first spec. A conversation holds in addition to what the SSH settings made of the name when its last message was accepted (R13-S4), because settings can depend on the network. A first message goes to the machine that gives the list for it, also when its text was typed while the name led to another one, or stayed in the field after **New chat**. The settings are read right before the SSH process starts, which reads them itself, so a change in the moment between the two is not noticed, neither for a first message nor for a conversation. That the network gives another machine for the same host name cannot be seen by the plugin; over SSH that has to be a machine whose host key this computer knows, and over `https` one with a valid certificate for the name.
- A page can be opened between the moment in which a message is sent and the one in which the plugin gets it, some 100 ms, or longer while Orca keeps messages back. It then counts as one that was open, as for a deletion in the first spec.
- 256 KB for an answer, 1 MB of thinking text, 2 MB for a conversation, 2 minutes without text after the first text or thinking text and 10 minutes before it are chosen by the agent. File-Burrito's 2 minutes for both would end the loading of a large model, for which the plugin's own Load waits 10 minutes.

## Decisions

- D1. The chat is a view of the panel that takes the place of the lists. Alternatives considered: a section below the models, which leaves some lines of height beside servers and models; a second panel, whose own page would need the servers, their states and the selection again. Decided by: agent's call.
- D2. One conversation for each server as it is reached now, with the selected server deciding which one is shown. Alternatives considered: one conversation for the whole plugin with a menu of servers, in which one change of the menu would send a conversation to another machine. Decided by: agent's call.
- D3. Conversations are in the worker's memory only. Alternatives considered: in the page, which Orca removes when another sidebar tab is picked; in the plugin's storage, which writes private text to the disk. Decided by: agent's call, as in File-Burrito.
- D4. An answer goes on when the panel is closed and is counted in the status bar. Alternatives considered: ending it with the panel, which loses an answer at each look at another sidebar tab. Decided by: agent's call, as in File-Burrito for a tab in the background.
- D5. The page asks for what is new in the text, in a request of its own that the worker holds until there is something, for 25 seconds at the longest, and which counts from where the page is. A request that ends without news, is lost or is refused by Orca is followed by another from the same place, and never sends anything to the server. Alternatives considered: the lists of the first version, which need two messages for an update and cut texts at 2,000 characters; messages that the worker pushes, which Orca can drop, so that a way to read again is needed in any case. Decided by: agent's call.
- D6. A small renderer of its own for the forms of R5, which only makes elements and text nodes. Alternatives considered: a Markdown library, which is a dependency and makes HTML that has to be cleaned; plain text, which is hard to read for code. Decided by: agent's call.
- D7. An answer blocks only the deletion and the unloading of its model. Alternatives considered: blocking everything, so that a long update would keep the installed model from being used. Decided by: agent's call.
- D8. `<think>` counts only at the start of an answer. Alternatives considered: everywhere, which would hide text of an answer about such marks. Decided by: agent's call, against File-Burrito.
- D9. A page names the last message or answer that it shows, with **New chat** also the one that it shows as waiting, and with a message or **Regenerate** also the model and whether that is Remote, with everything that it wants done to a conversation, and the worker refuses what no longer fits. Alternatives considered: the last wish counts, with which a window that is behind discards or adds to something the person has not seen. Decided by: agent's call, after the review of revision 1.
- D11. The list of models is read over the connection that then carries the message, as long as the server keeps it open. Alternatives considered: the connection for reading, which can still lead to the machine that an SSH name stood for earlier. Decided by: agent's call, after the fourth review.
- D12. When the SSH settings give a name another machine, only a conversation is held back (R13-S4). Alternatives considered: binding the lists, the texts in the fields, open questions, pulls and deletions to one machine, too, which changes what a destination is in the whole plugin and is a piece of work of its own. Decided by: Codex, approvals delegated by the user, after the seventh review.
- D10. A line says that a model is Remote, and nothing asks again before the conversation goes to it. Alternatives considered: a question at each change to such a model, which asks for what the line has just said. Decided by: agent's call, as in File-Burrito.

## Risks

- The SSH settings give a name another machine while the panel is open -> the lists, a pull, a load, a deletion and a first message follow the name as each connection is made, as in the first version. A deletion looks at the name and the digest of the model right before it, and the connection can be made anew between the two. A conversation is not sent when the change is seen (R13-S4). Treating such a change as a changed destination everywhere is proposed as a piece of work of its own.
- A message reaches the wrong server after a change of the selection or the address -> each message carries the server, the destination, the conversation, the last answer and the model that the page showed, and the worker refuses what no longer holds (R9, R3-S9, R11-S4, R12-S4). A changed token ends the conversation although the destination stays.
- A model writes markup, a link or an image that acts on the person -> no markup is read, images are links, only `http` and `https` links can be activated, and Orca asks before it opens a new host (R5).
- The text of an answer uses up Orca's messages, and the rest of the panel stands still -> one message for an update, and a test with two windows and a pull (R4-S4).
- An answer that nobody waits for keeps a server busy -> the status bar and the row of the server show it, **Stop** and **New chat** end it, and R14 and R16 give it an end.

## Verification

- R2, R3, R7 to R16, R17 on the worker's side: tests of the worker against the stand-in Ollama server, which gets a script for a chat (text in parts, thinking, an error line, an early end, silence, no end), and the stand-in SSH client, on macOS, Linux and Windows.
- R13-S2 and R13-S3: with the HTTPS stand-in of the first version, the token split at every place over two parts with a pause between them.
- R1 to R6, R7-S1, R7-S4 to R7-S6, R8-S2 to R8-S5, R8-S7, R9-S1, R9-S4 to R9-S7, R10-S2 to R10-S6, R11, R12, R14-S1, R14-S6, R14-S7, R15-S1, R15-S4, R16-S4, R17 to R19: the real page in a headless browser at 280, 400 and 700 pixels, light and dark, by keyboard and mouse, with contrast measured.
- R4-S4: two pages on one worker behind the test's stand-in for Orca's limit.
- R5: a table of texts and the elements they give, among them every scenario of R5, the same texts cut at every character, and texts of 256 KB with many opening marks, which are drawn within 1 second.
- D5: a page whose request ends several times before the first line of an answer shows that answer without an action of the person.
- R4-S5: the page's status line holds the beginning and the end once each and nothing of the text between them. What a screen reader makes of it is not checked and is named as pending in `docs/verification.md`.
- R10-S1: storage, settings, log, notifications and status bar items of the stand-in for Orca are searched.
- No test and no check sends a message to an Ollama of the person, because that loads a model there. A check with a real Ollama and a check inside Orca with one stay pending until the owner agrees, and the README says so.
- Inputs no scenario covers: a line that is no JSON fails the answer; an unknown field is ignored; a line without text, thinking text, an error or `done` changes nothing, and the time of R14-S3 and R14-S4 goes on; an answer that asks for a tool is complete without text and is shown as R17-S4.

## Scenario history v1

### Highest issued

| Requirement | Highest issued |
|---|---|
| R1 | 7 |
| R2 | 6 |
| R3 | 11 |
| R4 | 5 |
| R5 | 8 |
| R6 | 3 |
| R7 | 6 |
| R8 | 7 |
| R9 | 7 |
| R10 | 6 |
| R11 | 7 |
| R12 | 5 |
| R13 | 4 |
| R14 | 8 |
| R15 | 4 |
| R16 | 4 |
| R17 | 6 |
| R18 | 2 |
| R19 | 3 |

### Retired scenarios

| ID | Revision retired | Reason | Successor |
|---|---|---|---|

## Appendix: interview record

The user asked for this feature on 2026-12-24 and named File-Burrito's chat as the example. Approvals are delegated to Codex (`gpt-6.3-astra`, high), so there were no rounds with the user, and every open decision is an agent's call for that approval.

- 2026-12-24 Evidence: File-Burrito's chat spec, its view and its model / Decision: taken over are the model menu with a change in the middle, one conversation in memory, New chat with a question, Stop, Regenerate on the last answer, hidden thinking, formatted answers with Copy, the lines about remote models and `http`, and the numbers of an answer.
- 2026-12-24 Evidence: Orca source at v1.4.317, workers with a status bar item stay / Decision: a conversation can live in the worker's memory (D3).
- 2026-12-24 Evidence: Orca source at v1.4.317, the budget of a page's messages / Decision: one message for an update of the text (D5).
- 2026-12-24 Evidence: Ollama `api/types.go` at v0.5.0 and v0.40.23 / Decision: capabilities come with the list in newer releases only, so a model without them is offered.
- 2026-12-24 Q: what differs from File-Burrito? / Recommended: one conversation per server, 10 minutes before the first line, `<think>` only at the start / Decision: as recommended (agent's call).
- 2026-12-24 Evidence: reviews of the first draft by Codex `gpt-6.3-astra` and Antigravity `gemini-4-neon-high` / Decision: the token over several parts, stale windows, a changed token, limits as Orca counts them, the way back to a running answer and the list of allowed links were added (`docs/plans/2026-12-24-chat/reviews/spec-review-1.md`).
- 2026-12-24 Evidence: second review by both / Decision: the model that the page shows goes with each message, the list of models is read before each, and the thinking marks are found before the token is replaced (`docs/plans/2026-12-24-chat/reviews/spec-review-2.md`).
- 2026-12-24 Evidence: third review by both / Decision: a message counts only when the list of models was read for it, and before that nothing changes, so a refusal takes neither a text nor an answer away (`docs/plans/2026-12-24-chat/reviews/spec-review-3.md`).
- 2026-12-24 Evidence: fourth review (Antigravity: no findings, Codex: 7), advice on the state before a message is accepted / Decision: such a message counts as an answer that is being written, except that it needs the panel, and the list comes over the connection of the message (`docs/plans/2026-12-24-chat/reviews/spec-review-4.md`).
- 2026-12-24 Evidence: fifth review (Codex: 6, Antigravity: 2) / Decision: what holds before a message is accepted counts from when the plugin gets the wish, and lines without text do not keep an answer alive (`docs/plans/2026-12-24-chat/reviews/spec-review-5.md`).
- 2026-12-24 Evidence: Codex withheld its approval, because OpenSSH settings can depend on the network, so an SSH name can lead to another machine without a change by the person / Decision: a conversation is held to what the settings made of the name (R13-S4).
- 2026-12-24 Evidence: sixth review, of what changed after the fifth (Codex: 5, Antigravity: no findings) / Decision: New chat is passed on again as Stop is and a form that is open says when a chat began (`docs/plans/2026-12-24-chat/reviews/spec-review-6.md`).
- 2026-12-24 Evidence: seventh review (Codex: 6, Antigravity: 5). Most high findings are about rules of the draft that bound lists and texts to the machine behind an SSH name / Decision: these rules are taken out again, and what stays open is under Risks and Constraints (Codex, delegated by the user). The others were taken over (`docs/plans/2026-12-24-chat/reviews/spec-review-7.md`).
- 2026-12-24 Evidence: eighth review (Codex: 4, Antigravity: 4) / Decision: the way to an SSH server includes that of a jump host, and a New chat that is passed on late ends only what the person saw (`docs/plans/2026-12-24-chat/reviews/spec-review-8.md`).
