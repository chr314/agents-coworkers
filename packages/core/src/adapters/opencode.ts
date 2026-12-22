import {
  asPayload,
  buildEvent,
  type Category,
  type EventName,
  type Facts,
  lookup,
  type Mode,
  type OfficeEvent,
  send,
} from '../events.ts';
import { loadMcp, loadSettings, type Settings } from '../settings.ts';

export const OPENCODE_CATEGORY: Readonly<Record<string, Category>> = {
  shell: 'shell',
  bash: 'shell',
  edit: 'edit',
  write: 'edit',
  patch: 'edit',
  apply_patch: 'edit',
  multiedit: 'edit',
  read: 'read',
  grep: 'search',
  glob: 'search',
  list: 'search',
  codesearch: 'search',
  lsp: 'search',
  webfetch: 'web',
  websearch: 'web',
  task: 'subagent',
  todowrite: 'plan',
  todoread: 'plan',
  plan_enter: 'plan',
  plan_exit: 'plan',
  question: 'plan',
};

export const OPENCODE_EVENTS = [
  'session.created',
  'session.deleted',
  'session.archived',
  'session.execution.started',
  'session.execution.succeeded',
  'session.execution.failed',
  'session.execution.interrupted',
  'permission.asked',
  'permission.replied',
  'session.compaction.started',
  'session.compaction.ended',
  'session.compaction.failed',
  'location.shutdown',
] as const;

/** OpenCode has no idle nudge; a session ends only when deleted, archived or shut down. */
export const OPENCODE_CAN: ReadonlySet<EventName> = new Set<EventName>([
  'session_start',
  'session_end',
  'prompt',
  'tool_start',
  'tool_end',
  'tool_fail',
  'permission_wait',
  'stop',
  'stop_fail',
  'interrupt',
  'subagent_start',
  'subagent_stop',
  'compact_start',
  'compact_end',
]);

/**
 * OpenCode asks for permission on nearly every tool and often answers itself
 * at once. A question still open after this long is shown as waiting for a
 * human; one answered sooner never is, so characters do not flicker.
 */
export const OPENCODE_ASK_MS = 1500;

export const OPENCODE_SHUTDOWN_MS = 500;

export type Schedule = (ms: number, fn: () => void) => void;

export type OpencodeTranslator = {
  tool(phase: 'before' | 'after', e: unknown): void;
  event(event: unknown): void;
};

/**
 * Kept apart from the plugin so it can be tested without OpenCode. A child session
 * (OpenCode's subagent) is shown as its parent delegating, as Claude Code's subagents are.
 */
export function opencodeTranslator(
  settings: Settings,
  {
    post,
    now = () => Date.now(),
    schedule = (ms, fn) => setTimeout(fn, ms),
  }: { post: (event: OfficeEvent) => void; now?: () => number; schedule?: Schedule },
): OpencodeTranslator {
  const parents = new Map<string, string>();
  const modes = new Map<string, Mode>();
  /** The category of the tool last started, to go back to after a question. */
  const lastCat = new Map<string, Category | undefined>();
  const asks = new Map<string, 'open' | 'shown'>();
  const seen = new Set<string>();

  const emit = (sessionID: string, ev: EventName, facts: Facts = {}) => {
    const parent = parents.get(sessionID);
    const id = parent ?? sessionID;
    if (parent) {
      // Inside a child: its tools show on the parent; its start and end are the parent's subagent coming and going.
      if (ev === 'session_start') ev = 'subagent_start';
      else if (ev === 'stop' || ev === 'stop_fail' || ev === 'interrupt' || ev === 'session_end') ev = 'subagent_stop';
      else if (ev === 'tool_start' || ev === 'tool_end' || ev === 'tool_fail') facts = { ...facts, sub: true };
      else return;
    }
    seen.add(id);
    const event = buildEvent(settings, 'opencode', id, ev, { mode: modes.get(id), ts: now(), ...facts });
    if (event) post(event);
  };

  return {
    tool(phase, input) {
      const e = asPayload(input);
      if (!e || typeof e.sessionID !== 'string') return;
      if (typeof e.agent === 'string' && !parents.has(e.sessionID))
        modes.set(e.sessionID, e.agent === 'plan' ? 'plan' : 'default');
      if (phase === 'before') {
        const cat = lookup(OPENCODE_CATEGORY, e.tool);
        lastCat.set(e.sessionID, cat);
        emit(e.sessionID, 'tool_start', { cat });
      } else {
        emit(e.sessionID, e.status === 'error' ? 'tool_fail' : 'tool_end');
      }
    },

    event(input) {
      const event = asPayload(input);
      const data = asPayload(event?.data) ?? {};
      const sessionID = data.sessionID;
      if (event?.type === 'location.shutdown') {
        for (const id of seen) {
          const bye = buildEvent(settings, 'opencode', id, 'session_end', { ts: now() });
          if (bye) post(bye);
        }
        seen.clear();
        return;
      }
      if (typeof sessionID !== 'string') return;
      switch (event?.type) {
        case 'session.created':
          if (typeof data.parentID === 'string' && data.parentID)
            parents.set(sessionID, parents.get(data.parentID) ?? data.parentID);
          emit(sessionID, 'session_start');
          return;
        case 'session.deleted':
        case 'session.archived':
          emit(sessionID, 'session_end');
          seen.delete(parents.get(sessionID) ?? sessionID);
          parents.delete(sessionID);
          modes.delete(sessionID);
          lastCat.delete(sessionID);
          return;
        case 'session.execution.started':
          return emit(sessionID, 'prompt');
        case 'session.execution.succeeded':
          return emit(sessionID, 'stop');
        case 'session.execution.failed':
          return emit(sessionID, 'stop_fail');
        case 'session.execution.interrupted':
          return emit(sessionID, data.reason === 'user' ? 'interrupt' : 'stop');
        case 'session.compaction.started':
          return emit(sessionID, 'compact_start');
        case 'session.compaction.ended':
        case 'session.compaction.failed':
          return emit(sessionID, 'compact_end');
        case 'permission.asked': {
          const ask = data.id;
          if (typeof ask !== 'string') return;
          asks.set(ask, 'open');
          schedule(OPENCODE_ASK_MS, () => {
            if (asks.get(ask) !== 'open') return;
            asks.set(ask, 'shown');
            emit(sessionID, 'permission_wait');
          });
          return;
        }
        case 'permission.replied': {
          const ask = data.requestID;
          if (typeof ask !== 'string') return;
          const state = asks.get(ask);
          asks.delete(ask);
          // Back to work, unless the person said no (then the tool fails, which says so itself).
          if (state === 'shown' && data.reply !== 'reject')
            emit(sessionID, 'tool_start', { cat: lastCat.get(sessionID) });
          return;
        }
      }
    },
  };
}

