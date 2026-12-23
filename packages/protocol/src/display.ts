import type { OfficeAction } from './actions.ts';
import { AGENT_TOOLS, CATEGORIES, MODES } from './ingest.ts';
import type { IdleScore } from './leaderboard.ts';
import { LookChoice } from './look.ts';
import type { ShownRequest } from './requests.ts';
import { Color, Nullable, type Static, Strict, Type } from './schema.ts';

export const AGENT_STATES = ['idle', 'thinking', 'working', 'blocked', 'asking', 'compacting'] as const;
export type AgentState = (typeof AGENT_STATES)[number];

const Time = Type.Integer({ minimum: 0, maximum: 1e14 });
const Count = Type.Integer({ minimum: 0, maximum: 1_000_000 });

/** Ids of pretend people (DEMO) are negative. */
export const AgentView = Type.Object(
  {
    id: Type.String({ minLength: 1, maxLength: 64 }),
    personId: Type.Integer({ minimum: -1e9, maximum: 1e12 }),
    name: Type.String({ minLength: 1, maxLength: 40 }),
    color: Color,
    look: Nullable(LookChoice),
    tool: Nullable(Type.Enum(AGENT_TOOLS)),
    state: Type.Enum(AGENT_STATES),
    activity: Nullable(Type.Enum(CATEGORIES)),
    mode: Type.Enum(MODES),
    since: Time,
    joinedAt: Time,
    turnStartedAt: Nullable(Time),
    toolCount: Count,
    failStreak: Count,
    subagents: Count,
    /** See `chooseSeat`. Missing in moments saved before the server gave out seats, and in made-up offices. */
    seat: Type.Optional(Type.Integer({ minimum: 0, maximum: 10_000 })),
  },
  Strict,
);
export type AgentView = Static<typeof AgentView>;

export const MOMENTS = ['celebrate', 'relief', 'facepalm', 'startled', 'short_circuit'] as const;
export type Moment = (typeof MOMENTS)[number];

/** The stream was closed because whoever opened it may not see the office any more. */
export const STREAM_CLOSED_TO_YOU = 4403;

/** Server to display, over the office's stream, one JSON message per frame. */
export type ServerMessage =
  | { t: 'snapshot'; now: number; agents: AgentView[] }
  | { t: 'agent'; now: number; agent: AgentView }
  | { t: 'gone'; now: number; id: string }
  | { t: 'moment'; now: number; id: string; moment: Moment }
  | { t: 'chat'; now: number; personId: number; text: string }
  /** `agentId`: which of the target's characters it happens to, the same one on every display. */
  | { t: 'act'; now: number; personId: number; targetId: number; agentId?: string; action: OfficeAction }
  /** Every request the display may show, whenever one changes; `solved` were just solved. */
  | { t: 'requests'; now: number; requests: ShownRequest[]; solved: number[] }
  /** Everybody's score, whenever a clock starts or stops: the display counts the seconds itself. */
  | { t: 'leaderboard'; now: number; people: IdleScore[] }
  | { t: 'office'; now: number }
  | { t: 'ping'; now: number };
