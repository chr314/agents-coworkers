import { asPayload, type Category, type EventName, fromHookPayload, lookup, type OfficeEvent } from '../events.ts';
import type { Settings } from '../settings.ts';

export type HookSpec = { ev: EventName; sync?: boolean; matcher?: string };

/**
 * hooks.json is made from this table (`bun run compile`), so the two cannot drift.
 * `sync`: the one hook Claude Code is quitting in, which it must wait for (anything
 * left in the background then dies with it). Every other hook runs in the background:
 * Claude never waits for the office.
 */
export const CLAUDE_HOOKS: Readonly<Record<string, HookSpec>> = {
  SessionStart: { ev: 'session_start' },
  SessionEnd: { ev: 'session_end', sync: true },
  UserPromptSubmit: { ev: 'prompt' },
  PreToolUse: { ev: 'tool_start' },
  PostToolUse: { ev: 'tool_end' },
  PostToolUseFailure: { ev: 'tool_fail' },
  PermissionRequest: { ev: 'permission_wait' },
  Notification: { ev: 'idle_wait', matcher: 'idle_prompt' },
  Stop: { ev: 'stop' },
  StopFailure: { ev: 'stop_fail' },
  Interrupt: { ev: 'interrupt' },
  SubagentStart: { ev: 'subagent_start' },
  SubagentStop: { ev: 'subagent_stop' },
  PreCompact: { ev: 'compact_start' },
  PostCompact: { ev: 'compact_end' },
};

export const CLAUDE_CAN: ReadonlySet<EventName> = new Set(Object.values(CLAUDE_HOOKS).map((h) => h.ev));

/** Anything unlisted, including every MCP tool, is "other": a tool's name never leaves the machine. */
export const CLAUDE_CATEGORY: Readonly<Record<string, Category>> = {
  Edit: 'edit',
  Write: 'edit',
  MultiEdit: 'edit',
  NotebookEdit: 'edit',
  Read: 'read',
  Glob: 'search',
  Grep: 'search',
  LS: 'search',
  ToolSearch: 'search',
  Bash: 'shell',
  PowerShell: 'shell',
  BashOutput: 'shell',
  KillShell: 'shell',
  Monitor: 'shell',
  WebFetch: 'web',
  WebSearch: 'web',
  Agent: 'subagent',
  Task: 'subagent',
  Workflow: 'subagent',
  EnterPlanMode: 'plan',
  ExitPlanMode: 'plan',
  TodoWrite: 'plan',
  AskUserQuestion: 'plan',
};

/** `hook` is a hook name (`PreToolUse`); without one, the payload names it. */
export function fromClaude(settings: Settings, hook: string | null, input: unknown): OfficeEvent | null {
  const named = hook ?? asPayload(input)?.hook_event_name;
  const ev = lookup(CLAUDE_HOOKS, named)?.ev ?? null;
  return fromHookPayload(settings, 'claude', ev, input, CLAUDE_CATEGORY);
}

type CommandHook = { type: 'command'; command: string; args: string[]; async?: true; timeout: number };
export type ClaudeHooksJson = {
  description: string;
  modules?: string[];
  hooks: Record<string, { matcher?: string; hooks: CommandHook[] }[]>;
};

/** Exec-form commands, none through a shell. */
export function claudeHooksJson(modules: string[] = []): ClaudeHooksJson {
  const hooks: ClaudeHooksJson['hooks'] = {};
  for (const [name, { sync, matcher }] of Object.entries(CLAUDE_HOOKS)) {
    const hook: CommandHook = {
      type: 'command',
      command: 'node',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: Claude Code fills it in, not JavaScript.
      args: ['${CLAUDE_PLUGIN_ROOT}/core/report.js', '--tool', 'claude', name],
      ...(sync ? {} : { async: true }),
      timeout: sync ? 2 : 10,
    };
    hooks[name] = [{ ...(matcher ? { matcher } : {}), hooks: [hook] }];
  }
  return {
    description: 'Reports coarse session status to the agents-coworkers office display, and draws the office chat.',
    ...(modules.length ? { modules } : {}),
    hooks,
  };
}
