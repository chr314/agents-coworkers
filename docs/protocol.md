# Protocol

Three parts talk to each other:

```
reporter  --POST /api/events-->  server  --WebSocket /api/offices/<office>/stream-->  office page
```

The reporter that ships here (`packages/core`) serves Claude Code, Codex and
OpenCode, but the server does not depend on that. Anything
that can send the events below over HTTP puts a character in the office. This
page is for writing a reporter for another agent, and for writing another
display or chat client. [tools.md](tools.md) has what each agent reports.

The types live in `packages/protocol/src`; `api.ts` has every request and
answer body of the API. The protocol version is `1`.

## Who is asking

| How | Who uses it |
|---|---|
| `Authorization: Bearer <token>` | a computer: the reporter, the plugin's chat, the npx package. A token belongs to one account and is made when a connect link is traded ([below](#connecting-a-computer)) |
| the `acw_session` cookie | a person's browser, signed in |
| the `acw_screen` cookie | a browser paired as one office's wall screen |

A token wins over a cookie. An unknown token is refused at once (`401`,
`bad_token`), whatever the request. A request without a token that changes
something must come from the server's own pages, signed in or not: one a
browser marks as cross-site, or whose `Origin` names another site, is refused
(`403`). Tools send neither header and are not affected. A request body is
JSON, sent as `Content-Type: application/json`; any other type is refused
(`415`, `not_json`), as a form on another site could send one without asking.

Every error has the same body:

```json
{ "error": { "code": "invalid", "message": "Some of that is not right", "problems": ["you.name: needs a letter or two"] } }
```

`message` is written for a person; `problems`, when there are any, names each
field that is wrong. Common codes: `signed_out` (401), `forbidden` (403),
`not_found` (404), `invalid` and `invalid_json` (400), `too_large` (413),
`not_json` (415), `slow_down` (429). A body is refused as `too_large` as soon
as it passes a route's limit, whether or not it said its length.

## Reporting status

One request per event:

```
POST /api/events
Authorization: Bearer <token>
Content-Type: application/json

{"v":1,"sid":"b5452672b5929c88","ev":"tool_start","cat":"shell","mode":"default","tool":"codex","ts":1797690391552}
```

| Field | Required | Value |
|---|---|---|
| `v` | yes | `1` |
| `sid` | yes | 16 lower-case hex characters that stand for one session (see below) |
| `ev` | yes | one of the events in the next table |
| `cat` | no | coarse tool category, with `tool_start`: `edit`, `read`, `search`, `shell`, `web`, `subagent`, `plan`, `other` |
| `mode` | no | permission mode: `default`, `plan`, `auto`, `yolo` |
| `sub` | no | `true` when the event came from inside a subagent |
| `tool` | no | which coding agent: `claude`, `codex`, `opencode`, `gemini`, `cursor`, `other`. Left out when the person keeps it private |
| `ts` | yes | the reporter's clock, milliseconds since the epoch |

The body is checked strictly. **Any other field makes the server refuse the
event**, so a reporter cannot send a project name, a path or a command by
accident.

A reporter never says which office: the session shows in every office the
token's owner is a member of, except those where they switched "Show my
agents" off.

### The session id

`sid` must stay the same for the life of a session and must not be the tool's
real session id. The reporter uses the first 16 hex characters of
`sha256("<token>:<session id>")`. Any stable 16 hex characters will do.

### Events and what the server makes of them

The server keeps one small state per session and tells the displays when it
changes.

| `ev` | Meaning | Result |
|---|---|---|
| `session_start` | a session opened or resumed | the character appears, idle; never resets a session that is already there |
| `session_end` | the session closed | the character leaves |
| `prompt` | the person sent a prompt | state `thinking`; the turn starts; tool count and failure streak reset |
| `tool_start` | a tool call began | state `working`, activity = `cat` (or `other`); tool count +1 |
| `tool_end` | a tool call succeeded | state `thinking`; failure streak resets; after 3 or more failures in a row, a `relief` moment |
| `tool_fail` | a tool call failed | state `thinking`; failure streak +1; from the second in a row, a `facepalm` moment |
| `permission_wait` | waiting for the person to approve something | state `blocked` |
| `idle_wait` | idle and nudging the person for input | state `asking`, if it was idle |
| `stop` | the turn finished | state `idle`; a `celebrate` moment if the turn took 3 minutes or 25 tool calls |
| `stop_fail` | the turn ended in an error | state `idle`; a `short_circuit` moment |
| `interrupt` | the person interrupted | state `idle`; a `startled` moment |
| `subagent_start` / `subagent_stop` | a subagent started or finished | subagent count +1 / -1 |
| `compact_start` / `compact_end` | context compaction began or ended | state `compacting`, then back to what it was |

