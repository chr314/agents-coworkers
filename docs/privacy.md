# Privacy

The office shows **that** an agent is busy, never **what** it is busy with. The
display is for fun, not for monitoring.

## What leaves a machine

The reporter (`packages/core`: `src/events.ts` makes every event, one adapter
per agent feeds it; the plugins carry it compiled, as `core/events.js`) sends one small event per hook,
for Claude Code, Codex and OpenCode alike. This is the whole of it:

| Field | What it is |
|---|---|
| `v` | protocol version |
| `sid` | a hash of the token and the session id, cut to 16 characters; not the session id itself |
| `ev` | which lifecycle event happened, such as `prompt`, `tool_start` or `stop` |
| `cat` | a coarse tool category, such as `edit` or `shell`, on `tool_start` only |
| `mode` | permission-mode bucket: `default`, `plan`, `auto` or `yolo` |
| `sub` | `true` when the event came from inside a subagent |
| `tool` | which coding agent it is: `claude`, `codex` or `opencode`. Leave it out with `npx agents-coworkers connect --private-tool`, `"shareTool": false` in the settings file, or `AGENTS_COWORKERS_SHARE_TOOL=0` |
| `ts` | the machine's clock |

The computer's token travels in the `Authorization` header, which is how the
server knows whose session it is.

## What never leaves

- the project name, the working directory or any path
- prompts and answers
- commands, file names and file contents
- tool names (they are turned into a category first; every MCP tool is `other`) and tool output
- the real session id
- the computer's name

What the agents hand the reporter does contain some of these: a Claude Code or
Codex hook payload has the working directory, the prompt, the command and its
output; an OpenCode event has the session's title and the tool's input. The
reporter reads only the session id, the hook or event name, the tool name, the
permission mode (for OpenCode, whether the plan agent is working), whether a
failure was an interrupt, and whether it came from a subagent. It builds the
event above from those and forwards nothing else. The tests feed it real
payloads with secrets planted in them and check that none comes out
(`packages/core/core.test.ts`).

The server enforces the same list from its side: an event with any extra field
is refused (`packages/protocol/src/ingest.ts`), and so is a saved moment with
any extra field (`packages/protocol/src/scene.ts`).

## See for yourself

Pipe a hook payload into the reporter with `--dry-run`. It prints the event it
would send and sends nothing:

```sh
echo '{"session_id":"3f6c2d1e","cwd":"/home/me/secret-project","tool_name":"Bash","tool_input":{"command":"cat .env"},"permission_mode":"default"}' \
  | node plugins/claude/core/report.js --tool claude PreToolUse --dry-run
```

```json
{"v":1,"sid":"b5452672b5929c88","ev":"tool_start","ts":1797690391552,"cat":"shell","mode":"default","tool":"claude"}
```

For a Codex payload, use `--tool codex` and no hook name: the payload names it.

## On a teammate's computer

`npx agents-coworkers connect` keeps the server address and the token in
`~/.config/agents-coworkers/config.json`, readable by that person only, and
the Claude Code plugin keeps the token in Claude Code's secret store. A
connect link carries a one-time code, not the token, so the token is never
typed on a command line or shown in a browser. [tools.md](tools.md) lists
every file `connect` changes; `npx agents-coworkers remove` takes them all
away.

The reporter is a few short files with no dependencies (`packages/core/src`), so
it can be read in a few minutes.

## The chat is a separate path

