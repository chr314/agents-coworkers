import { type Category, type EventName, type OfficeEvent } from '../events.ts';
import { type Settings } from '../settings.ts';
export declare const OPENCODE_CATEGORY: Readonly<Record<string, Category>>;
export declare const OPENCODE_EVENTS: readonly ['session.created', 'session.deleted', 'session.archived', 'session.execution.started', 'session.execution.succeeded', 'session.execution.failed', 'session.execution.interrupted', 'permission.asked', 'permission.replied', 'session.compaction.started', 'session.compaction.ended', 'session.compaction.failed', 'location.shutdown'];
/** OpenCode has no idle nudge; a session ends only when deleted, archived or shut down. */
export declare const OPENCODE_CAN: ReadonlySet<EventName>;
/**
 * OpenCode asks for permission on nearly every tool and often answers itself
 * at once. A question still open after this long is shown as waiting for a
 * human; one answered sooner never is, so characters do not flicker.
 */
export declare const OPENCODE_ASK_MS = 1500;
export declare const OPENCODE_SHUTDOWN_MS = 500;
export type Schedule = (ms: number, fn: () => void) => void;
export type OpencodeTranslator = {
    tool(phase: 'before' | 'after', e: unknown): void;
    event(event: unknown): void;
};
/**
 * Kept apart from the plugin so it can be tested without OpenCode. A child session
 * (OpenCode's subagent) is shown as its parent delegating, as Claude Code's subagents are.
 */
export declare function opencodeTranslator(settings: Settings, { post, now, schedule, }: {
    post: (event: OfficeEvent) => void;
    now?: () => number;
    schedule?: Schedule;
}): OpencodeTranslator;
export declare function settleWithin(promises: readonly Promise<unknown>[], ms: number, schedule?: Schedule): Promise<void>;
/** The part of OpenCode's plugin context this plugin uses. */
export type OpencodeContext = {
    tool: {
        hook(name: 'execute.before' | 'execute.after', fn: (input: unknown) => void): Promise<{
            dispose(): Promise<unknown>;
        }>;
    };
    event: {
        subscribe(options: {
            types: readonly (typeof OPENCODE_EVENTS)[number][];
            signal: AbortSignal;
        }): AsyncIterable<unknown>;
    };
    mcp: {
        transform(fn: (servers: {
            set(name: string, server: {
                type: 'remote';
                url: string;
                oauth: false;
                headers: Record<string, string>;
            }): void;
        }) => void): Promise<{
            dispose(): Promise<unknown>;
        }>;
    };
};
/**
 * OpenCode's "V2" plugin shape. Every hook returns at once and never throws: a throw in
 * `execute.before` would block the tool, and a hook that waited for the office would slow every tool down.
 */
export declare const opencode: {
    id: string;
    setup(ctx: OpencodeContext): Promise<(() => Promise<void>) | undefined>;
};