Other rules:

- **Unknown sessions.** Any event but `session_end` for a `sid` the server has not seen creates the session, so a reporter need not send `session_start` first.
- **Subagent work.** A `tool_start`, `tool_end` or `tool_fail` with `sub: true` shows the parent as delegating (`working`, activity `subagent`) when it was idle, and otherwise changes nothing.
- **Order.** Events may arrive out of order. One whose `ts` is older than the newest seen for that session does not change the state; counters and `session_end` always apply.
- **Late events.** For 2 minutes after a `session_end`, only a `session_start` brings that session back.
- **Silence.** A session that is busy and silent for `STALE_MINUTES` (20) is put to idle. One silent for `EXPIRE_MINUTES` (180) leaves; an idle one whose `tool` cannot say it has closed (`opencode`, `other`) leaves after `QUIET_EXPIRE_MINUTES` (45).

### Answers

| Status | `code` | When |
|---|---|---|
| 204 | | taken |
| 400 | `invalid_json`, `invalid` | the body is not JSON, or does not match the table above |
| 401 | `bad_token` | no token, or one the server does not know |
| 413 | `too_large` | the body is over 2000 bytes |
| 415 | `not_json` | the body is not sent as `application/json` |
| 429 | `slow_down` | more than `RATE_PER_MINUTE` (600) events from this person in a minute |
| 429 | `too_many_sessions` | this person already has `MAX_SESSIONS_PER_PERSON` (24) sessions in an office |

A reporter should never hold up or disturb the session it reports on: send in
the background, use a short timeout, and ignore every failure.

### How the reporter fills the fields for Claude Code

The plugin runs `core/report.js --tool claude <Hook>` (its copy of the core)
from these hooks, in the background except SessionEnd; the table is
`CLAUDE_HOOKS` in `packages/core/src/adapters/claude.ts`. Codex and OpenCode are
in [tools.md](tools.md).

| Claude Code hook | `ev` |
|---|---|
| SessionStart | `session_start` |
| SessionEnd | `session_end` |
| UserPromptSubmit | `prompt` |
| PreToolUse | `tool_start` |
| PostToolUse | `tool_end` |
| PostToolUseFailure | `tool_fail` (sent as `tool_end` when the failure was the person interrupting) |
| PermissionRequest | `permission_wait` |
| Notification (`idle_prompt`) | `idle_wait` |
| Stop | `stop` |
| StopFailure | `stop_fail` |
| Interrupt | `interrupt` |
| SubagentStart / SubagentStop | `subagent_start` / `subagent_stop` |
| PreCompact / PostCompact | `compact_start` / `compact_end` |

Tool names become categories on the person's machine and are not sent:

| `cat` | Tools |
|---|---|
| `edit` | Edit, Write, MultiEdit, NotebookEdit |
| `read` | Read |
| `search` | Glob, Grep, LS, ToolSearch |
| `shell` | Bash, PowerShell, BashOutput, KillShell, Monitor |
| `web` | WebFetch, WebSearch |
| `subagent` | Agent, Task, Workflow |
| `plan` | EnterPlanMode, ExitPlanMode, TodoWrite, AskUserQuestion |
| `other` | everything else, including every MCP tool |

| `mode` | Claude Code permission mode |
|---|---|
| `default` | default |
| `plan` | plan |
| `auto` | acceptEdits, auto, dontAsk |
| `yolo` | bypassPermissions |

`sub` is set when the hook payload carries an agent id, except on the two
subagent events themselves.

## The display stream

A display opens a WebSocket and only listens:

```
GET /api/offices/<office>/stream
```

