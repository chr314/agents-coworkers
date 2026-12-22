#!/usr/bin/env node
/**
 * agents-coworkers reporter: tells the team's office that a coding agent is
 * thinking, editing, waiting and so on. No dependencies; run by hooks:
 *
 *   Claude Code   node report.js --tool claude <Hook>   (hooks.json names the hook)
 *   Codex         node report.js --tool codex           (the payload names the hook)
 *
 * OpenCode loads adapters/opencode.js in its own process instead.
 *
 * What leaves this machine is the object `buildEvent` (events.js) makes, and
 * nothing else. To see for yourself, pipe a payload in with --dry-run: it
 * prints the event and sends nothing.
 *
 * The reporter must never disturb the session: it prints nothing to stdout,
 * swallows every error and always exits 0.
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CLAUDE_HOOKS, fromClaude } from './adapters/claude.js';
import { fromCodex } from './adapters/codex.js';
import { isTool, lookup, send } from './events.js';
import { loadSettings } from './settings.js';
function readStdin(limitMs) {
    return new Promise((resolve) => {
        if (process.stdin.isTTY)
            return resolve('');
        let data = '';
        const done = () => resolve(data);
        const timer = setTimeout(done, limitMs);
        process.stdin.setEncoding('utf8');
        process.stdin.on('data', (chunk) => {
            data += chunk;
        });
        process.stdin.on('end', () => {
            clearTimeout(timer);
            done();
        });
        process.stdin.on('error', () => {
            clearTimeout(timer);
            done();
        });
    });
}
export function parseArgs(args) {
    const at = args.indexOf('--tool');
    return {
        tool: at >= 0 ? args[at + 1] : 'claude',
        hook: args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--tool') ?? null,
        dryRun: args.includes('--dry-run'),
    };
}
/**
 * The payload is piped in at once; the cap only matters if it never closes.
 * Kept short where the agent waits on us.
 */
function stdinLimit(tool, hook) {
    if (tool === 'codex')
        return 300;
    return lookup(CLAUDE_HOOKS, hook)?.sync ? 300 : 1500;
}
async function main(argv) {
    const { tool, hook, dryRun } = parseArgs(argv.slice(2));
    if (!isTool(tool) || tool === 'opencode')
        return;
    const settings = loadSettings();
    if (!dryRun && (!settings.url || !settings.token))
        return;
    let input;
    try {
        input = JSON.parse(await readStdin(stdinLimit(tool, hook)));
    }
    catch {
        return;
    }
    const event = tool === 'codex' ? fromCodex(settings, input) : fromClaude(settings, hook, input);
    if (!event)
        return;
    if (dryRun || process.env.AGENTS_COWORKERS_DEBUG === '1')
        console.error(JSON.stringify(event));
    if (!dryRun)
        await send(settings, event);
}
// Imported (by a test) it only exports; run as a script it reports.
const runDirectly = (() => {
    try {
        return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
    }
    catch {
        return false;
    }
})();
if (runDirectly)
    main(process.argv)
        .catch(() => { })
        .finally(() => process.exit(0));
