# @agents-coworkers/opencode

The OpenCode plugin of [agents-coworkers](https://github.com/chr314/agents-coworkers):
your OpenCode sessions as characters on your team's office screen, and the
office chat inside OpenCode.

- **Status** (`server.js`): coarse events only (thinking, editing, waiting…),
  never project names, prompts, commands, file names or tool output.
- **Chat** (`tui.tsx`): `/office` opens the chat in the session panel (Enter
  writes), `/office <message>` sends one line, `/office open` gives a one-time
  link to the office in your browser. `R` in the panel, or "Office requests" in
  the command palette, asks colleagues for help or a review and answers theirs.
  New messages show as a toast and a count
  in the prompt footer. The model never sees the chat, and writes
  in it only if you switch that on (`npx agents-coworkers connect --mcp`).

## Install

The easy way sets up every coding agent on the computer, this one included:

```sh
npx agents-coworkers connect <connect link from the join page or your settings>
```

It copies this plugin to `~/.config/opencode/plugins/agents-coworkers/`, where
OpenCode loads it by itself. To use the npm package instead, connect the other
agents only (`--only claude,codex`; your settings are saved all the same) and
add the package to `plugins` in your global `opencode.json`:

```json
{ "plugins": ["@agents-coworkers/opencode"] }
```

Not both: OpenCode would then report every session twice.

The server address and your token are read from
`~/.config/agents-coworkers/config.json` (readable by you only), or from
`AGENTS_COWORKERS_URL` and `AGENTS_COWORKERS_TOKEN`. They never go in
`opencode.json`, which projects often commit.