export function settleWithin(
  promises: readonly Promise<unknown>[],
  ms: number,
  schedule: Schedule = (wait, fn) => setTimeout(fn, wait),
): Promise<void> {
  return Promise.race([Promise.all(promises).then(() => {}), new Promise<void>((resolve) => schedule(ms, resolve))]);
}

/** The part of OpenCode's plugin context this plugin uses. */
export type OpencodeContext = {
  tool: {
    hook(
      name: 'execute.before' | 'execute.after',
      fn: (input: unknown) => void,
    ): Promise<{ dispose(): Promise<unknown> }>;
  };
  event: {
    subscribe(options: {
      types: readonly (typeof OPENCODE_EVENTS)[number][];
      signal: AbortSignal;
    }): AsyncIterable<unknown>;
  };
  mcp: {
    transform(
      fn: (servers: {
        set(name: string, server: { type: 'remote'; url: string; oauth: false; headers: Record<string, string> }): void;
      }) => void,
    ): Promise<{ dispose(): Promise<unknown> }>;
  };
};

/**
 * OpenCode's "V2" plugin shape. Every hook returns at once and never throws: a throw in
 * `execute.before` would block the tool, and a hook that waited for the office would slow every tool down.
 */
export const opencode = {
  id: 'agents-coworkers',
  async setup(ctx: OpencodeContext): Promise<(() => Promise<void>) | undefined> {
    const settings = loadSettings();
    if (!settings.url || !settings.token) return;
    const pending = new Set<Promise<void>>();
    const post = (event: OfficeEvent) => {
      const sent = send(settings, event);
      pending.add(sent);
      void sent.finally(() => pending.delete(sent));
    };
    const translate = opencodeTranslator(settings, { post });
    const guard = (fn: (input: unknown) => void) => (input?: unknown) => {
      try {
        fn(input);
      } catch {
        // never disturb OpenCode
      }
    };

    const registrations: { dispose(): Promise<unknown> }[] = await Promise.all([
      ctx.tool.hook(
        'execute.before',
        guard((e) => translate.tool('before', e)),
      ),
      ctx.tool.hook(
        'execute.after',
        guard((e) => translate.tool('after', e)),
      ),
    ]).catch(() => []);
    const mcp = loadMcp();
    if (mcp?.agents.includes('opencode')) {
      const headers = { Authorization: `Bearer ${mcp.token}` };
      await ctx.mcp
        .transform((servers) =>
          servers.set('agents-coworkers', { type: 'remote', url: mcp.url, oauth: false, headers }),
        )
        .then((added) => registrations.push(added))
        .catch(() => {});
    }

    const stop = new AbortController();
    void (async () => {
      for await (const event of ctx.event.subscribe({ types: OPENCODE_EVENTS, signal: stop.signal })) {
        guard(() => translate.event(event))();
      }
    })().catch(() => {});

    return async () => {
      stop.abort();
      translate.event({ type: 'location.shutdown', data: {} });
      // Quitting waits for the goodbyes a moment, never for a slow office.
      await settleWithin([...pending], OPENCODE_SHUTDOWN_MS);
      await Promise.all(registrations.map((r) => r.dispose().catch(() => {})));
    };
  },
};
