# Working on agents-coworkers

For development, `bun run dev` runs the server with reload on port 3000 and
Vite on http://localhost:5173, which passes `/api` and `/packs` on to it.

```sh
bun test            # server, protocol, engine, room editor model, core and the npx package
bun run test:plugin # the Claude Code chat pane, run by Claude Code's own test runner
bun run compile     # after changing packages/core: rebuild the Claude plugin's copy of it (committed)
bun run test:e2e    # the pages in a real browser (Playwright); needs `bun run build` first
bun run typecheck
bun run lint
```

`test:e2e` starts its own server on port 38965 (`E2E_PORT`) with a throwaway
data folder. Where Playwright's browser is not installed, point `E2E_CHROME`
at a Chrome on the machine.

`bun run simulate --token acw_… --sessions 8` fills an office with fake agents
over HTTP, as a real reporter would. The token is a computer's agent token:
see [docs/configuration.md](docs/configuration.md#an-agent-token-by-hand).

The documentation is `docs/*.md` and nowhere else. A new page goes in the index,
`docs/README.md`; a test fails while a link leads nowhere. `###` headings between `<!-- tabs -->` and
`<!-- /tabs -->` are tabs on the site, for the same steps with Docker and with Podman.

## Layout

```
packages/protocol  what goes over the wire and into files: status events, display messages, chat,
                   API bodies, office settings, rooms, packs, the art formats, saved moments
packages/engine    the office itself, used by the pages: the simulation (sim/, no drawing, runs on
                   an injected clock and dice), rooms and path finding (room/), lines (lines/),
                   loading and drawing the packs' art (art/, render/)
packs              what ships with the server, one folder per pack: default (the office, the characters, the
                   agents' logos) and five themed ones, each with a room, furniture and lines
apps/server        Bun + Hono + Drizzle on SQLite. app.ts puts the parts together; one folder per area
                   (auth, offices, sessions, chat, moments, rooms, realtime, admin, web). In each,
                   routes.ts checks access and reads the request, service.ts holds the rules and
                   transactions, store.ts the queries; sessions/reducer.ts is the state machine,
                   sessions/live.ts the seam for sharing live state between instances
apps/web           Vite + Preact, one app: app/ has the router and every page (the office, front page,
                   join, connect, sign-in, settings, office settings, room editor, admin, handbook),
                   each loaded when first opened; display/ is what draws and runs the office page (PixiJS)
packages/core      npm @agents-coworkers/core, what every agent shares, no dependencies: our events
                   (src/events.ts), one adapter per agent turning its hooks or events into them
                   (src/adapters/), the hook entry point (src/report.ts), and the office chat client
                   and its words (src/chat.ts, src/office.ts); tests on captured payloads (fixtures/)
packages/cli       the npx package (npm @agents-coworkers/cli): connect, status, chat, open, remove,
                   init; one installer per agent (src/lib/agents/)
packages/alias     npm agents-coworkers, the short name: runs the same version of the CLI
plugins/claude-mcp Claude Code plugin with only the office's MCP address, installed by connect --mcp
plugins/claude     Claude Code plugin: hooks.json (made from the Claude adapter) and the chat pane
                   (hooks/chat.tsx)
plugins/opencode   OpenCode plugin (npm @agents-coworkers/opencode): server.js for status, tui.tsx
                   for the chat
plugins/codex      the hooks connect adds to ~/.codex/hooks.json, as a file to read or copy by hand
.claude-plugin     marketplace manifest, so this repository is its own marketplace
scripts/compile.ts builds packages/core and packages/cli into their dist/ (tsc), copies the core
                   into plugins/claude/core and plugins/opencode/core, and writes the hook files
                   (bun run compile); the Claude plugin's copy is committed, because the plugin
                   installs from this repository, and a test fails while it differs
docs               the handbook, the only copy of it: apps/web/handbook.ts makes the pages under /docs,
                   their Markdown and /llms.txt from it at build time; README.md is the index
```

## CI and releases

Every pull request and push to `main` runs `.github/workflows/ci.yml`: lint,
types and unit tests; the pages in a browser; the Claude Code plugin's checks;
the four npm packages packed, installed in an empty folder and run on Node 22
and 26 (and on Windows); the CLI's tests on Windows; and the server image built
and started on Intel and ARM. The same on macOS is `macos.yml`, which may fail
and which no release waits for: GitHub often has no Mac free. On a public
repository all of it is free. `scripts/ci/` holds the checks it runs, which also work locally:

```sh
bash scripts/ci/pack.sh out/packages            # the npm packages, as published
node scripts/ci/try-packages.mjs out/packages   # installed and run, Node only
bash scripts/ci/try-image.sh <image>            # a built server image, started and checked
```

Dependabot proposes updates to the actions, the dependencies, the Bun image and
the Claude Code that CI uses, once a week. Bun itself is changed by hand:
`packageManager` in `package.json` and the Dockerfile's two `FROM` lines,
together (a test checks that they agree).

### Releasing

On `main`, with everything committed:

```sh
bun run release    # asks which version; or say it: bun run release minor
```

[bumpp](https://github.com/antfu-collective/bumpp) writes the new version in the
files `bump.config.ts` lists (tests check they agree), runs lint, types and unit
tests, commits, tags and pushes. If a check fails, nothing is committed:
`git checkout .` puts the files back. Then approve the release on GitHub, where
it waits for you once its checks have passed.

`.github/workflows/release.yml` runs the whole of CI on the tagged commit,
builds the server image and the npm packages once, tries exactly those, and
only then publishes them: the image as `:0.2.0`, `:0.2` and `:latest`, the
packages on npm. Last, it makes the GitHub release; its notes list the pull
requests since the one before, and link to all changes. If anything fails before
publishing, nothing is published; a run that fails part way through can be
re-run, and goes on where it stopped.

A tag with a dash, such as `v0.2.0-rc.1`, is a pre-release: no `:latest`, and
npm's `next` instead of `latest`.

npm takes the packages by trusted publishing: no token is kept anywhere.

### Setting up releases, once

On GitHub, in the repository's settings:

- **Rules**: for `main`, require pull requests and the CI checks to pass, but let yourself bypass that, as `bun run release` pushes to it; for tags `v*`, only you may create them.
- **Environments**: add one called `release`, limited to tags `v*`. Add yourself as a required reviewer to approve each release before it publishes.
- **Actions, General**: workflow permissions "Read repository contents".
- **Security**: switch on private vulnerability reporting, which [SECURITY.md](SECURITY.md) sends people to.
- After the first release: in the image's package settings on `ghcr.io`, make it public and link it to this repository (a new package starts private).

npm can only trust a workflow for a package that exists, so the first release
goes like this:

1. Push the first tag. The image is published; the npm step fails, as no package trusts the workflow yet.
2. Download `release-packages` from that run (the packages it built and tried), and publish them yourself, in this order: `npm login`, then `npm publish <file> --access public` for `agents-coworkers-core-*.tgz`, `agents-coworkers-cli-*.tgz`, `agents-coworkers-*.tgz` and `agents-coworkers-opencode-*.tgz`.
3. On npmjs.com, for each of the four packages, under Settings, Trusted publishing: add GitHub Actions with this repository, the workflow `release.yml` and the environment `release`. Then, under Publishing access, choose to require two-factor authentication and disallow tokens.

From the second release on, `bun run release` is all it takes.
