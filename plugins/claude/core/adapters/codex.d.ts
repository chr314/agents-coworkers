import { type Category, type EventName, type OfficeEvent } from '../events.ts';
import type { Settings } from '../settings.ts';
import type { HookSpec } from './claude.ts';
/**
 * Codex always waits for SessionEnd, whatever the hook says, and allows it 1 to
 * 3 seconds; everything else runs in the background, so Codex never waits for the office.
 */
export declare const CODEX_HOOKS: Readonly<Record<string, HookSpec>>;
/** Codex has no tool failure (a failed command reads as done) and no idle nudge. */
export declare const CODEX_CAN: ReadonlySet<EventName>;
export declare const CODEX_CATEGORY: Readonly<Record<string, Category>>;
export declare function fromCodex(settings: Settings, input: unknown): OfficeEvent | null;
type CodexHook = {
    type: 'command';
    command: string;
    timeout: number;
    async?: true;
};
export declare function codexHooks(command: string): Record<string, {
    hooks: CodexHook[];
}[]>;
export {};
