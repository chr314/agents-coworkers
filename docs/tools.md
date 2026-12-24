# Connect your agents

The office shows sessions of **Claude Code**, **Codex** and **OpenCode**, and
each of them gets the same office chat. The server and the display do not care
which agent a session is.

## Joining

An owner makes an invite link on the office's settings page and sends it:

```
https://office.example.com/<office>/join/<invite code>
```

Teammates pick a username (one word, unique on the server), add their name if
they like, choose how their character looks, and get one command to paste.

Anyone who has the invite link can join, so treat it like a password. Only one
works at a time: a new one replaces the old, and "Switch invites off" stops
it. Removing somebody stops it too, since they may still have it. A username
that is taken is refused (whatever its case), and the office stops taking people
at `MAX_MEMBERS` (30).

## Connecting

On each computer, once (it needs Node 22 or later):

```sh
npx agents-coworkers connect https://office.example.com/connect/<code>
```

The join page gives the connect link, and "Computers" in a person's settings
(`/settings`) makes one for each further computer. It works once, for 30
minutes, and is traded for a token that belongs to this computer alone, so the
token never lands in anyone's shell history or browser; the same settings page
revokes it.

With a token you already have, give `connect` the server's address
(`https://office.example.com`) and it asks for the token. The address of any
page of the office will do: `connect` looks for the server there and at each
path above it, and asks only once an office has answered. An invite and a sign-in
link are for a browser; `connect` says so when it is given one.

A server reached over plain `http://` (other than this computer) is asked about
first, because the token can then be read on the way; `--insecure` accepts it
without the question. No client follows a redirect, so use the server's own
address.

`connect` finds the agents that are installed, says what connecting each one
will change, and asks about each (`--only codex,opencode` picks them up front,
`--yes` connects all without asking). For each one connected:

| Agent | What changes | Then |
|---|---|---|
| Claude Code | the agents-coworkers plugin is installed from this project's GitHub marketplace, where Claude Code can [update it by itself](running.md#updating-teammates-agents) if you switch that on (from the copy `connect` carries, in `~/.local/share/agents-coworkers/claude`, when GitHub cannot be reached; left where it is when it was installed from elsewhere). Its two options are filled in: the server address in Claude Code's settings, the token in its secret store, passed on stdin, never on a command line | start a new session |
| Codex | 13 hooks are added to `$CODEX_HOME/hooks.json` (`~/.codex/hooks.json`). Hooks of your own stay; the file as it was is kept as `hooks.json.before-agents-coworkers` | type `/hooks` in Codex and trust the agents-coworkers hooks: Codex skips a hook until it is trusted |
| OpenCode | the plugin folder `~/.config/opencode/plugins/agents-coworkers/` (status, and the chat in its TUI), which OpenCode loads by itself. Nothing in `opencode.json` changes. When `opencode.json` loads the npm package `@agents-coworkers/opencode` already, nothing is added: both would report every session twice | restart OpenCode |

Everything else lives in two places: the server address and token in
`~/.config/agents-coworkers/config.json` (readable by you only; on Windows
under `%APPDATA%`), and the core that the Codex hooks run in
`~/.local/share/agents-coworkers/` (under `%LOCALAPPDATA%` on Windows). Hooks
never point into the npx cache, and their command stays the same from one
version to the next, so Codex does not ask to trust them again for nothing.

`connect` can run again at any time, with or without a link: it updates
what it added and changes nothing twice. `npx agents-coworkers remove` takes
all of it away again, including the token in Claude Code's secret store.

