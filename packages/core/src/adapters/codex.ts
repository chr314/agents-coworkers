import { asPayload, type Category, type EventName, fromHookPayload, lookup, type OfficeEvent } from '../events.ts';
import type { Settings } from '../settings.ts';
import type { HookSpec } from './claude.ts';

/**
 * Codex always waits for SessionEnd, whatever the hook says, and allows it 1 to
 * 3 seconds; everything else runs in the background, so Codex never waits for the office.
 */
export const CODEX_HOOKS: Readonly<Record<string, HookSpec>> = {
  SessionStart: { ev: 'session_start' },
  SessionEnd: { ev: 'session_end', sync: true },
  UserPromptSubmit: { ev: 'prompt' },
  PreToolUse: { ev: 'tool_start' },
  PostToolUse: { ev: 'tool_end' },
  PermissionRequest: { ev: 'permission_wait' },
  Stop: { ev: 'stop' },
  Interrupt: { ev: 'interrupt' },
  SubagentStart: { ev: 'subagent_start' },
  SubagentStop: { ev: 'subagent_stop' },
  PreCompact: { ev: 'compact_start' },
  PostCompact: { ev: 'compact_end' },
  // Only a failed answer from the model is news: it is the turn failing.
  PostModelRequest: { ev: 'stop_fail' },
};

/** Codex has no tool failure (a failed command reads as done) and no idle nudge. */
export const CODEX_CAN: ReadonlySet<EventName> = new Set(Object.values(CODEX_HOOKS).map((h) => h.ev));

export const CODEX_CATEGORY: Readonly<Record<string, Category>> = {
  Bash: 'shell',
  exec_command: 'shell',
  shell: 'shell',
  local_shell: 'shell',
  write_stdin: 'shell',
  apply_patch: 'edit',
  Edit: 'edit',
  Write: 'edit',
  read_file: 'read',
  view_image: 'read',
  list_dir: 'search',
  grep_files: 'search',
  glob_files: 'search',
  tool_search: 'search',
  web_search: 'web',
  WebSearch: 'web',
  spawn_agent: 'subagent',
  Agent: 'subagent',
  wait_agent: 'subagent',
  send_input: 'subagent',
  close_agent: 'subagent',
  update_plan: 'plan',
  request_user_input: 'plan',
};

export function fromCodex(settings: Settings, input: unknown): OfficeEvent | null {
  const payload = asPayload(input);
  const name = payload?.hook_event_name;
  if (name === 'PostModelRequest') {
    // The main thread's own answer failed; a subagent's or a compaction's is not the turn. Codex may
    // still retry it: the next event then puts the character back to work.
    const failed = payload?.status === 'failed' && payload.kind === 'sampling' && !payload.agent_id;
    if (!failed) return null;
  }
  return fromHookPayload(settings, 'codex', lookup(CODEX_HOOKS, name)?.ev ?? null, input, CODEX_CATEGORY);
}

type CodexHook = { type: 'command'; command: string; timeout: number; async?: true };

export function codexHooks(command: string): Record<string, { hooks: CodexHook[] }[]> {
  const hooks: Record<string, { hooks: CodexHook[] }[]> = {};
  for (const [name, { sync }] of Object.entries(CODEX_HOOKS)) {
    const hook: CodexHook = { type: 'command', command, timeout: sync || name === 'Interrupt' ? 2 : 10 };
    if (!sync) hook.async = true;
    hooks[name] = [{ hooks: [hook] }];
  }
  return hooks;
}
