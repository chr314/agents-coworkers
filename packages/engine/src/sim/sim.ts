import type { Gag, ServerMessage } from '@agents-coworkers/protocol';
import type { LineBook, Trigger } from '../lines/lines';
import type { Room, Spot } from '../room/room';
import { Emitter, type SimEvents } from './events';
import { People } from './people';
import { type Roll, rollFor, SharedTimer } from './shared';
import { Speech } from './speech';
import { type ActorEvent, type Place, transition } from './state';
import { Blackout } from './systems/blackout';
import { CatVisits } from './systems/cat';
import { Flybys } from './systems/flyby';
import { Moments } from './systems/moments';
import { Requests } from './systems/requests';
import { Slapstick } from './systems/slapstick';
import { Strikes } from './systems/strike';
import { Throws } from './systems/throws';
import type { Actor, Clock, Desk, Particle, System, Tick } from './types';

/** Poses and particles step at this rate, for a chunky retro feel. */
export const TICK_MS = 110;

export const realClock: Clock = {
  now: () => Date.now(),
  mono: () => performance.now(),
};

export interface SimOptions {
  room: Room;
  /** How a saved scene names the room: "default/office", or "@<id>" for an office's own. */
  roomRef?: string;
  lines: LineBook;
  gags: Record<Gag, boolean>;
  /** How often unscheduled things happen: 1 is normal. */
  pace: number;
  clock?: Clock;
  random?: () => number;
  /** The office's id: displays given the same one roll the same dice. Left out, this one is on its own. */
  seed?: string;
}

export type DebugEvent =
  'cat' | 'blackout' | 'flyby' | 'fart' | 'roast' | 'trip' | 'strike' | 'esc' | 'drag' | 'tomato' | 'paper' | 'coffee';

/**
 * The office, simulated: it takes the server's messages and the passing of time, and keeps the
 * state the renderer draws. The core keeps time, shared state, the characters' voice and the event
 * bus; everything that happens is a system of its own that hears about the others only through
 * `events`, so each running joke can be switched off without the rest noticing.
 */
export class Sim {
  readonly room: Room;
  readonly roomRef: string;
  readonly events = new Emitter<SimEvents>();
  readonly lines: LineBook;
  readonly gags: Record<Gag, boolean>;
  readonly pace: number;

  readonly actors = new Map<string, Actor>();
  readonly desks: Desk[];
  particles: Particle[] = [];
  frame = 0;
  online = false;
  everConnected = false;

  readonly people: People;
  readonly speech: Speech;
  readonly moments: Moments;
  readonly slapstick: Slapstick;
  readonly throws: Throws;
  readonly requests: Requests;
  readonly cat: CatVisits;
  readonly flyby: Flybys;
  readonly blackout: Blackout;
  readonly strike: Strikes;
  /** Run in this order, every frame and every tick. */
  private systems: System[];

  private timeSource: Clock;
  private rng: () => number;
  private clockOffset = 0;
  private acc = 0;
  private later: { at: number; run: () => void }[] = [];
  /** Server time of what is being acted on: a message, or a timer that came due. */
  private cause: number | null = null;

  /** Dice that fall the same on every display of this office. */
  readonly roll: Roll;

  /** Set when this is a saved scene being shown again: time stands still. */
  private frozenAt: number | null = null;
  private frozenNow = 0;
  private frozenWall = 0;

  constructor(opts: SimOptions) {
    this.room = opts.room;
    this.roomRef = opts.roomRef ?? `default/${opts.room.id}`;
    this.lines = opts.lines;
    this.gags = opts.gags;
    this.pace = opts.pace > 0 ? opts.pace : 1;
    this.timeSource = opts.clock ?? realClock;
    this.rng = opts.random ?? Math.random;
    this.roll = rollFor(opts.seed ?? String(this.rng()));
    this.desks = this.room.desks.map((d) => ({
      spot: d.spot,
      permanent: d.permanent,
      owner: null,
      visible: d.permanent,
      look: { occupied: false, agent: null, cups: 0, cobweb: false, glow: null, chained: false },
      catOn: false,
    }));

    this.speech = new Speech(this);
    this.people = new People(this);
    this.moments = new Moments(this);
    this.slapstick = new Slapstick(this);
    this.throws = new Throws(this);
    this.requests = new Requests(this);
    this.cat = new CatVisits(this);
    this.flyby = new Flybys(this);
    this.blackout = new Blackout(this);
    this.strike = new Strikes(this);
    this.systems = [this.requests, this.people, this.cat, this.flyby, this.blackout, this.strike];
  }

