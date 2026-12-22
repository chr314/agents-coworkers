# @agents-coworkers/core

What every [agents-coworkers](https://github.com/chr314/agents-coworkers)
integration shares, with no dependencies: the status events and the adapters
that make them from Claude Code, Codex and OpenCode, the hook entry point
(`report`), the office chat client (`chat`, `office`), and what the server's
links look like (`links`).

You do not need it directly: `npx agents-coworkers connect` sets
everything up. What it sends, and what it never sends, is in
[docs/privacy.md](https://github.com/chr314/agents-coworkers/blob/main/docs/privacy.md).

```js
import { createChat } from '@agents-coworkers/core/chat';
```

Node gets the JavaScript in `dist/`, Bun the TypeScript in `src/`.