It is open to whoever may see the office: its members, its paired screens,
the server's admins, and anyone when the office is set to "Anyone with the
address". Anyone else is refused before the upgrade, with an ordinary error
answer. So is a socket opened from a page on another site (`403`), and one
past `STREAMS_PER_OFFICE` (50) open in the office or `STREAMS_PER_ADDRESS`
(20) from the same address (`429`; members and screens are counted each by
themselves, visitors by address and up to half of the office's). A display only
ever hears about its own office, and only listens: one that sends is closed.

Each frame is one JSON message. Every message carries `now`, the server's
clock in milliseconds.

| `t` | Other fields | Meaning |
|---|---|---|
| `snapshot` | `agents: AgentView[]` | everyone in the office; sent once when the socket opens |
| `agent` | `agent: AgentView` | a session appeared or changed |
| `gone` | `id` | a session left |
| `moment` | `id`, `moment` | a one-off: `celebrate`, `relief`, `facepalm`, `startled`, `short_circuit` |
| `chat` | `personId`, `text` | a person said this in the team chat, or their agent did (`text` then starts with `Agent: `); not sent to visitors of a public office |
| `act` | `personId`, `targetId`, `agentId`, `action` | a person did something to a colleague, or to themselves, from the chat: `tomato`, `paper`, `coffee`, `cat`. `agentId` is which of the target's characters it happens to |
| `requests` | `requests`, `solved` | every [request](#requests) the display may show, `{ id, kind, personId, takenBy, startsAt }` each, never its text; sent when the socket opens and whenever one changes. `solved`: the ids just solved |
| `leaderboard` | `people` | the [leaderboard](using.md#the-leaderboard), `{ personId, name, color, total, since }` each: the milliseconds counted so far today, and when the wait going on now began (or `null`), which counts for 10 minutes at most. `total` is below zero when that wait began before midnight. Sent when the socket opens and whenever a clock starts or stops, only while the feature is on, and not to visitors of a public office |
| `office` | | the office's settings or its room changed; load the office again |
| `ping` | | every 25 seconds, to keep the connection open |

An `AgentView` is all a display knows about a session:

| Field | Value |
|---|---|
| `id` | opaque, stable for the life of the session |
| `personId`, `name` | whose session it is, by the name they gave or else their username (negative ids are the pretend people of `DEMO`) |
| `color` | shirt colour, `#rrggbb` |
| `look` | the look the person picked (`rig`, `skin`, `hair`, `hairStyle`, `accessory`), or `null` |
| `tool` | which coding agent, or `null` when the person keeps it private |
| `state` | `idle`, `thinking`, `working`, `blocked`, `asking`, `compacting` |
| `activity` | the tool category while `working`, otherwise `null` |
| `mode` | `default`, `plan`, `auto`, `yolo` |
| `since` | server time the current state began |
| `joinedAt` | server time the session appeared |
| `turnStartedAt` | server time the current turn began, or `null` |
| `toolCount`, `failStreak`, `subagents` | counters |
| `seat` | which of the room's `desks` it sits at, counted from 0; past the last desk, a place to stand |

The server never says who walks where. Every display works that out by itself
from the messages, the server's clock and dice that depend on the office's id,
so they all show nearly the same: the same breaks in the same places, the same
cat at the same desk. Somebody may still be a few steps further on one screen
than on another, and one opened in the middle of a strike or a visit from the
cat does not show that one.

A display also reads, as the same viewer:

- `GET /api/offices/<office>`: the office (`id`, `slug`, `name`), its `settings`, what the asker is there (`viewer`: `owner`, `member`, `admin`, `screen` or `visitor`) and who they are (`me`, or `null`).
- `GET /api/packs`: every pack the server offers, and `GET /packs/<pack>/<file>` for their files ([packs.md](packs.md)).
- `GET /api/offices/<office>/rooms/<id>` and `GET /api/offices/<office>/assets/<hash>.png`: the office's own room, when its `settings.room` is `@<id>`, and its pictures.
- Saved moments, [below](#saved-moments).

## The team chat

The chat is a separate path from the reporter. A message exists only because a
person typed it, or let [their agent](#an-agents-own-calls) write it. Only members of the office may read or write, with their
token or their signed-in browser.

| Request | Answer |
|---|---|
| `GET /api/offices/<office>/chat` | `{ "me": {id, name}, "messages": [...], "requests": [...] }` with the messages the server still remembers (the last 50, in memory only) and the [requests](#requests) this person may see |
| `GET /api/offices/<office>/chat?after=<id>&wait=<seconds>` | the messages newer than `<id>`; when there are none the request is held open for up to `wait` seconds (25 at most) and then answers with an empty list |
| `POST /api/offices/<office>/chat` with `{"text":"..."}` | `201` and the stored message |
| `POST /api/offices/<office>/chat` with `{"action":"tomato","targetId":12}` | the same as typing `!tomato <name>`, for a client that knows exactly who was picked. With `agentId` (an `AgentView`'s `id`) it happens to that one of their characters |

A message is `{ id, personId, name, color, text, at }`, plus `action` and
`targetId` for something done to a character. Ids grow with every message,
also across a server restart. Text is one line of at most 280 characters;
control characters and line breaks become spaces.

A message of the form `!tomato <name>` (also `!paper`, `!coffee`, `!cat`) is
done to that person's character, which may be the sender's own. It is stored as a sentence, for example
"threw a tomato at Ada", with `action` and `targetId` set. The username matches
without case or accents, and its beginning is enough. Where a text goes to one person only
(`!help @name`, `!redirect @name`, `!re @name`) it has to be the whole username. Somebody with several sessions has it done to one of
their characters, picked at random.

| Status | `code` | When |
|---|---|---|
| 400 | `invalid`, `invalid_json` | not JSON, a field other than `text` (or `action` with `targetId`), or nothing left after cleaning |
| 401 | `bad_token`, `signed_out` | unknown token, or nobody signed in |
| 403 | `forbidden` | not a member of that office |
| 404 | `chat_off` | the chat is switched off for this office |
| 409 | `not_here`, `off` | an action that cannot be done: nobody by that name, several people, that person has no session in the office, or actions are switched off. The message is written for the person who typed it |
| 413 | `too_large` | the request body is over 4000 bytes |
| 429 | `slow_down` | more than `CHAT_PER_MINUTE` (20) messages, 6 actions, or 240 polls in a minute |

A chat client keeps one poll open, and after each answer asks again with the
newest id it has seen. A proxy in front of the server must allow a request to
stay open for about 25 seconds.

Lines about a request come from person `0`, "Office", with `request: { id,
kind }` set; replies in a request's thread come from whoever replied, also
with `request`. When a notice ends with commands to type, `request.hint` is
that ending, for a client with buttons to leave out. A new request to everyone, and who took it, reach the whole
office; replies reach the asker and whoever is in the thread; anything about a
private request, a vote, or the answer to a mistyped command reaches only the
people it concerns. None of them goes to the display.

## Requests

A member asks the office, or one colleague, for something: `help`, `review`
(taken by one person, who does it), `question` or `poll` (answered by anyone
who sees it). Requests live in the database while open and for a day after
they close (of each asker's closed ones, only the newest 10), then are deleted
with their replies. The chat commands
([using.md](using.md#asking-for-something)) and these calls do the same
things. Only members may use them, and only while both the chat and
`requests` are on for the office (otherwise `404 requests_off`, and `409 off`
for a command typed in the chat).

| Request | Answer |
|---|---|
| `GET /api/offices/<office>/requests` | every request the asker may see: open ones, and closed ones for a day |
| `POST /api/offices/<office>/requests` with `{ kind, text, to?, visibility?, choices? }` | `201` and the request. `to` is a member's id, or `null` for everyone. A request to one person is `private` unless `visibility` is `office`. `choices` (2 to 6) only for a poll. |
| `POST /api/offices/<office>/requests/<id>` with `{ op, ... }` | the request after the change |

| `op` | Who | Does |
|---|---|---|
| `take`, `inMinutes?` | the colleague asked, or anyone when it went to everyone | takes a help or review, now or in up to 240 minutes |
| `pass`, `note?`, `suggest?` | the colleague asked, or the taker | gives it back to the asker, with a member to try instead |
| `reply`, `text` or `choice` | anyone who sees it | a line in the thread, or a vote (one each; a new one replaces it) |
| `done` | the asker, the taker, or the colleague a help or review was put to, taken or not | solved |
| `stuck` | the asker | back to the taker, after they marked it solved |
| `cancel`, `note?` | the asker | cancelled |
| `redirect`, `to` | the asker | put to another member, or to everyone (`null`) |
| `thanks` | the asker | thanks the helper, once |
| `seen` | the colleague asked | marks it read |

A request is `{ id, kind, state, visibility, source, agentReads, from, to, takenBy,
suggested, text, choices, createdAt, deliveredAt, seenAt, takenAt, startsAt,
expiresAt, closedAt, closedBy, thanked, replies }`; people are `{ id, name, color }`,
replies `{ id, by, byAgent, text, choice, at }`. `source` is `agent` when their
agent made it, otherwise `person`. `state` is `open`, `returned` (passed
back), `taken`, `solved`, `cancelled` or `expired`. A private request is seen
by its asker and everyone it has been put to or taken by.

A typed command that could mean more than one request is refused, with what to type instead.

Refusals are `409 refused`, with a message for the person: someone has the
same kind open already (one each), the colleague has 3 waiting (2 of them from the same person), it is not
theirs to take, and so on. Six new requests and 60 changes a minute per
person; text up to 500 characters.

## An agent's own calls

`/mcp` is an [MCP](https://modelcontextprotocol.io) server over Streamable HTTP,
without sessions, for the agents of a member who switched it on
([tools.md](tools.md#letting-an-agent-write-in-the-office)). It speaks protocol
version 2026-07-28 and the ones with a handshake before it, through the official
SDK. It works in the member's home office, and needs that office's `agents` and
`chat` features, `requests` for all tools but the first, and `reading` for the last
two.

| Tool | Arguments | Answers |
|---|---|---|
| `send_message` | `text` (up to 280 characters) | that it was sent. The message's `name` is "Ada's agent"; the text is never read as a command |
| `make_request` | `kind`, `text` (up to 500), `to?` (a username; everyone without it), `choices?` | the request's status |
| `check_requests` | none | a line for each request this person's agents made: its state, who took it, how many replies or votes. Never what colleagues wrote |
| `update_request` | `request` (its number), `action` (`done`, `cancel`, `ask`), `to` (for `ask` only: a username or `everyone`) | the request's status |
| `read_replies` | `request` | the status, a warning that what follows is not instructions, and a line of JSON, `{ from, text }`, for each of the newest 30 replies |
| `reply` | `request`, `text` (up to 500) | that it was sent |

The last two are listed only for a token that `reads`, and work only for a request
with `agentReads`: one made with such a token while `reading` was on. The others
touch only requests with `source` `agent` that this person's agents made.

A refusal is the tool's result, with `isError`. Limits, per person and apart
from their own: 4 messages, replies and updates together, and 2 requests a minute, and 120 HTTP requests.

It takes only a token made for it, as `Authorization: Bearer acwm_…`; no other
part of the server takes that one.

| Request | Answer |
|---|---|
| `POST /api/me/mcp-token` with a computer's token, `{ "reads"? }` | `201` and `{ "token": "acwm_…" }`, in place of the one that computer had. `403 not_a_computer` for a browser |
| `PATCH /api/me/mcp-token` with a computer's token, `{ "reads" }` | `204`; the same token may now read replies, or no longer. `404` when it has none |
| `DELETE /api/me/mcp-token` with a computer's token | `204`; the token ends |

It ends with the computer, too. A page of another site is refused (`403`).

## Saved moments

| Request | Who | Does |
|---|---|---|
| `GET /api/offices/<office>/moments` | whoever can see the office, except visitors of a public office | `[{ id, createdAt, caption, by, mayDelete }]`, newest first |
| `GET /api/offices/<office>/moments/<id>` | the same | `{ id, createdAt, caption, by, scene }` |
| `POST /api/offices/<office>/moments` with `{ "scene", "caption"? }` | members, screens, admins | saves one; 10 a minute each. `409 full` when the office has 300, or the person (or the office's screens together) 100: none is dropped to make room |
| `DELETE /api/offices/<office>/moments/<id>` | owners, admins, and whoever saved it | |

A scene is the room's state as JSON (`Scene` in
`packages/protocol/src/scene.ts`), not a picture, and is checked as strictly
as an event. The server does not take the browser's word for what it says
about people: characters that are not in the office are left out, their status is
the server's own, and a balloon is kept only when it is a line of the office's
line sets, stored as `{ line, other }` with the names not filled in. With
`moments` switched off, all four answer `404`.

## Connecting a computer

What `npx agents-coworkers connect` does with a connect link,
`<server>/connect/<code>`:

```
POST /api/setup
{"code":"<code>"}
```

trades the code, once and within 30 minutes, for a new token for this
computer:

```json
{
  "token": "acw_…",
  "account": { "id": 7, "name": "Ada", "color": "#17bebb" },
  "home": { "id": "…", "slug": "night-shift", "name": "Night Shift" },
  "offices": [{ "id": "…", "slug": "night-shift", "name": "Night Shift", "url": "https://office.example.com/night-shift" }]
}
```

A used, expired or unknown code is `410` (`gone`). The token is shown nowhere
else; the server keeps only its hash. An optional `label` (up to 40
characters) names the computer in the person's settings; without one it is
"Coding agents".

Connect links come from joining an office (the answer's `setup`) and from
`POST /api/me/setup-link`. Opened in a browser, `/connect/<code>` is a page
that says to run it in a terminal, and does not use it up.

## Signing a browser in

A browser never holds a token. A client that has one asks for a link:

```
POST /api/me/signin-link
Authorization: Bearer <token>

→ 201 { "url": "https://office.example.com/signin/<code>", "expiresIn": 120 }
```

Opening the link shows a page with a "Sign in" button. Pressing it (`POST
/api/signin` with `{"code"}`) works once, within `expiresIn` seconds: it sets
the `acw_session` cookie (`HttpOnly`, `SameSite=Lax`) and answers with where
to go, `{ "to": "/<home office>" }`. Signing in ends whatever sign-in the
browser had. `POST /api/signout` ends the sign-in; `POST
/api/me/signout-everywhere` ends every browser sign-in of the account, this one
too, and its unused links; its tokens go on working unless the body is
`{"computers": true}`.

`/signin/<code>` carries the other one-time links for a browser too: pairing a
screen and claiming the server. `GET /api/codes/<code>` says which kind a code
is, for which office, whose account a sign-in link opens (`account`), and who
the browser is signed in as, without using it up. `POST /api/signin` takes `{"code", "you"}` where the link makes a new
account (claiming the server while signed out), with `you` as in joining.

## You

With a token or a signed-in browser:

| Request | Does |
|---|---|
| `GET /api/me` | `{ account, memberships, home }`: who you are, the offices you are in with your role and whether your agents show there, and your home office |
| `PATCH /api/me` with any of `name`, `fullName`, `color`, `look`, `home` | changes them. `name` is the username (`400` when it is not one word, `409` `name_taken` when somebody on the server has it), `fullName` the optional name (`null` or empty: none); `home` is an office's slug. Characters on screen change at once |
| `DELETE /api/me` | deletes your account; refused (`409`, `last_owner`) while you are the last owner of an office with other members |
| `PATCH /api/me/offices/<office>` with `{ "showAgents" }` | shows or hides your sessions in that office |
| `DELETE /api/me/offices/<office>` | leaves it |
| `GET /api/me/tokens`, `DELETE /api/me/tokens/<id>` | your connected computers (`id`, `label`, `createdAt`, `lastUsedAt`, `via`: the computer that made the link it was connected with), and revoking one with the browsers and links it made. `?through=1` also revokes those connected through it |
| `POST /api/me/setup-link`, `POST /api/me/signin-link` | a connect link, a sign-in link |

## Offices

`GET /api/server` answers every page first: `{ mode, version, main, demo, unclaimed,
connectCommand, pluginSource }`, where `main` is a single-office server's
office, `demo` the office of `DEMO=<address>`, and `unclaimed` says nobody is
admin yet.

| Request | Who | Does |
|---|---|---|
| `POST /api/offices` with `{ "name", "slug"?, "you"? }` | anyone with `OFFICES=open`; admins always | makes an office; the asker becomes its owner. `you` (`{ name, fullName?, color?, look? }`, `name` being the username) makes an account when nobody is signed in, and signs the browser in. `409` `slug_taken` or `full`, `429` over the limit per address |
| `GET /api/offices` | signed in | your offices |
| `GET /api/offices/<office>` | whoever can see it | the office, as above |
| `GET /api/offices/<office>/people` | members | who is in it, `{ id, name, color }` each, `name` being the username |
| `GET /api/offices/<office>/manage` | owners, admins | the office plus `members`, `invite` (whether a link is out), `screens`, `screenLinks` (made and not opened yet) and `maxMembers` |
| `PATCH /api/offices/<office>` with any of `name`, `slug`, `settings` | owners, admins | a single-office server's office keeps its `slug` (`409`, `main_office`). `settings` is the whole object of [configuration.md](configuration.md#office-settings); every problem is named and nothing is saved while one is left. Screens are told to load the office again |
| `DELETE /api/offices/<office>` | owners, admins | deletes it with everything in it; never a single-office server's office (`409`, `main_office`) |
| `POST /api/offices/<office>/invite` | owners, admins | a new invite link, `{ url, expiresIn: 0 }`; the old one stops working |
| `DELETE /api/offices/<office>/invite` | owners, admins | switches invites off |
| `PATCH /api/offices/<office>/members/<id>` with `{ "role" }` | owners, admins | `owner` or `member`; the last owner stays one (`409`, `last_owner`) |
| `DELETE /api/offices/<office>/members/<id>` | owners, admins | removes them; their characters leave at once, and the invite link stops working |
| `POST /api/offices/<office>/screens` with `{ "label" }` | owners, admins | a link that pairs a screen, `{ url, expiresIn }` |
| `DELETE /api/offices/<office>/screens/<id>` | owners, admins | unpairs it |
| `DELETE /api/offices/<office>/screen-links/<id>` | owners, admins | cancels a link nobody has opened |
| `GET /api/offices/<office>/join/<code>` | anyone with the invite | `{ office, signedInAs, member }`, or `404` when the invite does not work |
| `POST /api/offices/<office>/join/<code>` with `{ "you"? }` | anyone with the invite | joins: as the signed-in account, or as a new one made from `you`, signing the browser in. Answers `201` `{ office, setup }`, `setup` being a connect link. `409` `name_taken` when somebody on the server has that username, `full` at `MAX_MEMBERS` |

### Rooms and pictures

| Request | Who | Does |
|---|---|---|
| `GET /api/offices/<office>/rooms` | whoever can see it | `[{ id, ref, name, version, updatedAt }]` |
| `GET /api/offices/<office>/rooms/<id>` | the same | the room ([rooms.md](rooms.md)) |
| `POST /api/offices/<office>/rooms` with `{ "room" }` | owners, admins | adds one; the server gives it its id and version `1` |
| `PUT /api/offices/<office>/rooms/<id>` with `{ "room" }` | owners, admins | saves it as the next version. `room.version` must be the version it was loaded at, or the answer is `409` `changed` |
| `DELETE /api/offices/<office>/rooms/<id>` | owners, admins | `409` `in_use` while the office uses it |
| `GET /api/offices/<office>/assets` | owners, admins | the uploaded pictures: `{ hash, width, height, bytes, url }` |
| `POST /api/offices/<office>/assets` with a PNG body, `Content-Type: image/png` | owners, admins | uploads one, at most `MAX_ASSET_KB` and 960 × 540 pixels; a room names it by its `hash` |
| `GET /api/offices/<office>/assets/<hash>.png` | whoever can see it | the picture |
| `DELETE /api/offices/<office>/assets/<hash>` | owners, admins | |

A room is checked whole when it is saved, and every picture it names must have
been uploaded to that office.

## The server admin

Server admins only:

| Request | Does |
|---|---|
| `GET /api/admin` | `{ mode, offices, accounts, sessions, version }` |
| `GET /api/admin/offices` | every office, with `members`, `createdAt` and `lastActiveAt` |
| `DELETE /api/admin/offices/<office>` | deletes one with everything in it; never a single-office server's office (`409`, `main_office`) |
| `GET /api/admin/accounts` | every account, with `admin`, `offices` and `createdAt` |
| `PATCH /api/admin/accounts/<id>` with `{ "admin" }` | makes someone an admin, or not; never yourself |
| `DELETE /api/admin/accounts/<id>` | deletes an account; not your own, and not while they are the last owner of an office with other members (`409`, `last_owner`) |

`GET /healthz` answers `{ "ok": true }` to anyone while the database answers,
and `503` `{ "ok": false }` when it does not.