  get live(): boolean {
    return this.frozenAt === null;
  }

  /** Server time. */
  now(): number {
    return this.frozenAt !== null ? this.frozenNow : this.timeSource.now() + this.clockOffset;
  }

  /** The local clock that timers run on. It stops in a saved scene. */
  clock(): number {
    return this.frozenAt ?? this.timeSource.mono();
  }

  /** The timer clock itself, which never stops. */
  mono(): number {
    return this.timeSource.mono();
  }

  date(): Date {
    return new Date(this.frozenAt !== null ? this.frozenWall : this.timeSource.now());
  }

  freeze(now: number, wall: number): void {
    this.frozenAt = this.timeSource.mono();
    this.frozenNow = now;
    this.frozenWall = wall;
  }

  after(ms: number, run: () => void): void {
    const { cause } = this;
    this.later.push({ at: this.mono() + ms, run: () => this.during(cause, run) });
  }

  /** Runs what a message or a timer sets off. What it rolls depends on `at`, not on this display. */
  during(at: number | null, run: () => void): void {
    const before = this.cause;
    this.cause = at;
    try {
      run();
    } finally {
      this.cause = before;
    }
  }

  /** The shared dice for what is going on now. With no message or timer behind it, to the nearest few seconds. */
  dice(...key: (string | number)[]): () => number {
    return this.roll(this.cause ?? `~${Math.floor(this.now() / 10_000)}`, ...key);
  }

  /** One of these; a display that has one more or less than another still mostly picks the same. */
  choose<T>(items: readonly T[], idOf: (item: T) => string | number, ...key: (string | number)[]): T | null {
    let best: T | null = null;
    let high = -1;
    for (const item of items) {
      const score = this.dice(...key, idOf(item))();
      if (score > high) {
        high = score;
        best = item;
      }
    }
    return best;
  }

  /** Comes round on every display at once. `every` is on average, at the office's normal pace. */
  timer(key: string, every: number): SharedTimer {
    return new SharedTimer(this.roll, key, every / this.pace);
  }

  /** For what nobody would compare between displays, such as sparks. */
  random(): number {
    return this.rng();
  }

