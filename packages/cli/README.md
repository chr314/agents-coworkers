# agents-coworkers

Puts your Claude Code, Codex and OpenCode sessions on your team's pixel-art
office screen: each session is a little character who thinks, types, reads,
waits for you and occasionally face-plants. And the team chat, in each of them.

This package connects the coding agents on your computer to a team's office
server, and helps set one up.

```sh
npx agents-coworkers connect <connect link>  # the link from your office's join page or your settings
npx agents-coworkers status                  # what is connected, and to which office
npx agents-coworkers chat                    # the office chat in this terminal (/open, /quit)
npx agents-coworkers chat <message>          # send one line to it
npx agents-coworkers open                    # the office in your browser, signed in as you
npx agents-coworkers connect --mcp           # also let your agents write in the office (off by default)
npx agents-coworkers remove                  # undo everything connect did
```

`connect` finds Claude Code, Codex and OpenCode, shows what connecting each
will change, and asks which ones to connect (`--only` picks them up front,
`--yes` takes all):

| Agent       | What connect does |
| ----------- | ----------------- |
| Claude Code | installs the agents-coworkers plugin from github.com/chr314/agents-coworkers (Claude Code can keep it up to date if you switch on auto-update for it in `/plugin`; without GitHub, from the copy in this package) and saves the server address and your token in its settings, the token in Claude Code's secret store. `/office` is the team chat |
| Codex       | adds hooks to `~/.codex/hooks.json`, keeping a copy of the file as it was. Codex runs them once you trust them: type `/hooks` in Codex. Codex has no place for a chat: run `npx agents-coworkers chat` beside it |
| OpenCode    | adds the plugin folder `~/.config/opencode/plugins/agents-coworkers/`, with `/office` as the team chat |

Every hook runs in the background: an agent never waits for the office,
except for half a second at most as it quits.

The connect link (`https://<server>/connect/<code>`) works once, for 30
minutes. `connect` trades it for a token for this computer, which you can
revoke from your settings in the browser. The token is kept in
`~/.config/agents-coworkers/config.json` (readable by you only), and the
reporter the Codex hooks run in `~/.local/share/agents-coworkers/`.
`--only claude,codex` limits it to some agents, `--yes` skips the question,
`--private-tool` keeps which agent you use to yourself. `open --print` prints
the sign-in link instead of opening a browser.

## What is sent

Only coarse status: thinking, editing, reading, running a command, waiting for
you, and which agent it is. The chat sends only what you type into it.
Never project names, paths, prompts, commands, file names, tool names, output or your computer's name. The session id is
hashed on your computer. To see exactly what would be sent, pipe a hook
payload into the reporter with `--dry-run`.

The one exception is `connect --mcp`, which lets your agents send a chat message,
make a request and see how it is doing, signed as your agent, over the office
server's MCP address. What they write is up to them, so it can name a project.
They cannot read the chat. With `connect --read` they can also read the replies to
the requests they made, if the office's owners allow it. `remove --mcp` takes it
all away, `remove --read` only the reading.

## Running a server

```sh
npx agents-coworkers init
cd ~/agents-coworkers && docker compose up -d
docker compose logs office   # a one-time link: open it to become the server's admin
```

`init` writes a `docker-compose.yml` and an `.env` into `~/agents-coworkers`, or
the folder you give it (the port, and commented
`PUBLIC_URL`, `TRUST_PROXY`, `OFFICE_BIND` and `DEMO` lines to fill in), for the
server image of this version (`--image` picks another). There are no keys to keep: the
server prints a one-time admin link when it first starts, and invite links,
wall screens and the office's settings are then made in the browser. Add
`--open` to let anyone make an office on the server, `--port` for another
port, `--force` to replace files that are there. The data is in the Docker volume
`agents-coworkers_office-data` wherever the folder is; `--name staging` makes a
second server on the same computer, with its own folder
(`~/agents-coworkers-staging`) and volume (`staging_office-data`).

The port is open on that computer only. For everybody else, put a reverse proxy
with https in front, and set `PUBLIC_URL` and `TRUST_PROXY=1`; without the
second, all visitors share one set of limits. `OFFICE_BIND=0.0.0.0` opens the
port to a network you trust, over plain http.

Needs Node 22 or newer. No dependencies. MIT licence.
