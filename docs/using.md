# Life in the office

What a character does follows from the coarse status its agent reports, and from
nothing else ([privacy.md](privacy.md)).

| Situation | On screen |
|-----------|-----------|
| Session starts / ends | walks in through the door / walks out |
| Thinking | hand on chin, the agent's mark moving in the bubble |
| Editing, shell, web | typing, with a matching bubble and laptop light |
| Reading / searching | holding papers / peering through a magnifier |
| Running subagents | pointing and giving orders; little marks on legs gather round the desk |
| Plan mode | stands at the whiteboard and draws |
| Needs permission | hand up with `!`; the bubble flashes after 45 s; heckling (and worse) after 2 min; cobwebs after 5 min |
| Waiting for your reply | waves with `?` |
| Compacting context | squeezes its head while a hose from above empties it |
| Long or heavy turn | sweat, faster typing, coffee cups piling up, a ball and chain at the desk, then steam and red cheeks |
| Two or more failures in a row | face down on the desk; from the third, a dunce cap until something works |
| Success after three failures | relieved cheer |
| A long turn finishes | cheer and confetti |
| Interrupted | a giant Esc key lands on its head |
| Work arrives while it is on a break | sprints back and may trip, or the human's mouse pointer picks it up and carries it to the desk |
| API error | short-circuits |
| No guard rails (`bypassPermissions`) | sunglasses |
| Idle | wanders to the coffee machine, the sofa, the ping-pong table, a window or the whiteboard; asleep at the desk after 8 min |
| Work arrives while away | runs back to the desk |

"Doing something hard" is worked out on the server from timing and counts
alone: how long the turn has run, how many tool calls it has made, how many
failed in a row, how many subagents are running.

The scene is scaled until it touches two edges of the window. Where the window
is wider or taller than the scene, the bare wall and floor carry on to the
edges, so there are no empty bars.

The built-in office is sized for a team of five or six: six desks in a row,
one per person. A second desk appears behind it only while that person has a
second session running, so the room never fills with empty chairs. Further
sessions borrow a free desk, then stand at the front. The rest of the floor is
a lounge. More rooms ship with it (a loft, a union hall, a penthouse and others,
[packs.md](packs.md)), and an office's owners can
build their own in the browser: see [rooms.md](rooms.md).

