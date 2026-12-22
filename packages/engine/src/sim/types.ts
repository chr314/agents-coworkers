import type { AgentTool, AgentView, Category, Moment } from '@agents-coworkers/protocol';
import type { Point, Spot } from '../room/room';
import type { Facing, PoseState } from './pose';
import { type ActorState, type Motion, type Place, pathOf } from './state';
import { hashString } from './util';

// The state of the office as plain data. Nothing in sim/ draws or touches the browser: the
// renderer reads these, and the tests read them directly.

export type FlybyKind = 'plane' | 'ufo' | 'pig';

export type IconName =
  | Category
  | 'excl'
  | 'question'
  | 'startled'
  | 'compact'
  | 'dots0'
  | 'dots1'
  | 'dots2'
  | 'dots3'
  /** A colleague's request, by kind. */
  | 'hand'
  | 'review'
  | 'ask'
  | 'poll';

export interface Particle {
  kind: 'dot' | 'z';
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  life: number;
  color: number;
}

export interface DeskState {
  occupied: boolean;
  /** Whose logo is on the laptop. */
  agent: AgentTool | null;
  cups: number;
  cobweb: boolean;
  /** The colour the logo is lit in; null while nothing is going on. */
  glow: number | null;
  chained: boolean;
}

export interface Desk {
  spot: Spot;
  /** Front-row desks are always there; the rest appear only while someone needs them. */
  permanent: boolean;
  owner: Actor | null;
  visible: boolean;
  look: DeskState;
  catOn: boolean;
}

export interface Cat {
  x: number;
  y: number;
  path: Point[];
  phase: 'in' | 'sit' | 'out';
  desk: Desk;
  until: number;
  color: number;
  frame: number;
  dir: 1 | -1;
}

export interface Thrown {
  kind: 'tomato' | 'paper' | 'coffee';
  fromX: number;
  fromY: number;
  to: Actor;
  /** Whom the reply is about; null when the thrower has nobody in the room. */
  by: Actor | null;
  start: number;
  ms: number;
  x: number;
  y: number;
  step: number;
}

export interface ActorDraw {
  pose: PoseState;
  /** Feet, in whole pixels. */
  px: number;
  py: number;
  fallen: boolean;
  carried: boolean;
  squashed: boolean;
  /** How far the Esc key has dropped, 0 to 1, or null when there is none. */
  esc: number | null;
  splat: boolean;
  /** Compaction: the hose is on their head. */
  drained: boolean;
  /** Height of the body, which the things above are hung from. */
  tall: number;
  /** How far above the feet bubbles and balloons start. */
  headTop: number;
  /** The name is shown this far below the feet. */
  labelY: number;
  helpers: number;
  talking: boolean;
  icon: IconName | null;
  urgent: boolean;
}

const IDLE_DRAW: ActorDraw = {
  pose: {
    pose: 'stand',
    frame: 0,
    facing: 'down',
    seated: false,
    shades: false,
    fast: false,
    flushed: false,
    party: false,
    dunce: false,
  },
  px: 0,
  py: 0,
  fallen: false,
  carried: false,
  squashed: false,
  esc: null,
  splat: false,
  drained: false,
  tall: 25,
  headTop: 25,
  labelY: 2,
  helpers: 0,
  talking: false,
  icon: null,
  urgent: false,
};

/** Where it is going and how only change through `transition`. */
export class Actor {
  x: number;
  y: number;
  state: ActorState = { place: { kind: 'desk' }, motion: { kind: 'still' } };
  facing: Facing = 'down';
  moment: { kind: Moment; until: number } | null = null;
  /** Takes no break that starts before this, server time. */
  restUntil = 0;
  cups = 0;
  turn: number | null = null;
  frame: number;

  /** When it next says something of its own accord, server time. */
  nextAmbientAt = 0;

  // Timers on the local clock for things that overlap whatever the character is doing.
  sayUntil = 0;
  sayText = '';
  sayLift = 0;
  /** The office's own line on show, before names are filled in; null for what a person typed in the chat. */
  sayLine: { line: string; other: number | null } | null = null;
  tripAt = 0;
  escAt = 0;
  escHit = false;
  throwUntil = 0;
  splatUntil = 0;

  draw: ActorDraw = { ...IDLE_DRAW, pose: { ...IDLE_DRAW.pose } };

  constructor(
    public view: AgentView,
    public home: Spot,
    start: Point,
  ) {
    this.x = start.x;
    this.y = start.y;
    this.frame = hashString(view.id) % 64;
  }

  get place(): Place {
    return this.state.place;
  }

  get motion(): Motion {
    return this.state.motion;
  }

  get dest(): Spot {
    const place = this.state.place;
    return place.kind === 'desk' ? this.home : place.spot;
  }

  get path(): readonly Point[] {
    return pathOf(this.state.motion);
  }

  get moving(): boolean {
    return this.path.length > 0;
  }

  get leaving(): boolean {
    return this.state.place.kind === 'door';
  }

  get striking(): boolean {
    return this.state.place.kind === 'strike';
  }

  get dragged(): boolean {
    return this.state.motion.kind === 'carried';
  }

  fallen(clock: number): boolean {
    const m = this.state.motion;
    return m.kind === 'fallen' && clock < m.until;
  }

  get busy(): boolean {
    const s = this.view.state;
    return s === 'thinking' || s === 'working' || s === 'compacting';
  }
}

/** Swapped for fakes in tests. */
export interface Clock {
  /** Wall time, ms since the epoch. */
  now(): number;
  /** A steady clock for timers, ms. */
  mono(): number;
}

export interface Tick {
  /** Server time. */
  now: number;
  /** The timer clock; it stands still in a saved scene. */
  clock: number;
  /** False in a saved scene: nobody goes anywhere, but they keep fidgeting. */
  live: boolean;
}

export interface System {
  /** Every animation frame, in a live office. */
  frame?(dtMs: number): void;
  tick?(t: Tick): void;
}