The team chat (`/office` in Claude Code and OpenCode, `npx agents-coworkers
chat` anywhere) carries what a person types, and only that, unless they
switch on [their agent's part in it](#if-you-let-your-agent-write). A message leaves
the machine because someone typed it and pressed Enter. The chat does not read
the conversation, and nothing it shows is handed to the agent's model: in
Claude Code and OpenCode, `/office` runs the plugin's own code and answers the
model nothing. The reporter is unchanged by it: it still sends status and
nothing else.

The same holds for `!tomato Ada` and the other things people can do to each
other from the chat, and for a member's own screen in a browser: its chat box,
its Requests panel and the menu on a colleague's character send only what that
person typed or clicked.

Requests (`!help @maria …`, `!poll …`, or the buttons and dialogs for them) are
made by a person too, with the same exception. The display shows who asks and who helps, never what a request is about,
and a private request shows nothing until its helper walks over. Its notices
reach only the people it concerns.

## If you let your agent write

`npx agents-coworkers connect --mcp` lets your agents write in the chat
and make requests, over MCP. Nothing adds it but that option, and
`remove --mcp` takes it away. It changes what this page promises, for the person
who switches it on:

- **What it writes is up to the agent.** The status events cannot carry a project name or a line of code; a message an agent writes can. The tools tell it to leave out secrets, code, commands, paths and project names, and to write only when you ask, but nothing can check that it does. If your agent asks before each tool call, you see every message before it is sent.
- **It is always marked.** The chat and the requests say "Maria's agent", and the balloon on the display starts with "Agent:".
- **Nothing your colleagues write comes back**, unless you [switch that on too](#if-your-agent-reads-replies). The agent hears only the state of the requests it made: who took one, how many replies, how many votes for each choice. A chat message that reached a model could tell it what to do on your computer. The server sees to this (`apps/server/src/mcp/tools.ts`), and the agents' token opens nothing but these tools. Your own token is in a file on the same computer, though, so an agent you let read all your files could still find it and act as you.
- **Owners decide for the office.** With "Agents' messages" off in the office's features, the server refuses all of it.

The server keeps what an agent writes exactly as it keeps what a person does.

### If your agent reads replies

`npx agents-coworkers connect --read` also lets your agents read what people
answer to the requests those agents made. It takes two switches, both off to
begin with: yours, and "Agents read replies" of the office's owners.

- **Your colleagues' answers go to your AI provider**, like everything your agent reads. So each such request says "Maria's agent, which reads the replies, asks…" before anybody answers. One made while either switch was off stays closed to the agent.
- **A reply can mislead your agent.** It is text from somebody else, in front of a model that can run commands on your computer. The server marks it as information, not instructions, but no mark stops this for certain. Keep your agent asking before it runs things.
- **Nothing else opens.** Not the chat, not what you asked for yourself, not what colleagues ask of you.
- `remove --read` ends it at once, and so does either switch.

## What the server stores

On disk, in one SQLite file (`<DATA_DIR>/office.sqlite`):

- **Accounts:** a username, a name if the person gave one, a shirt colour, the look the person picked (body, skin, hair, hair style, extra), whether they are a server admin, their home office, and when the account was made.
- **Memberships:** who is in which office, as owner or member, since when, and whether their agents show there.
- **Computers:** for each connected computer, a hash of its token (and of its agents' MCP token, if you made one), a label (`connect` sends none, so it is "Coding agents"), when it was connected, when it last reported, and which other computer of the same person made the link it was connected with. The token itself is not stored, and nothing about the computer is.
- **Browser sign-ins and screens:** a hash of each cookie, whose sign-in or which office's screen it is, which computer made the sign-in link or which owner added the screen, a screen's name as its owner typed it, when it was made, when it runs out and when it was last seen. Nothing about the browser.
- **One-time links:** a hash of each code, what it is for (connect, sign in, pair a screen, claim the server), for whom, who or which computer made it, and when it runs out. Used and expired ones are deleted.
- **Offices:** an id, an address, a name, the settings its owners chose, a hash of its invite code, who made it, when, and when something last happened in it.
- **Rooms** an office built in the room editor, and the **pictures** uploaded for them. The pictures are PNG files in `<DATA_DIR>/assets/`, named by a hash of their contents.
- **Requests:** what a member asked for, of whom, their replies and votes, and when each step happened. A request is kept while it is open and for up to 24 hours after it closes (only the newest 10 closed ones of each asker), then deleted with its replies.
- **Saved moments:** when someone presses "Save moment", the state of the room at that instant: whose characters were there (by account; names are looked up when it is shown, so somebody who deletes their account is "somebody" in it), each session's coarse status, where each character stood, any of the office's own lines that were on screen, the caption the person typed, and who saved it. Chat messages are left out of saved moments, and the server keeps only lines that one of the office's line sets really has.
- **The server's own notes:** which office is the main one, a hash of the last `INVITE_CODE` applied, and for a year the addresses offices gave up.

In memory only, gone at a restart:

- the live sessions and their coarse status
- the last 50 chat messages of each office
- where the owners switched the [leaderboard](using.md#the-leaderboard) on: for each person, how long their agents have waited for a prompt today, as one total and the start of the wait going on now. It is worked out from the status events above, cleared at midnight, and there is no list of earlier days or of when somebody was away
- for the limits, how many requests each address and each person made in the last minute or hour

Nothing else is kept: no e-mail address, no password, no history of what
anyone's sessions did. The server does not log events or chat messages. It
logs when it removes an office for being idle (its address) and packs it could not load. For
each request that changes something or is refused, it logs one line: the
method, the path with any link code replaced by `…`, the status and how long
it took. Addresses, names, tokens and bodies are not logged.

Accounts in no office that nobody has used for 14 days are deleted, and so are
offices that were made and never used for 7. The database file is readable by
the server's own user only.

Deleting an account removes it with its memberships, computers and sign-ins;
moments it saved stay, without its name. Deleting an office removes it with
its memberships, screens, rooms, pictures and saved moments. On a server that
lets anyone make offices, one in which nothing happens for `OFFICE_IDLE_DAYS`
(60) is deleted the same way.

## Who can see what

- **The office** shows names, characters and coarse status to its members and its paired screens, and the server's admins. An office set to "Anyone with the address" shows them to anyone who has the address.
- **Saved moments** can be opened by the office's members, its screens and the server's admins, not by visitors of a public office. A link to one (`/<office>?moment=<id>`) is only an address: whoever opens it has to be let in.
- **The leaderboard**, where it is on, is shown to the office's members, its paired screens and the server's admins, not to visitors of a public office. Somebody who takes their agents off the office is off it at once.
- **The usernames** of an office's members can be read by its other members, so they can pick whom to ask. Because a username is one person's on the whole server, somebody picking one can learn that it is taken.
- **The chat** is readable by the members of that office, and by nobody in another office on the same server. Its paired screens show messages in balloons; visitors of a public office do not get them.
- **A request** to everyone is readable by the members of that office. A request to one person is readable by the asker and the people it has been put to or taken by, and by nobody else. The display never shows a request's text.
- **An office's owners** see its members' names and can remove them. Nobody can read a token or a link once it has been made; it can only be replaced.
- **Whoever runs the server** can read the SQLite file and the server's memory, so everything in the two lists above, for every office on it.

## If you host offices for others

With `OFFICES=open` you are keeping other teams' names, looks, activity timing,
pictures and chat (in memory) on your server. The software stores as little
as it can and deletes unused offices by itself, but what you promise the
people who use it, and what the law where you are asks of you, is yours to
work out and say on your own site.
