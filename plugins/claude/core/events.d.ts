import type { Settings } from './settings.ts';
export declare const PROTOCOL_VERSION = 1;
export type EventName = 'session_start' | 'session_end' | 'prompt' | 'tool_start' | 'tool_end' | 'tool_fail' | 'permission_wait' | 'idle_wait' | 'stop' | 'stop_fail' | 'interrupt' | 'subagent_start' | 'subagent_stop' | 'compact_start' | 'compact_end';
export declare const EVENTS: ReadonlySet<string>;
export declare const isEventName: (ev: unknown) => ev is EventName;
export type Category = 'edit' | 'read' | 'search' | 'shell' | 'web' | 'subagent' | 'plan' | 'other';
export type Mode = 'default' | 'plan' | 'auto' | 'yolo';
export type Tool = 'claude' | 'codex' | 'opencode';
/** The agents this reporter knows. The server also accepts gemini, cursor and other. */
export declare const TOOLS: readonly Tool[];
export declare const isTool: (tool: unknown) => tool is Tool;
/** Permission modes of Claude Code and Codex (they share the names) -> bucket. */
export declare const MODE: Readonly<Record<string, Mode>>;
/** Sent while the agent is shutting down or the person is waiting on Esc: a tighter deadline. */
export declare const URGENT: ReadonlySet<string>;
export type OfficeEvent = {
    v: typeof PROTOCOL_VERSION;
    sid: string;
    ev: EventName;
    cat?: Category;
    mode?: Mode;
    sub?: true;
    tool?: Tool;
    ts: number;
};
/** What an adapter has already reduced to coarse values. */
export type Facts = {
    cat?: Category | undefined;
    mode?: Mode | undefined;
    sub?: boolean;
    ts?: number;
};
/** An agent's JSON as far as it is trusted: any field may be missing, or of any type. */
export type Payload = {
    readonly [field: string]: unknown;
};
export declare const asPayload: (input: unknown) => Payload | null;
/** `table[key]` for a key from a payload, which is never one every object has, such as `constructor`. */
export declare function lookup<T>(table: Readonly<Record<string, T>>, key: unknown): T | undefined;
/** The opaque session id: nobody can work back from it to the real one without the token. */
export declare const sessionHash: (token: string, id: string) => string;
/**
 * The one object that is sent. `facts` holds only what an adapter has already
 * reduced to coarse values: the category, the mode bucket, the subagent flag.
 */
export declare function buildEvent(settings: Pick<Settings, 'token' | 'shareTool'>, tool: Tool, sessionId: unknown, ev: unknown, facts?: Facts): OfficeEvent | null;
/** The hook payload is read for four things only. */
export declare function fromHookPayload(settings: Settings, tool: Tool, ev: EventName | null, input: unknown, category: Readonly<Record<string, Category>>): OfficeEvent | null;
export declare const deadline: (ev: string) => number;
export declare function send(settings: Settings, event: OfficeEvent | null): Promise<void>;
