/**
 * Our own events: every agent's adapter turns what its agent says into these,
 * and `buildEvent` is the one place an event is made. What leaves the machine
 * is exactly that object, and nothing else:
 *
 *   v     protocol version
 *   sid   salted hash of the session id (not the id itself)
 *   ev    which lifecycle event happened
 *   cat   coarse tool category, e.g. "edit" or "shell" (tool events only)
 *   mode  permission-mode bucket: default | plan | auto | yolo
 *   sub   true when the event came from inside a subagent
 *   tool  which coding agent: claude | codex | opencode (switch it off with shareTool: false)
 *   ts    this machine's clock
 *
 * No project name, path, prompt, command, file name, tool name or tool output.
 */
import { createHash } from 'node:crypto';
import { NO_REDIRECT } from './server.js';
export const PROTOCOL_VERSION = 1;
export const EVENTS = new Set([
    'session_start',
    'session_end',
    'prompt',
    'tool_start',
    'tool_end',
    'tool_fail',
    'permission_wait',
    'idle_wait',
    'stop',
    'stop_fail',
    'interrupt',
    'subagent_start',
    'subagent_stop',
    'compact_start',
    'compact_end',
]);
export const isEventName = (ev) => typeof ev === 'string' && EVENTS.has(ev);
/** The agents this reporter knows. The server also accepts gemini, cursor and other. */
export const TOOLS = ['claude', 'codex', 'opencode'];
export const isTool = (tool) => TOOLS.includes(tool);
/** Permission modes of Claude Code and Codex (they share the names) -> bucket. */
export const MODE = {
    default: 'default',
    plan: 'plan',
    acceptEdits: 'auto',
    auto: 'auto',
    dontAsk: 'auto',
    bypassPermissions: 'yolo',
};
/** Sent while the agent is shutting down or the person is waiting on Esc: a tighter deadline. */
export const URGENT = new Set(['session_end', 'interrupt']);
export const asPayload = (input) => input && typeof input === 'object' ? input : null;
/** `table[key]` for a key from a payload, which is never one every object has, such as `constructor`. */
export function lookup(table, key) {
    return typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined;
}
/** The opaque session id: nobody can work back from it to the real one without the token. */
export const sessionHash = (token, id) => createHash('sha256').update(`${token}:${id}`).digest('hex').slice(0, 16);
/**
 * The one object that is sent. `facts` holds only what an adapter has already
 * reduced to coarse values: the category, the mode bucket, the subagent flag.
 */
export function buildEvent(settings, tool, sessionId, ev, facts = {}) {
    if (!isEventName(ev) || typeof sessionId !== 'string' || !sessionId)
        return null;
    const event = {
        v: PROTOCOL_VERSION,
        sid: sessionHash(settings.token, sessionId),
        ev,
        ts: facts.ts ?? Date.now(),
    };
    if (ev === 'tool_start')
        event.cat = facts.cat ?? 'other';
    if (facts.mode)
        event.mode = facts.mode;
    if (facts.sub)
        event.sub = true;
    if (settings.shareTool && isTool(tool))
        event.tool = tool;
    return event;
}
/** The hook payload is read for four things only. */
export function fromHookPayload(settings, tool, ev, input, category) {
    const payload = asPayload(input);
    if (!ev || !payload)
        return null;
    // A tool that was interrupted by the person did not really fail.
    if (ev === 'tool_fail' && payload.is_interrupt === true)
        ev = 'tool_end';
    const lifecycle = ev === 'subagent_start' || ev === 'subagent_stop';
    return buildEvent(settings, tool, payload.session_id, ev, {
        cat: lookup(category, payload.tool_name),
        mode: lookup(MODE, payload.permission_mode),
        sub: !lifecycle && typeof payload.agent_id === 'string' && payload.agent_id !== '',
    });
}
export const deadline = (ev) => (URGENT.has(ev) ? 500 : 4000);
export async function send(settings, event) {
    if (!event || !settings.url || !settings.token)
        return;
    try {
        await fetch(`${settings.url}/api/events`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${settings.token}` },
            body: JSON.stringify(event),
            signal: AbortSignal.timeout(deadline(event.ev)),
            ...NO_REDIRECT,
        });
    }
    catch {
        // The office is a nice-to-have: an outage must never reach the session.
    }
}
