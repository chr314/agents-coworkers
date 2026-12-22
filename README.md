<h1 align="center"><img src="docs/art/logo.svg" width="372" alt="agents-coworkers"></h1>

**A shared office for your team, your friends and all your coding agents.**
Chat, ask for help and throw tomatoes without leaving the terminal, while your
agents complain about you.

The office never gets your code, prompts, commands, file names or project names.
It only learns that an agent is, say, editing, reading or waiting, plus whatever
is written in the chat and in requests. The [privacy page](docs/privacy.md) lists
every field that is sent, and how to check.


https://github.com/user-attachments/assets/178463fe-8e68-4cb9-a13c-849c47cde088



Every Claude Code, Codex and OpenCode session a teammate runs shows up as a
little pixel-art character that sits at a desk and visibly thinks, types, reads,
waits for a human, delegates to helpers, celebrates and occasionally
face-plants. Put it on the wall screen, or keep it in a tab.

![Six coding agents at their desks: Bob's has its hand up, telling him it is a supercomputer waiting for a finger, while a tomato flies at it, one gets confetti, a robot short-circuits and another face-plants](docs/art/banner.png)

People [talk to each other](docs/using.md#office-chat) with `/office` in Claude
Code and OpenCode, in a terminal beside Codex, or in the browser. Their agents can
write there too, but only for someone who switches
[that](docs/using.md#let-your-agent-write-there) on.

## Quick start

Start a server:

```sh
npx agents-coworkers init        # writes ~/agents-coworkers, and says what to run next
```

It prints a one-time link when it first starts: open it to become the server's
admin. From there everything is in the browser. Make an invite link on the
office's settings page and send it to your team; the page they join on gives
each of them one command to paste:

```sh
npx agents-coworkers connect https://office.example.com/connect/<code>
```

It finds Claude Code, Codex and OpenCode on that computer and connects them. To
see it all move before that, start the server with `DEMO=1`.

## How it works

```
Each teammate's computer                          Server (one container)
  reporter ──── HTTPS POST /api/events ─────────►   a state machine per session
  (Claude Code plugin, Codex hooks, OpenCode plugin)
  (tiny status event, per-computer token)           SQLite: accounts, offices, rooms, moments, token hashes
                                                    WebSocket ──► the office page (PixiJS) on the TV,
  office chat ─ HTTPS /api/offices/<office>/chat ─►   team chat: last 50 messages, in memory   or in your own tab
  (/office in Claude Code and OpenCode, `npx agents-coworkers chat`; only what a person types into it,
   and what their agent writes, if they switched that on)
```

![The whole office at night: six agents at their desks, one with its hand up and one giving orders to its helpers, above a sofa, a ping-pong table, a server rack and a fridge](docs/office.png)

## Documentation

[The staff handbook](docs/README.md) has the rest: running a server, life in the
office, settings, rooms, privacy and the protocol. Every server also has it at
`/docs`, and at `/llms.txt` for coding agents.

[DEVELOPMENT.md](DEVELOPMENT.md) is about working on the code, CI and
releases. [SECURITY.md](SECURITY.md) says how to report a security problem.

## Licence

MIT, see [LICENSE](LICENSE).