| Option | |
|---|---|
| `--only claude,codex` | connect or remove only these |
| `--yes` | do not ask |
| `--mcp` | also let the agents [write in the office](#letting-an-agent-write-in-the-office); with `remove`, take away only that |
| `--read` | the same as `--mcp`, and they may read the replies to requests they made; with `remove`, take away only the reading |
| `--private-tool` | the office is not told which agent you use (your character is then never tagged) |

`AGENTS_COWORKERS_URL` and `AGENTS_COWORKERS_TOKEN` in the environment win over
the settings file; they are for trying things out. `connect` and `status` say
when they point somewhere else.

## The agent never waits for the office

Every hook runs in the background: the agent starts it and carries on. The
one exception is the hook an agent runs as it quits (Claude Code's and
Codex's SessionEnd), which the agent must wait for or the event dies with it;
the reporter then gives the office half a second at most. OpenCode's plugin
runs in OpenCode's own process, never waits on the network inside a hook,
and at quitting waits half a second at most for the last events.

## What each agent can report

| | Claude Code | Codex | OpenCode |
|---|---|---|---|
| how | plugin hooks | hooks in `hooks.json` | a plugin, in OpenCode's own process |
| session starts | yes | yes | yes, for sessions made while it runs |
| prompt, tool start and end | yes | yes | yes |
| tool failed | yes | no (a failed command reads as done) | yes |
| waiting for a permission | yes | yes | yes, once a question has been open 1.5 s (OpenCode asks, and often answers itself, on nearly every tool) |
| idle, nudging for input | yes | no | no |
| turn finished, failed, interrupted | yes | yes (failed: the model's answer failed) | yes |
| subagents | yes | yes | yes (a child session counts as a subagent of its parent) |
| compaction | yes | yes | yes |
| session ends | yes | yes | when the session is deleted or archived, or OpenCode's server stops; its background service often keeps running, so an idle OpenCode session also leaves after `QUIET_EXPIRE_MINUTES` (45) of silence |
| permission mode | yes | yes | `plan` when the plan agent is working, otherwise `default` |

What an agent cannot say is simply never sent: the character shows a little
less, and nothing breaks. Each adapter lists what its agent can send
(`CLAUDE_CAN`, `CODEX_CAN`, `OPENCODE_CAN`).

## The office chat in each agent

| | Claude Code | OpenCode | Codex |
|---|---|---|---|
| how | a mod in the plugin (`plugins/claude/hooks/chat.tsx`): a pane, toasts, a status line | the TUI part of the plugin (`plugins/opencode/tui.tsx`): the session panel, toasts, the prompt footer | `npx agents-coworkers chat` in a second terminal |

How to use it is in [using.md](using.md#office-chat). All of them use
`packages/core/src/chat.ts`, and none hands anything to the
model. In Codex a plugin can draw only the status line (`/statusline`), which
takes no typing or clicks, and it has no commands that run code of their own
(its custom prompts all go to the model), so its chat is the terminal one.

OpenCode's plugin is checked against OpenCode's own plugin types
(`@opencode/plugin`, a dev dependency): `bun run typecheck` checks `tui.tsx`,
and `plugins/opencode/opencode.check.ts` checks that the status part fits
OpenCode's plugin shape, down to the names of the events it subscribes to
(`OPENCODE_EVENTS`). After a new OpenCode release, update `@opencode/plugin`
and `@opencode/theme` together to its version.

## Letting an agent write in the office

Off unless you ask. The office server is also an MCP server, at `/mcp`, and
`npx agents-coworkers connect --mcp` points the agents it connects at it.
It has these tools:

| Tool | Does |
|---|---|
| `send_message` | one line in the office chat, up to 280 characters |
| `make_request` | asks for `help`, a `review`, an answer (`question`) or votes (`poll`), of one colleague by username or of everyone |
| `check_requests` | how the requests it made are doing: the state, who took one, how many replies and votes |
| `update_request` | closes or cancels a request it made, or puts it to someone else |
| `read_replies` | only with `--read`: what people wrote in answer to a request it made |
| `reply` | only with `--read`: one line in the thread of a request it made |

No tool reads the chat, or touches what you or a colleague asked for. A line an
agent writes is only text, so `!tomato Ada` or `!done` from one does nothing. All
of it goes to your home office. [privacy.md](privacy.md#if-you-let-your-agent-write)
says what switching this on means.

`connect --read` is `--mcp` with the last two tools. It holds for all agents that
write from this computer, and works only for requests made while an owner of the
office had "Agents read replies" on (it starts off): those tell people that the
agent reads what they answer. `remove --read` takes only this away.

The agents get a token of their own (`acwm_…`), which opens `/mcp` and nothing
else. It is kept in `config.json` beside yours. It ends with `remove --mcp`, or
when you revoke the computer in your settings.

| Agent | What `--mcp` adds |
|---|---|
| Claude Code | a second small plugin, `agents-coworkers-mcp`, with the address in its settings and the token in Claude Code's secret store |
| Codex | `[mcp_servers.agents-coworkers]` at the end of `config.toml`. It names a helper that reads the token when Codex connects, so the token is not in that file |
| OpenCode | nothing in `opencode.json`: the plugin adds the server while OpenCode runs |

Another agent can use it too, if it takes a remote MCP server (Streamable HTTP)
with a header. Run `connect --mcp` first, then give the agent:

- the address `https://office.example.com/mcp`
- the header `Authorization: Bearer <token>`, with the `token` under `mcp` in `~/.config/agents-coworkers/config.json`

There is no browser sign-in (OAuth) for it, so claude.ai and ChatGPT on the web
cannot connect.

## Tool names to categories

Tool names never leave the computer. They become one of eight categories
first; anything not listed, including every MCP tool, is `other`.

| `cat` | Claude Code | Codex | OpenCode |
|---|---|---|---|
| `edit` | Edit, Write, MultiEdit, NotebookEdit | apply_patch, Edit, Write | edit, write, patch, apply_patch, multiedit |
| `read` | Read | read_file, view_image | read |
| `search` | Glob, Grep, LS, ToolSearch | list_dir, grep_files, glob_files, tool_search | grep, glob, list, codesearch, lsp |
| `shell` | Bash, PowerShell, BashOutput, KillShell, Monitor | Bash, exec_command, shell, local_shell, write_stdin | shell, bash |
| `web` | WebFetch, WebSearch | web_search, WebSearch | webfetch, websearch |
| `subagent` | Agent, Task, Workflow | spawn_agent, Agent, wait_agent, send_input, close_agent | task |
| `plan` | EnterPlanMode, ExitPlanMode, TodoWrite, AskUserQuestion | update_plan, request_user_input | todowrite, todoread, plan_enter, plan_exit, question |

## By hand

### Claude Code

`connect` installs the plugin itself, from this repository. To install it
yourself:

```sh
claude plugin marketplace add chr314/agents-coworkers --sparse .claude-plugin plugins/claude
claude plugin install agents-coworkers@agents-coworkers
```

(`--sparse` checks out the marketplace file and this plugin only, not the whole
repository. Without GitHub, `connect` installs the copy it carries instead.)

The plugin asks for two options: the **server URL** and the **personal
token** (kept in the system credential store). Both can be left empty at
install; running `connect` afterwards fills them in. New sessions then appear
in the office, and `/office` opens the team chat. Hooks run in the background
and fail silently, so a server outage never slows anyone down.

To try the plugin without installing it:

```sh
AGENTS_COWORKERS_URL=http://localhost:3000 AGENTS_COWORKERS_TOKEN=acw_… \
  claude --plugin-dir ./plugins/claude
```

Both the reporter and the chat read these two variables when the options are
not set, then the settings file `connect` writes; an option that is set wins.
With none of them, the reporter stays silent and the chat says once at the
start of a session that it is not set up.

Set `AGENTS_COWORKERS_DEBUG=1` to print each event to stderr as it is sent.

### Codex

Copy `plugins/claude/core` (with its `package.json`, which makes
Node read the `.js` files as modules) somewhere fixed, write the settings file,
and merge [`plugins/codex/hooks.json`](../plugins/codex/hooks.json) into
`~/.codex/hooks.json` with the path to `report.js` filled in. Every hook runs
the same command (the payload says which hook it is). Then trust them with
`/hooks`.

### OpenCode

Run `bun run compile`, then copy `plugins/opencode` to
`~/.config/opencode/plugins/agents-coworkers/` (or a project's
`.opencode/plugins/`), or add the npm package to `plugins` in
your global `opencode.json`:

```json
{ "plugins": ["@agents-coworkers/opencode"] }
```

Not both. The settings file, for both, at `~/.config/agents-coworkers/config.json`:

```json
{ "url": "https://office.example.com", "token": "acw_…", "shareTool": true }
```

## How it is built

One core, `packages/core`, turns what each agent tells it into the same small
status events ([protocol.md](protocol.md)).

```
packages/core/src
  events.ts               our events, and buildEvent: the one place an event is made
  adapters/claude.ts      Claude Code hook      -> our event   (and the plugin's hooks.json)
  adapters/codex.ts       Codex hook            -> our event   (and the hooks connect adds)
  adapters/opencode.ts    OpenCode hook / event -> our event   (the server part of its plugin)
  report.ts               the entry point Claude Code's and Codex's hooks run
  chat.ts, office.ts      the office chat client and its words, for every agent's chat
  links.ts                what the server's links look like: it and its pages make them here, clients read them here
  server.ts               what every client keeps to with a server: no redirects, clean text, plain http
  requests.ts             what a request says, and what this person can do with it now
  request-dialogs.ts      the same through dialogs, for OpenCode
```

The core is the npm package `@agents-coworkers/core`: tsc builds it into
`dist/` (JavaScript for Node, with types), and Bun and the editor read `src/`.
`bun run compile` builds it and the npx package, copies the core into
`plugins/claude/core` and `plugins/opencode/core`, and writes the hook files
from the adapters' tables. Only the Claude plugin's copy is committed, because
Claude Code installs that plugin straight from this repository; a test fails
while it differs.

### A build of your own

To hand out a build of your own instead of the npm package, pack it (`bun pm
pack` in `packages/cli`), put the file where teammates can fetch it and set
`CONNECT_COMMAND` ([configuration.md](configuration.md#environment-variables)).

## Another agent

The protocol is open: anything that sends the events in
[protocol.md](protocol.md) puts a character in the office, and `tool` may
already say `gemini`, `cursor` or `other`. To add one to the core:

1. **See what it says.** Point its hooks (or plugin) at a script that only appends what it receives to a file, run one short task, and read the file. The fixtures in `packages/core/fixtures/` were made like that, with every private value replaced by an obvious "secret".
2. **Write an adapter** in `packages/core/src/adapters/`: its tool names to categories, its hooks (or events) to our events, the list of events it can send, and its id in `TOOLS` (`events.ts`). Read only what you need from the payload, and build the event with `buildEvent`, which is the one place an event is made. Keep every hook in the background unless the agent quits in it.
3. **Test it** in `core.test.ts` against the captured payloads: every event must pass the server's check and carry none of the secrets.
4. **Give it the chat** where it can draw: a UI on `chat.ts` and `office.ts`, with the same `/office` words. Where it cannot, `npx agents-coworkers chat` is its chat.
5. **Teach `connect`.** An installer in `packages/cli/src/lib/agents/`: how to find the agent, what connecting changes (shown before it happens), how to do it so a second run changes nothing, and how to undo it.

Then `bun run compile`.
