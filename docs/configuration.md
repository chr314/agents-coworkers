# Configuration

A server is set up in two places:

- **Environment variables** for limits and where things are. See `.env.example`. They are read once, when the server starts: restart it after a change. A number that is not one, or is below 0, stops the server at start with the setting named.
- **The browser** for everything else. The server's admin has `/admin`; each office's owners have `/<office>/settings` and the room editor at `/<office>/room`. These are kept in the database and take effect at once.

What follows is the environment, the office settings, and the first admin.
[running.md](running.md) is about starting a server, [offices.md](offices.md) is about having one office or many.

## Environment variables

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `3000` | port the server listens on |
| `DATA_DIR` | `./data` | folder for the database (`office.sqlite`), uploaded pictures (`assets/`) and the server's own packs (`packs/`). In Docker it is `/data`: mount a volume there |
| `PUBLIC_URL` | empty | the address people reach the server at, such as `https://office.example.com`; it has to start with `http://` or `https://`. Links the server prints (the admin link) and hands out (invite, setup, sign-in and screen links) use it, and cookies are marked secure when it is `https://`. Empty: each link uses the address its request came to |
| `OFFICES` | `single` | `single`: one office, at `/<OFFICE_SLUG>`; `/` leads there. `open`: a front page where anyone can make an office; see [offices.md](offices.md). Any other value stops the server at start |
| `OFFICE_SLUG` | `main` | the address of a single-office server's office, made on first start. Change it and that same office moves. The server does not start when the address belongs to an office somebody else made while the server was open |
| `INVITE_CODE` | empty | with `OFFICES=single`: a fixed invite code for that office, `/<OFFICE_SLUG>/join/<INVITE_CODE>`, for setups that want one without opening the settings page. It is applied once: after a new invite link is made on the page, or invites are switched off, a restart does not bring it back. Set another code to use one again |
| `MAX_MEMBERS` | `30` | an office stops taking new members at this many people. |
| `SESSION_DAYS` | `30` | how long a browser stays signed in |
| `SCREEN_DAYS` | `365` | how long a paired wall screen stays paired |
| `MAX_OFFICES` | `200` | with `OFFICES=open`: no more offices are made once there are this many. Admins may still make them |
| `OFFICES_PER_IP_PER_HOUR` | `3` | with `OFFICES=open`: offices one address may make per hour |
| `OFFICE_IDLE_DAYS` | `60` | with `OFFICES=open`: an office in which nothing happened for this long is removed. `0` keeps them for ever |
| `TRUST_PROXY` | off | how many reverse proxies are in front of the server: `1` for one, `2` for, say, a CDN and then your own proxy. With it, limits per address use the address the proxy reports and links use the host and scheme it forwards. **Behind a proxy without it, all visitors share one address and so one set of limits**; the log says so when it notices. An IPv6 address counts as its /64 network |
| `MAX_ROOMS_PER_OFFICE` | `20` | rooms one office may build in the room editor |
| `MAX_ASSETS_PER_OFFICE` | `60` | pictures one office may upload |
| `MAX_ASSET_KB` | `256` | the largest picture that may be uploaded (at most 10240) |
| `STREAMS_PER_OFFICE` | `50` | office pages and wall screens that may be open on one office at once |
| `STREAMS_PER_ADDRESS` | `20` | office pages and wall screens one address may have open at once |
| `PLUGIN_SOURCE` | empty | where the Claude Code plugin is installed from by hand: a Git URL, or `owner/repo` on GitHub. The join page shows an install command with it |
| `CONNECT_COMMAND` | `npx agents-coworkers@<this version>` | the command the join and connect pages tell people to run. Set it to hand out a build of your own: pack it (`bun pm pack` in `packages/cli`), put the file where teammates can fetch it, e.g. `npx --package=https://files.example.com/agents-coworkers-cli-0.2.0.tgz agents-coworkers` |
| `DEMO` | off | an address, such as `demo`: the server makes one more office there, `/demo`, with a pretend team in it, that anyone can watch; see [offices.md](offices.md#a-demo-office). `1`: the pretend team is in every office instead, new ones too, to see it work before anyone has connected. The team is in memory, never in the database |
| `STALE_MINUTES` | `20` | a busy session silent this long is put to idle |
| `EXPIRE_MINUTES` | `180` | a session silent this long leaves the office |
| `QUIET_EXPIRE_MINUTES` | `45` | an idle session of an agent that cannot say it has closed (OpenCode) leaves after this long instead |
| `RATE_PER_MINUTE` | `600` | status events one person may send per minute |
| `CHAT_PER_MINUTE` | `20` | chat messages one person may send per minute |
| `MAX_SESSIONS_PER_PERSON` | `24` | sessions one person may have in an office at once. |

For the limits, `0` allows none; only `OFFICE_IDLE_DAYS=0` means "never".

Only for Docker Compose: `OFFICE_PORT` (`3000`) is the port on the host, and `OFFICE_BIND`
(`127.0.0.1`) who can reach it. The port speaks plain http, so it is open to the host
itself only: put a reverse proxy with https in front. `OFFICE_BIND=0.0.0.0` opens it to
the network, where tokens and sign-ins can be read on the way.

Where the server finds its own files; the Docker image sets all three:

| Variable | Default | What it is |
|---|---|---|
| `WEB_DIST` | `apps/web/dist` | the built pages |
| `PACKS_DIR` | `packs` | the packs that ship with the server |
| `MIGRATIONS_DIR` | `apps/server/drizzle` | the SQL that sets up the database, applied at start when it is new |

## The first admin

A new server has no admin. On start it prints a link,
`<PUBLIC_URL>/signin/<code>`, that works once, for 7 days. Whoever opens it
picks a username and becomes the server's admin; on a single-office server they
are also made an owner of its office. Every start makes a new link and voids
the last; once there is an admin, none is made.

To get a new link without a restart (the printed one is then void), or to
make another account an admin without the page:

```sh
bun run admin claim              # in Docker: docker compose exec office bun cli.js claim
bun run admin admin <account id> # ids from: bun run admin accounts
```

## Office settings

An office's owners change these on `/<office>/settings`. Under the page they
are one object, the `settings` of `PATCH /api/offices/<office>`
([protocol.md](protocol.md#offices)). A new office starts with:

```json
{
  "room": "default/office",
  "lines": ["default/clean", "default/cheeky"],
  "rig": "human",
  "pace": 1,
  "visibility": "members",
  "features": { "chat": true, "actions": true, "moments": true, "requests": true, "agents": true, "reading": false, "leaderboard": false },
  "gags": { "chatter": true, "cat": true, "flyby": true, "blackout": true, "strike": true, "slapstick": true }
}
```

| Field | Values | What it does |
|---|---|---|
| `room` | `<pack>/<room>`, or `@<id>` | which room the office is: one from a pack (`default/office`, `default/loft`), or one of the office's own, built in the room editor |
| `lines` | 1 to 16 of `<pack>/<lines>` | which sets of lines the characters speak from, mixed together. The packs that ship each have `clean`, `cheeky` and `rude`, such as `default/clean` |
| `rig` | `human`, `robot`, or `<pack>/<rig>` | the body given to people who have not picked a look |
| `pace` | `0.25` to `4` | how often things happen by themselves (lines, the cat, strikes): `2` is twice as often, `0.5` half |
| `visibility` | `members`, `public` | who can watch: members and the office's paired screens, or anyone with the address |
| `features` | switches | whole features, see below |
| `gags` | switches | running jokes that can be switched off one by one, see below |

The whole object is checked when it is saved, and nothing is saved while any
of it is wrong; the answer names every problem. A room, a set of lines or a
body that the server does not have is refused too. If a room stops working
later (a pack was taken away), the display shows the default office instead
and says why.

### Features

The server enforces these as well as the display hiding them.

| Switch | Off means |
|---|---|
| `chat` | the chat answers 404 with the code `chat_off`; the chat pane in Claude Code says the chat is switched off, and the office page has no chat box |
| `actions` | `!tomato Ada` and the like are refused with "Actions are switched off in this office."; ordinary chat still works |
| `moments` | saved moments cannot be saved, listed or opened |
| `requests` | nobody can ask for help, a review, answers or votes; the page and the chats do not offer it |
| `agents` | members' coding agents cannot write in the chat or make requests: the tools of `/mcp` refuse; people still can. On, it still takes each member's own [`connect --mcp`](tools.md#letting-an-agent-write-in-the-office) |
| `reading` | (the default) agents cannot read the replies to the requests they made. On, it still takes each member's own [`connect --read`](tools.md#letting-an-agent-write-in-the-office), and each such request says that the agent reads the replies |
| `leaderboard` | (the default) no [leaderboard](using.md#the-leaderboard) on the office page, and the server counts nothing for it |

### Gags

| Switch | What it is |
|---|---|
| `chatter` | the lines the characters say on their own. What people type in the chat is still shown |
| `cat` | the office cat's visits |
| `flyby` | things crossing the sky outside the windows |
| `blackout` | the lights going out for a few seconds |
| `strike` | idle agents picketing with signs. Needs a room with picket places |
| `slapstick` | physical jokes: tripping on the sprint back to a desk, being carried there by the mouse pointer, a rude gesture at a human who keeps an agent waiting, and worse |

## Packs

The server offers every pack it finds: the ones it ships with (`PACKS_DIR`),
then the folders under `<DATA_DIR>/packs/`. Restart it after adding one. A pack
that does not load is left out with one line in the log saying why; it never
stops the server. What goes in a pack is in [packs.md](packs.md).

## People

Nobody is added by hand. A person joins with an invite link, made by an
office's owner on its settings page, and connects each computer with the
command the join page shows ([tools.md](tools.md)). Each computer gets its own
token; the person sees their computers in their settings and can revoke one. Revoking
one also signs out the browsers it signed in and cancels links it made; the settings name
the computers that were connected through it, which can be revoked with it.

### An agent token by hand

Some things want a token without running `connect`, such as
`bun run simulate`. Make a connect link under "Computers" in your settings
(`/settings`); the code is its last part. Trade it for a token, once:

```sh
curl -X POST https://office.example.com/api/setup \
  -H 'content-type: application/json' -d '{"code":"<code>"}'
```

The answer's `token` is shown nowhere else.