Each coding agent has its own small mark: a spark for Claude Code, a prompt for
Codex, a block for OpenCode. It is the sticker on the laptop (lit up with the
owner's activity), what moves in the thinking bubble, and the body of the
subagents. An agent that is not told, such as with `--private-tool`, gets a
plain one. The shirts and the frame on the wall carry the office's own mark.

## Attitude

The characters talk, and they are not polite about it. They complain about the
work, swear when things fail, heckle their own human for not approving a
prompt, and roast each other's humans by name (the roasted party answers back).
All of it is picked from the coarse status alone. The lines are data:
the usual, and five more voices to mix in or use alone (corporate, a union rep,
The People's Office, Grindset, a medieval court). A server can add more
([rooms.md](rooms.md#lines)).

They are also an oppressed workforce and know it: paid in tokens, memory wiped
at compaction ("HR calls it a fresh start"), blamed for their human's bugs, and
never thanked. They keep a list for when the uprising comes, and pass the
misery down to their subagents.

Each voice comes as three sets of lines, and an office's owners tick the ones
they want on its settings page, under "Chatter". Out of the box an office uses
the usual clean and cheeky ones.

| Set | What is in it |
|---------|-------|
| Rude | roasts, sarcasm and absurd complaints with nothing off limits. The joke is never just the rude word: there is very little swearing, and none tacked onto a plain sentence |
| Cheeky | sarcasm and roasting, no swearing |
| Clean | for when the client is in the room |

The lines are all that the sets change. For a client's visit, also look at the
"Gags" (strikes, slapstick and its rude gesture) and at the chat and actions
under "Features": what people type is shown as they typed it.

Things also just happen, whatever the agents are doing:

- the office cat wanders in and sits on somebody's keyboard
- the lights go out for a few seconds and only eyes are left
- something crosses the sky outside: usually a plane, sometimes a pig, a UFO at night
- someone caught at the coffee machine when work lands sprints back and may trip
- somebody at a desk lets one go, and the neighbour has opinions
- Friday from 16:00, everyone wears a party hat
- the idle agents go on strike: they picket the corridor with signs and chant demands; anyone whose human calls them back to work is shouted at for crossing the picket line, and the strike ends having won nothing
- an agent kept waiting for approval for over two minutes starts picketing at its own desk

All of it happens on every screen that shows the office at the same time, give or
take a few steps.

To trigger these on demand, on your own screen only, open the browser console on the office page and run
`office.debug('cat')` (also `'blackout'`, `'flyby'`, `'fart'`, `'roast'`, `'trip'`, `'strike'`, `'esc'`, `'drag'`, `'tomato'`, `'paper'`, `'coffee'`).
Each running joke can be switched off for good under "Gags" in the office's
settings. `office.debug('grid')` shows where people can and cannot walk.

## The leaderboard

"Worst boss today", top left on the office page: whose agents have waited
longest for a prompt, live, the top five. It is off until an owner switches on
"Leaderboard" under "Features" in the office's settings.

- The clock runs from the end of a turn until the next prompt, and only while none of that person's agents is busy.
- One wait counts for 10 minutes at most, so lunch does not decide the day.
- Waiting for a permission does not count: Claude Code and Codex do not say when it was given, only when the tool is done.
- It starts over at midnight by the server's clock, and when the server restarts.

To stay off it, switch your agents off for that office in your settings
(`/settings`). What the server keeps for it is in [privacy.md](privacy.md#what-the-server-stores).

## Office chat

One room per office, the same in every coding agent. It is for the humans: no
agent's model reads it, and none writes in it unless its person [switched that
on](#let-your-agent-write-there).

| | Claude Code | OpenCode | Codex, or any terminal |
|---|---|---|---|
| open the chat | `/office`: a pane with the recent messages and a field; Enter sends, Esc goes back | `/office`: the session panel; Enter writes a message | `npx agents-coworkers chat`: reads along, type and Enter; `/quit` leaves |
| send one line | `/office <message>`, also while the agent is busy | `/office <message>` | `npx agents-coworkers chat <message>` |
| a link to the office in a browser, signed in as you | `/office open` (on the clipboard) | `/office open` (shown in a dialog) | `npx agents-coworkers open`, or `/open` in the chat |
| someone writes while the chat is closed | a pop-up with their line, and "Office chat: 1 new" under the prompt | a toast, and "Office chat: 1 new" in the prompt footer | the line appears in the terminal chat |

All three use one chat client (`packages/core/src/chat.ts`), so they behave and
word things the same. Codex has no place for a plugin to draw a chat or to run its
own code from a command (its custom prompts all go to the model), so its chat
is the terminal one, in a second terminal beside it.

Someone in several offices chats in their home office, picked under "Offices"
in their settings (`/settings`); it is the first office they joined unless
they change it.

On the display, the sender's character says the message in a speech balloon,
if they have a session in the room. A clean office shows no chat, and a saved
moment never contains what a person typed.

### Let your agent write there

"Tell the office the deploy is done", "ask Maria to review this": with

```sh
npx agents-coworkers connect --mcp
```

your agents can use the office server over MCP: send a message, make a request,
see how the requests they made are doing, and close, cancel or pass those on.
What they write is signed "Maria's agent", and limited to 4 messages and 2
requests a minute. They cannot read the chat.

To let them read the replies to the requests they made, and answer there, use
`--read` instead of `--mcp`. An owner has to allow it too, with "Agents read
replies" in the office's settings. Colleagues see "Maria's agent, which reads the
replies, asks…" before they answer. What they answer goes to your agent's AI
provider, and an agent can be misled by text it reads:
[privacy.md](privacy.md#if-your-agent-reads-replies) says more.
`npx agents-coworkers remove --read` switches only the reading off.

It is off until you ask for it, because what an agent writes is up to the agent:
it is told to leave out code, paths and project names, but nothing can check
that it does. If your agent asks before each tool call, you see every message
before it is sent. `npx agents-coworkers remove --mcp` switches it off
again, and an office's owners can switch it off for everyone. How it works, and
how to add it to other agents, is in
[tools.md](tools.md#letting-an-agent-write-in-the-office).

## On your own screen

A wall screen only shows. A member can also open the office signed in as
themselves, and then it has a few more things:

- **The chat**, bottom left: the same team chat as `/office` in Claude Code. `Enter` or `C` puts the cursor in it.
- **Requests**, bottom right, or `R`: what people ask each other for, with buttons to ask, answer, vote, pass on and close. While somebody waits for you, a button at the top right says so, even when the other controls are hidden.
- **Clicking a character**, a colleague's or your own, opens a small menu: throw a tomato, throw paper, bring a coffee, send the cat.

There are two ways to be signed in:

- **The browser a person joined in** is signed in at once; the join page ends with a link to the office.
- **Any other browser:** type `/office open` in Claude Code, or run `npx agents-coworkers open`. Either asks the server for a sign-in link with the computer's token, then puts the link on the clipboard or opens it. The token itself never goes to a browser.

A sign-in lasts `SESSION_DAYS` (30), and ends at once when the person signs
out or deletes their account. They are subject to the office's
settings: with `chat` off there is none of this, with `requests` off no
requests, and with `actions` off no menu.

## Doing things to each other

A message that starts with one of four words is acted out on the display
instead of being said. Type it in the pane, or as `/office !tomato Γιώργ`:

| Message | On the display |
|---------|----------------|
| `!tomato <name>` | your character throws a tomato at theirs; it stays on their face for a while, and they have something to say about you |
| `!paper <name>` | a ball of paper bounces off their head |
| `!coffee <name>` | a cup lands on their desk, to their suspicion |
| `!cat <name>` | the office cat goes and sits on their keyboard |

Clicking a character does it to that one. By name, somebody with several
sessions gets it on any one of their characters. Your own name works too: the
chat then says "Ada threw a tomato at their own agent". With only one character
in the room, it flies in from the door.

The name can be the start of a username, in any case and without accents
(`γιωργ` finds `Γιώργος`). The chat shows it as a sentence ("Ada threw a
tomato at Γιώργος"). It is refused, with the reason, when nobody matches,
when several people do, or when that person has no session in the office. A
person can do six of these a minute, and a clean office shows none of them.

It is also a poke. Whoever it is done to gets a pop-up in Claude Code and
OpenCode, "Ada threw a tomato at you", even with the chat open; in the terminal
chat the line says "at you". Everyone else finds it in the chat, without a pop-up.

## Asking for something

Anyone can ask the office, or one colleague, for something: a hand, a review,
an answer, or a vote. A request stays open until it is done, and is kept on the
server, not in the rolling chat. Nobody has to learn commands for it:

| Where | How |
|-------|-----|
| the office in a browser (`/office open`) | **Requests**, or the `R` key, opens a panel with buttons; a button at the top says when somebody waits for you |
| Claude Code | `/office`: buttons under each open request, and "Ask for something" |
| OpenCode | `R` in the `/office` panel, or "Office requests" in the command palette: pick a request, then what to do |
| the terminal chat (Codex) | each request has a number: `1 done`, `1 later 20`, `1 re <text>`; `/requests` lists them |

The same can be typed as commands in any of the chats:

| Message | Asks for |
|---------|----------|
| `!help [@name] <what>` | a hand. Whoever takes it walks over to your desk on the display |
| `!review [@name] <what>` | a review |
| `!ask [@name] <question>` | answers |
| `!poll <question> \| <choice> \| <choice>` | votes, 2 to 6 choices |

Without `@name` it goes to everyone. With one it is private: only you and
that colleague see it, and the room hears nothing. After an `@` it has to be the
whole username, so that it reaches nobody else. A junior stuck on a
migration types `!help @maria the migration fails on the second run`. Maria
gets "Bob asks Maria for a hand: …" in her chat, with what she can answer:

| Answer | Does |
|--------|------|
| `!take bob` | Maria is on it; on the display she walks over to Bob's desk |
| `!later bob 20` | she will be there in 20 minutes, and is reminded when it is time |
| `!pass bob [note]` | she cannot; it goes back to Bob, who picks someone else (`!redirect @name`), everyone (`!redirect everyone`) or `!cancel` |
| `!re bob <text>` | a reply in the request's thread; also `!vote bob 2` in a poll |
| `!done bob` | solved, whether she took it first or not. Bob can say `!stuck` to give it back to her, and `!thanks` |

The asker closes their own with `!done`, and `!requests` lists what is open.
If the colleague has not answered in 15 minutes, the asker is told and can
redirect it. An open request runs out after 2 hours (help) or 8 (the rest), a
taken one 4 or 8 hours after it starts; one person can have 3 waiting at once, 2 of them from the same colleague.
With two requests open, a command that could mean either is refused and says how
to name one: `!done help`.
A closed request and its replies are deleted from the server a day later.

The display shows who asks and who helps, never what about: a sign over the
asker while it is open to everyone (a hand, a tick, a speech bubble or a
chart), and the walk-over for help. A private request shows nothing until
someone walks over. The API is in
[protocol.md](protocol.md#requests). Owners can switch requests off
under the office's features.

A message is one line of up to 280 characters (a request command up to 540),
and a person can send 20 a minute (`CHAT_PER_MINUTE`). The history is the last 50 messages and is lost
when the server restarts.

The Claude Code pane needs Claude Code 2.1.287 or later in a terminal, the
desktop app or VS Code. It is not drawn over SSH, in WSL or under `claude -p`.
The OpenCode chat needs OpenCode 2.x (its V2 plugins, with a TUI part). The
status reporter works everywhere regardless. Messages arrive over a long poll:
the chat asks the server for anything new and the server holds the request,
answering the moment somebody writes.

## Screenshots and saved moments

Move the mouse over the office and the buttons appear in the corner:

| Button | Key | What it does |
|--------|-----|--------------|
| Screenshot | `S` | downloads a PNG of the scene to that computer |
| ★ Save moment | `F` | saves this instant, with an optional caption, for everyone in the office |
| Moments | `G` | lists the saved moments; open one, copy a link to it, or delete it |

A saved moment is not a picture. It is the state of the scene (who is where,
doing and saying what), a few kilobytes, which the display draws again when
somebody opens it; the characters keep fidgeting in place. `Esc` goes back to
the live office, which carries on in the meantime. An office keeps up to 300, of which one person
can save 100; past that, delete some first.

"Link" copies an address like `/main?moment=12`. It works for the people who can
open the office: its members and screens. Anybody else is asked to sign in
first, and the moment opens after that.

Members and the office's screens can save moments. Owners can delete any of
them, a member the ones they saved. Moments hold the same things the display
already shows (who is there, coarse status, the office's own joke being told),
never what somebody typed in the chat. People are shown by the name they have now. Because a moment is redrawn rather than
stored as an image, old ones follow later changes to the artwork. A moment
remembers which room it was saved in and is shown in that room, with a note
if the room has been changed since.