  rand(min: number, max: number): number {
    return min + this.rng() * (max - min);
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.rng() * items.length)]!;
  }

  spawn(p: Particle): void {
    if (this.particles.length < 400) this.particles.push(p);
  }

  /** Everyone who is not on their way out. */
  present(): Actor[] {
    return [...this.actors.values()].filter((a) => !a.leaving);
  }

  /** The character that stands for a person: their longest-running session in the room. */
  actorOf(personId: number): Actor | null {
    const theirs = this.present().filter((a) => a.view.personId === personId);
    return theirs.sort((x, y) => x.view.joinedAt - y.view.joinedAt)[0] ?? null;
  }

  someoneElse(a: Actor): Actor | null {
    const others = this.present().filter((o) => o.view.personId !== a.view.personId);
    return this.choose(others, (o) => o.view.id, 'other', a.view.id);
  }

  say(a: Actor, trigger: Trigger, opts: { chance?: number; other?: Actor } = {}): boolean {
    return this.speech.say(a, trigger, opts);
  }

  dispatch(a: Actor, event: ActorEvent): void {
    a.state = transition(a.state, event);
  }

  spotOf(a: Actor, place: Place): Spot {
    return place.kind === 'desk' ? a.home : place.spot;
  }

  /** Sends a character somewhere: walking the room's paths, or straight there when carried. */
  send(a: Actor, place: Place): void {
    const to = this.spotOf(a, place);
    const path = a.dragged ? [{ x: to.x, y: to.y }] : this.room.route(a, to);
    this.dispatch(a, { type: 'send', place, path });
  }

  deskAt(spot: Spot): Desk | undefined {
    return this.desks.find((d) => d.spot === spot);
  }

  setOnline(online: boolean): void {
    this.online = online;
    if (online) this.everConnected = true;
  }

  apply(msg: ServerMessage): void {
    if (!this.live) return;
    this.clockOffset = msg.now - this.timeSource.now();
    this.during(msg.now, () => this.hear(msg));
  }

  private hear(msg: ServerMessage): void {
    switch (msg.t) {
      case 'snapshot': {
        const seen = new Set(msg.agents.map((a) => a.id));
        for (const a of this.actors.values()) if (!seen.has(a.view.id)) this.people.dismiss(a);
        // Whoever is already there when the display connects is simply where they would be by now.
        const fresh = msg.agents.filter((view) => !this.actors.has(view.id));
        for (const view of msg.agents) this.people.upsert(view, false);
        for (const { id } of fresh) this.people.settle(this.actors.get(id)!);
        break;
      }
      case 'agent':
        this.people.upsert(msg.agent, true);
        break;
      case 'gone': {
        const a = this.actors.get(msg.id);
        if (a) this.people.dismiss(a);
        break;
      }
      case 'moment':
        this.moments.play(msg.id, msg.moment);
        break;
      case 'chat':
        this.speech.sayChat(msg.personId, msg.text);
        break;
      case 'act':
        this.throws.act(msg.personId, msg.targetId, msg.action, msg.agentId);
        break;
      case 'requests':
        this.requests.update(msg.requests, msg.solved);
        break;
      case 'leaderboard':
      case 'office':
      case 'ping':
        break;
    }
  }

  /** Returns how many ticks that came to. */
  update(dtMs: number): number {
    const dt = Math.min(dtMs, 250);
    if (this.live) for (const s of this.systems) s.frame?.(dt);

    let ticks = 0;
    this.acc += dt;
    while (this.acc >= TICK_MS) {
      this.acc -= TICK_MS;
      this.tick();
      ticks++;
    }
    this.stepParticles(dt);
    this.throws.frame();
    return ticks;
  }

  /** Public so a saved scene can be posed once. */
  tick(): void {
    const t: Tick = { now: this.now(), clock: this.clock(), live: this.live };
    this.frame++;

    const due = t.live ? this.later.filter((l) => t.clock >= l.at) : [];
    if (due.length > 0) {
      this.later = this.later.filter((l) => t.clock < l.at);
      for (const l of due) l.run();
    }
    for (const s of this.systems) s.tick?.(t);
  }

  private stepParticles(dt: number): void {
    const s = dt / 1000;
    this.particles = this.particles.filter((p) => (p.life -= dt) > 0);
    for (const p of this.particles) {
      p.vy += p.gravity * s;
      p.x += p.vx * s;
      p.y += p.vy * s;
    }
  }

  /** Triggers an office event now, for trying things out from the browser console. */
  debug(event: DebugEvent): void {
    const anyone = this.present();
    if (event === 'cat') this.cat.visit();
    if (event === 'blackout') this.blackout.start();
    if (event === 'flyby') this.flyby.start();
    if (event === 'strike') this.strike.call();
    if (event === 'fart' && anyone.length > 0) this.events.emit('fart', { actor: this.pick(anyone) });
    if (event === 'roast') this.speech.everyoneSpeaksNow();
    if (event === 'trip') for (const a of anyone) if (a.moving) a.tripAt = this.mono();
    if (event === 'esc') for (const a of anyone) this.moments.play(a.view.id, 'startled');
    if (event === 'tomato' || event === 'paper' || event === 'coffee') {
      const from = anyone.length > 0 ? this.pick(anyone) : null;
      const to = from ? this.someoneElse(from) : null;
      if (from && to) this.throws.act(from.view.personId, to.view.personId, event);
    }
    if (event === 'drag') {
      for (const a of anyone) {
        if (a.dest === a.home && !a.moving) continue;
        a.restUntil = this.now() + 60_000;
        this.slapstick.drag(a);
      }
    }
  }
}
