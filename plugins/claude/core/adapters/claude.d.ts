import { type Category, type EventName, type OfficeEvent } from '../events.ts';
import type { Settings } from '../settings.ts';
export type HookSpec = {
    ev: EventName;
    sync?: boolean;
    matcher?: string;
};
/**
 * hooks.json is made from this table (`bun run compile`), so the two cannot drift.
 * `sync`: the one hook Claude Code is quitting in, which it must wait for (anything
 * left in the background then dies with it). Every other hook runs in the background:
 * Claude never waits for the office.
 */
export declare const CLAUDE_HOOKS: Readonly<Record<string, HookSpec>>;
export declare const CLAUDE_CAN: ReadonlySet<EventName>;
/** Anything unlisted, including every MCP tool, is "other": a tool's name never leaves the machine. */
export declare const CLAUDE_CATEGORY: Readonly<Record<string, Category>>;
/** `hook` is a hook name (`PreToolUse`); without one, the payload names it. */
export declare function fromClaude(settings: Settings, hook: string | null, input: unknown): OfficeEvent | null;
type CommandHook = {
    type: 'command';
    command: string;
    args: string[];
    async?: true;
    timeout: number;
};
export type ClaudeHooksJson = {
    description: string;
    modules?: string[];
    hooks: Record<string, {
        matcher?: string;
        hooks: CommandHook[];
    }[]>;
};
/** Exec-form commands, none through a shell. */
export declare function claudeHooksJson(modules?: string[]): ClaudeHooksJson;
export {};
