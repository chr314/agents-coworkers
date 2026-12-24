import type { AgentState, AgentTool, Category, IngestEvent, Mode, Moment } from '@agents-coworkers/protocol';

/** One coding-agent session, mutated in place by `reduce`. */
export interface Session {
  state: AgentState;
  activity: Category | null;
  mode: Mode;
  tool: AgentTool | null;
  since: number;
  joinedAt: number;
  turnStartedAt: number | null;
  toolCount: number;
  failStreak: number;
  subagents: number;
  /** Newest reporter timestamp seen; older events don't change state. */
  lastTs: number;
  lastSeen: number;
  /**
   * Its turn ended and the next prompt has not come, though a subagent may still be at work. Not set
   * for a session that only went silent.
   */
  waiting: boolean;
  resume: { state: AgentState; activity: Category | null; waiting: boolean } | null;
}

export interface ReduceResult {
  moments: Moment[];
  ended: boolean;
}

const BIG_TURN_MS = 3 * 60_000;
const BIG_TURN_TOOLS = 25;

export function newSession(now: number): Session {
  return {
    state: 'idle',
    activity: null,
    mode: 'default',
    tool: null,
    since: now,
    joinedAt: now,
    turnStartedAt: null,
    toolCount: 0,
    failStreak: 0,
    subagents: 0,
    lastTs: 0,
    lastSeen: now,
    waiting: false,
    resume: null,
  };
}

function setState(s: Session, state: AgentState, activity: Category | null, now: number): void {
  if (s.state !== state) s.since = now;
  s.state = state;
  s.activity = activity;
  if (state !== 'idle' && state !== 'asking') s.waiting = false;
}

function endTurn(s: Session, now: number): void {
  setState(s, 'idle', null, now);
  s.turnStartedAt = null;
  s.resume = null;
}

/**
 * `now` is server time; the event's own `ts` is only used to drop state changes that arrive out
 * of order (hooks post asynchronously).
 */
export function reduce(s: Session, e: IngestEvent, now: number): ReduceResult {
  const result: ReduceResult = { moments: [], ended: false };
  const stale = e.ts < s.lastTs;
  s.lastTs = Math.max(s.lastTs, e.ts);
  s.lastSeen = now;

  // Counters and endings apply whatever the arrival order.
  switch (e.ev) {
    case 'session_end':
      result.ended = true;
      return result;
    case 'subagent_start':
      s.subagents += 1;
      return result;
    case 'subagent_stop':
      s.subagents = Math.max(0, s.subagents - 1);
      // The last one outlived the turn, and nothing else is going to end what it was seen doing.
      if (s.subagents === 0 && s.waiting && s.state === 'working') endTurn(s, now);
      return result;
    case 'tool_start':
      s.toolCount += 1;
      break;
    default:
      break;
  }

  if (e.tool) s.tool = e.tool;
  if (stale) return result;
  if (e.mode) s.mode = e.mode;

  // Work done inside a subagent shows as the parent delegating, not as the
  // parent using that tool itself.
  if (e.sub && (e.ev === 'tool_start' || e.ev === 'tool_end' || e.ev === 'tool_fail')) {
    if (s.state === 'idle') {
      const { waiting } = s;
      s.turnStartedAt ??= now;
      setState(s, 'working', 'subagent', now);
      s.waiting = waiting;
    }
    return result;
  }

  switch (e.ev) {
    case 'session_start':
      // Also fires on resume and after a compaction: never resets a live session.
      break;

    case 'prompt':
      s.turnStartedAt = now;
      s.toolCount = 0;
      s.failStreak = 0;
      s.resume = null;
      setState(s, 'thinking', null, now);
      break;

    case 'tool_start':
      s.turnStartedAt ??= now;
      setState(s, 'working', e.cat ?? 'other', now);
      break;

    case 'tool_end':
      if (s.failStreak >= 3) result.moments.push('relief');
      s.failStreak = 0;
      s.turnStartedAt ??= now;
      setState(s, 'thinking', null, now);
      break;

    case 'tool_fail':
      s.failStreak += 1;
      if (s.failStreak >= 2) result.moments.push('facepalm');
      s.turnStartedAt ??= now;
      setState(s, 'thinking', null, now);
      break;

    case 'permission_wait':
      setState(s, 'blocked', s.activity, now);
      break;

    case 'idle_wait':
      if (s.state === 'idle') setState(s, 'asking', null, now);
      break;

    case 'stop': {
      const long = s.turnStartedAt !== null && now - s.turnStartedAt >= BIG_TURN_MS;
      if (long || s.toolCount >= BIG_TURN_TOOLS) result.moments.push('celebrate');
      endTurn(s, now);
      s.waiting = true;
      break;
    }

    case 'stop_fail':
      result.moments.push('short_circuit');
      endTurn(s, now);
      s.waiting = true;
      break;

    case 'interrupt':
      result.moments.push('startled');
      endTurn(s, now);
      s.waiting = true;
      break;

    case 'compact_start':
      if (s.state !== 'compacting') s.resume = { state: s.state, activity: s.activity, waiting: s.waiting };
      setState(s, 'compacting', null, now);
      break;

    case 'compact_end': {
      const back = s.resume ?? { state: 'idle' as AgentState, activity: null, waiting: false };
      s.resume = null;
      if (s.state === 'compacting') {
        setState(s, back.state, back.activity, now);
        s.waiting = back.waiting;
      }
      break;
    }
  }

  return result;
}

/** A busy session that stops reporting has most likely crashed. */
export function sweep(s: Session, now: number, staleMs: number, expireMs: number): 'keep' | 'changed' | 'expire' {
  const silent = now - s.lastSeen;
  if (silent >= expireMs) return 'expire';
  if (silent >= staleMs && (s.state !== 'idle' || s.subagents > 0)) {
    endTurn(s, now);
    s.subagents = 0;
    return 'changed';
  }
  return 'keep';
}
