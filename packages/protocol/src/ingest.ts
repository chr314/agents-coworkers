import { check, type Static, Strict, Type } from './schema.ts';

// Privacy rule: an ingest event carries nothing about what the agent is working on: no project
// name, path, prompt, command, file or tool name. The schema is strict, so a reporter that sends
// any extra field is refused.

export const PROTOCOL_VERSION = 1;

export const EVENT_NAMES = [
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
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

export const CATEGORIES = ['edit', 'read', 'search', 'shell', 'web', 'subagent', 'plan', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];

export const MODES = ['default', 'plan', 'auto', 'yolo'] as const;
export type Mode = (typeof MODES)[number];

export const AGENT_TOOLS = ['claude', 'codex', 'opencode', 'gemini', 'cursor', 'other'] as const;
export type AgentTool = (typeof AGENT_TOOLS)[number];

/** Closing these sends nothing, so an idle session of theirs is let go sooner. */
export const TOOLS_WITHOUT_GOODBYE: readonly AgentTool[] = ['opencode', 'other'];

export const IngestEvent = Type.Object(
  {
    v: Type.Literal(PROTOCOL_VERSION),
    sid: Type.String({ pattern: '^[a-f0-9]{16}$' }),
    ev: Type.Enum(EVENT_NAMES),
    cat: Type.Optional(Type.Enum(CATEGORIES)),
    mode: Type.Optional(Type.Enum(MODES)),
    sub: Type.Optional(Type.Boolean()),
    tool: Type.Optional(Type.Enum(AGENT_TOOLS)),
    ts: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  },
  Strict,
);
export type IngestEvent = Static<typeof IngestEvent>;

export function parseIngestEvent(value: unknown): IngestEvent | null {
  return check(IngestEvent, value) ? value : null;
}
