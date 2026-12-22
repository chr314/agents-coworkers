import { type AgentView, type Category, chooseSeat } from '@agents-coworkers/protocol';
import type { Spot } from '../room/room';
import { Breaks, SLEEP_AFTER_MS } from './breaks';
import { BODY, type Facing, type Pose } from './pose';
import type { Sim } from './sim';
import { FURIOUS_AFTER_MS } from './speech';
import type { Place } from './state';
import { MOMENT_POSE } from './systems/moments';
import { DRAG_SPEED, ESC_FALL_MS, ESC_MS } from './systems/slapstick';
import { Actor, type IconName, type System, type Tick } from './types';

const WALK_SPEED = 30;
const HURRY_SPEED = 72;
/** Waiting this long for a human makes the bubble flash; later tempers fray, then cobwebs grow. */
const IMPATIENT_AFTER_MS = 45_000;
const COBWEB_AFTER_MS = 5 * 60_000;

const ACTIVITY_POSE: Record<Category, Pose> = {
  edit: 'type',
  shell: 'type',
  web: 'type',
  other: 'type',
  read: 'read',
  search: 'search',
  subagent: 'point',
  plan: 'think',
};

const ACTIVITY_GLOW: Record<Category, number> = {
  edit: 0x2f80ed,
  shell: 0x4caf50,
  web: 0x56ccf2,
  other: 0xffffff,
  read: 0xf2c94c,
  search: 0xf2c94c,
  subagent: 0xf2994a,
  plan: 0xbb6bd9,
};

export const MAX_HELPERS = 4;

/** How hard the current turn has been, from its length and tool count alone. */
export function intensity(v: AgentView, now: number): 0 | 1 | 2 | 3 {
  if (v.turnStartedAt === null) return 0;
  const minutes = (now - v.turnStartedAt) / 60_000;
  if (minutes >= 15 || v.toolCount >= 100) return 3;
  if (minutes >= 6 || v.toolCount >= 40) return 2;
  if (minutes >= 2 || v.toolCount >= 15) return 1;
  return 0;
}

export class People implements System {
  private breaks: Breaks;

  constructor(private sim: Sim) {
    this.breaks = new Breaks(sim);
  }

  upsert(view: AgentView, walkIn: boolean): void {
    const { sim } = this;
    const now = sim.now();
    const existing = sim.actors.get(view.id);
    if (!existing) {
      const home = this.homeFor(view);
      const fresh = this.add(view, home, walkIn ? sim.room.door : home);
      if (walkIn) {
        sim.send(fresh, { kind: 'desk' });
        sim.after(700, () => sim.say(fresh, 'arrive', { chance: 0.6 }));
      }
      return;
    }

    const a = existing;
    const before = a.view;
    const place = a.place;
    const wasBusy = a.busy;
    const away = a.moving || a.dest !== a.home;
    a.view = view;
    if (view.seat !== undefined && view.seat !== before.seat) {
      this.seatAt(a, this.homeFor(view));
      if (place.kind === 'desk') sim.send(a, place);
    }
    if (place.kind === 'door') sim.send(a, { kind: 'desk' });

    sim.events.emit('statusChanged', { actor: a, before, place });
    if (view.state !== 'idle' && (place.kind === 'break' || place.kind === 'strike')) sim.send(a, { kind: 'desk' });

    if (view.subagents > before.subagents) sim.say(a, 'delegate', { chance: 0.5 });
    if (view.state !== before.state) {
      if (view.state === 'blocked') {
        a.nextAmbientAt = Math.min(a.nextAmbientAt, now + 4000 + 4000 * sim.dice('impatient', view.id)());
      }
      if (view.state === 'asking') sim.say(a, 'asking', { chance: 0.7 });
      if (view.state === 'compacting') sim.say(a, 'compact', { chance: 0.6 });
    }
    if (a.busy && !wasBusy && view.mode !== 'plan' && away) sim.events.emit('workLanded', { actor: a });
  }

  add(view: AgentView, home: Spot, start: { x: number; y: number }): Actor {
    const { sim } = this;
    const a = new Actor(view, home, start);
    a.nextAmbientAt = sim.speech.nextFor(a);
    this.seatAt(a, home);
    sim.actors.set(view.id, a);
    return a;
  }

  dismiss(a: Actor): void {
    const { sim } = this;
    if (a.leaving) return;
    sim.say(a, 'leave', { chance: 0.5 });
    a.moment = null;
    sim.send(a, { kind: 'door', spot: sim.room.door });
  }

  private remove(a: Actor): void {
    const { sim } = this;
    sim.actors.delete(a.view.id);
    for (const desk of sim.desks) if (desk.owner === a) desk.owner = null;
  }

  private homeFor(view: AgentView): Spot {
    const { room, desks, actors } = this.sim;
    const standing = room.byRole('overflow');
    let { seat } = view;
    if (seat === undefined) {
      const taken = new Set<number>();
      for (const { home } of actors.values()) {
        const desk = desks.findIndex((d) => d.spot === home);
        taken.add(desk >= 0 ? desk : desks.length + standing.indexOf(home));
      }
      seat = chooseSeat(room.def.desks, view.personId, taken);
    }
    return desks[seat]?.spot ?? standing[(seat - desks.length) % standing.length] ?? room.door;
  }

  /** The server freed the seat as soon as its last owner left, who may still be on the way to the door. */
  private seatAt(a: Actor, home: Spot): void {
    for (const desk of this.sim.desks) if (desk.owner === a) desk.owner = null;
    a.home = home;
    const desk = this.sim.deskAt(home);
    if (desk) desk.owner = a;
  }

  /** Puts somebody straight where they would be by now. */
  settle(a: Actor): void {
    const { sim } = this;
    const place = this.want(a, sim.now());
    sim.dispatch(a, { type: 'send', place, path: [] });
    const { x, y } = sim.spotOf(a, place);
    a.x = x;
    a.y = y;
  }

  frame(dt: number): void {
    for (const a of [...this.sim.actors.values()]) this.move(a, dt);
  }

  private move(a: Actor, dt: number): void {
    const { sim } = this;
    const clock = sim.mono();
    if (a.tripAt && clock >= a.tripAt) {
      a.tripAt = 0;
      if (a.motion.kind === 'walking') {
        sim.dispatch(a, { type: 'trip', until: clock + 1300 });
        sim.events.emit('tripped', { actor: a });
      }
    }
    if (a.motion.kind === 'fallen') {
      if (clock < a.motion.until) return;
      sim.dispatch(a, { type: 'getUp' });
    }
    const motion = a.motion;
    if (motion.kind === 'still') {
      if (a.leaving) this.remove(a);
      return;
    }

    const path = motion.path;
    const hurry = !a.leaving && a.busy;
    let budget = ((a.dragged ? DRAG_SPEED : hurry ? HURRY_SPEED : WALK_SPEED) * dt) / 1000;
    while (budget > 0 && path.length > 0) {
      const next = path[0]!;
      const dx = next.x - a.x;
      const dy = next.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= budget) {
        a.x = next.x;
        a.y = next.y;
        path.shift();
        budget -= dist;
      } else {
        a.x += (dx / dist) * budget;
        a.y += (dy / dist) * budget;
        a.facing = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down';
        budget = 0;
      }
    }
    if (path.length === 0) {
      const carried = a.dragged;
      sim.dispatch(a, { type: 'arrived' });
      sim.events.emit(carried ? 'dropped' : 'arrived', { actor: a });
      if (a.leaving) this.remove(a);
    }
  }

  private want(a: Actor, now: number): Place {
    const { sim } = this;
    const place = a.place;
    const desk: Place = { kind: 'desk' };
    if (place.kind === 'door') return place;
    const visit = sim.requests.visitOf(a);
    if (visit) return visit;
    const v = a.view;
    if (a.busy) {
      // Planning happens at the whiteboard, in a room that has one.
      if (v.mode === 'plan' && v.state !== 'compacting') {
        if (place.kind === 'board') return place;
        const boards = sim.room.byRole('board');
        return boards.length > 0 ? { kind: 'board', spot: this.freeSpot(boards, a) } : desk;
      }
      return desk;
    }
    if (v.state !== 'idle') return desk;
    if (now - v.since > SLEEP_AFTER_MS) return desk;
    if (place.kind === 'strike' && now < place.until) return place;

    const pause = this.breaks.at(a, now);
    if (!pause || pause.start < a.restUntil) return desk;
    if (place.kind === 'break' && place.until === pause.until) return place;
    return { kind: 'break', spot: this.breaks.spotOf(a, pause), until: pause.until };
  }

  private freeSpot(pool: readonly Spot[], self: Actor): Spot {
    const taken = new Set<Spot>();
    for (const o of this.sim.actors.values()) if (o !== self) taken.add(o.dest);
    return pool.find((s) => !taken.has(s)) ?? pool[0]!;
  }

  tick(t: Tick): void {
    const { sim } = this;
    const today = sim.date();
    const party = today.getDay() === 5 && today.getHours() >= 16;
    for (const a of sim.actors.values()) this.pose(a, t, party);
    this.furnish(t.now);
  }

  private pose(a: Actor, t: Tick, party: boolean): void {
    const { sim } = this;
    const { now, clock, live } = t;
    a.frame++;
    const v = a.view;

    if (live) {
      const want = this.want(a, now);
      if (want !== a.place && !(want.kind === 'desk' && a.place.kind === 'desk')) sim.send(a, want);
      if (a.moment && clock >= a.moment.until) a.moment = null;
    }

    // Coffee cups pile up over a long turn and are cleared by the next one.
    if (v.turnStartedAt !== a.turn) {
      if (v.turnStartedAt !== null) a.cups = 0;
      a.turn = v.turnStartedAt;
    }
    const level = a.busy || v.state === 'blocked' ? intensity(v, now) : 0;
    if (v.turnStartedAt !== null) {
      const minutes = (now - v.turnStartedAt) / 60_000;
      a.cups = Math.max(a.cups, Math.min(5, Math.floor(minutes / 3) + Math.floor(v.toolCount / 20)));
    }

    const at = a.dest.role;
    const fallen = a.fallen(clock);
    const atSpot = !a.moving;
    const seated = atSpot && (at === 'seat' || at === 'lounge');
    const idleFor = v.state === 'idle' ? now - v.since : 0;
    const asleep = seated && v.state === 'idle' && idleFor > SLEEP_AFTER_MS;
    const waitingFor = v.state === 'blocked' || v.state === 'asking' ? now - v.since : 0;

    let pose: Pose = 'stand';
    let facing: Facing = a.facing;
    if (fallen) {
      pose = 'startled';
      facing = 'down';
    } else if (!atSpot) {
      pose = 'walk';
    } else if (live && clock < a.throwUntil) {
      pose = 'point';
      facing = 'down';
    } else if (a.moment) {
      pose = MOMENT_POSE[a.moment.kind];
      facing = 'down';
    } else if (a.place.kind === 'visit') {
      // Explaining something on a colleague's screen.
      facing = a.dest.face ?? 'down';
      pose = (['point', 'stand', 'think', 'point'] as const)[(a.frame >> 5) % 4]!;
    } else {
      facing = a.dest.face ?? 'down';
      switch (at) {
        case 'seat':
        case 'overflow':
          if (v.state === 'idle') pose = asleep ? 'sleep' : seated ? 'sit' : 'stand';
          else if (v.state === 'thinking') pose = 'think';
          else if (v.state === 'working') pose = ACTIVITY_POSE[v.activity ?? 'other'];
          else if (v.state === 'blocked') {
            const phase = waitingFor > FURIOUS_AFTER_MS ? (a.frame >> 4) % 4 : 0;
            pose = phase === 3 && sim.gags.slapstick ? 'flip' : phase === 1 && sim.gags.strike ? 'picket' : 'raise';
          } else if (v.state === 'asking') pose = 'wave';
          else pose = 'squeeze';
          // Hard to type with a cat on the keyboard.
          if (pose === 'type' && sim.deskAt(a.dest)?.catOn) pose = 'sit';
          break;
        case 'board':
          pose = a.busy && v.state === 'working' ? 'draw' : 'stand';
          break;
        case 'coffee':
          pose = a.dest.pose ?? 'drink';
          break;
        case 'lounge':
          pose = a.dest.pose ?? 'sit';
          break;
        case 'play':
          pose = a.dest.pose ?? 'reach';
          break;
        case 'picket':
          pose = 'picket';
          break;
        case 'window':
        case 'door':
          break;
      }
    }
    const carried = a.dragged && a.moving;
    if (carried) {
      pose = 'startled';
      facing = 'down';
    }
    a.facing = facing;

    const px = Math.round(a.x);
    const py = Math.round(a.y);
    const tall = BODY.tall(seated);
    const escAge = a.escAt > 0 ? clock - a.escAt : -1;
    const escOn = escAge >= 0 && escAge < ESC_MS;
    const squashed = escOn && escAge >= ESC_FALL_MS && !fallen;
    const drained = v.state === 'compacting' && atSpot && !a.leaving;
    const dunce = v.failStreak >= 3 && !a.leaving;

    if (squashed && !a.escHit) {
      a.escHit = true;
      for (let i = 0; i < 8; i++) {
        sim.spawn({
          kind: 'dot',
          x: px + sim.rand(-8, 8),
          y: py - 20,
          vx: sim.rand(-40, 40),
          vy: sim.rand(-45, -10),
          gravity: 120,
          life: 500,
          color: 0xfff27a,
        });
      }
    }
    if (drained && a.frame % 2 === 0) {
      sim.spawn({
        kind: 'dot',
        x: px + sim.rand(-3, 3),
        y: py - tall + 3,
        vx: sim.rand(-2, 2),
        vy: -24,
        gravity: 0,
        life: 420,
        color: sim.pick([0x8fd8ff, 0xf2c94c, 0xbb6bd9, 0xffffff]),
      });
    }

    // Talking takes over from the status icon.
    if (live && !fallen && !a.leaving && atSpot && sim.speech.due(a, now)) {
      sim.speech.chatter(a, now, level, seated, asleep);
    }
    const talking = clock < a.sayUntil;
    let headTop = fallen ? 12 : pose === 'picket' ? (seated ? 40 : 42) : tall;
    if (carried) headTop += 24;
    else if (drained) headTop += 19;
    else if (escOn) headTop += 8;
    else if (dunce) headTop += 7;

    const sign = sim.requests.signOf(a);
    let icon: IconName | null = null;
    if (a.leaving || talking) icon = null;
    else if (a.moment?.kind === 'startled') icon = 'startled';
    else if (v.state === 'blocked') icon = 'excl';
    else if (v.state === 'asking') icon = 'question';
    else if (sign) icon = sign;
    else if (v.state === 'compacting') icon = 'compact';
    else if (v.state === 'thinking') icon = `dots${((a.frame >> 2) % 4) as 0 | 1 | 2 | 3}`;
    else if (v.state === 'working') icon = v.activity ?? 'other';

    a.draw = {
      pose: {
        pose,
        frame: a.frame,
        facing,
        seated,
        shades: v.mode === 'yolo',
        fast: level >= 2,
        flushed: level >= 3,
        party,
        dunce,
      },
      px,
      py,
      fallen,
      carried,
      squashed,
      esc: escOn ? Math.min(1, escAge / ESC_FALL_MS) : null,
      splat: live && clock < a.splatUntil && !fallen && !carried,
      drained,
      tall,
      headTop,
      labelY: (seated ? 3 : 2) + (atSpot && a.dest.lowLabel ? 8 : 0),
      helpers: a.leaving ? 0 : Math.min(v.subagents, MAX_HELPERS),
      talking,
      icon,
      urgent: waitingFor > IMPATIENT_AFTER_MS && (a.frame >> 2) % 2 === 0,
    };

    const headY = py - BODY.head(seated);
    if (level > 0 && seated && sim.random() < 0.06 * level) {
      const side = sim.random() < 0.5 ? -1 : 1;
      sim.spawn({
        kind: 'dot',
        x: px + side * 6,
        y: headY,
        vx: side * 8,
        vy: -6,
        gravity: 90,
        life: 650,
        color: 0x8fd8ff,
      });
    }
    if (level >= 3 && seated && a.frame % 3 === 0) {
      sim.spawn({
        kind: 'dot',
        x: px + sim.rand(-3, 3),
        y: headY - 5,
        vx: sim.rand(-3, 3),
        vy: -14,
        gravity: 0,
        life: 900,
        color: 0xd9d9e0,
      });
    }
    if (asleep && a.frame % 12 === 0) {
      sim.spawn({ kind: 'z', x: px + 6, y: headY - 2, vx: 4, vy: -9, gravity: 0, life: 1900, color: 0xffffff });
    }
    if (a.moment?.kind === 'short_circuit' && atSpot) {
      for (let i = 0; i < 2; i++) {
        sim.spawn({
          kind: 'dot',
          x: px + sim.rand(-6, 6),
          y: headY + sim.rand(-4, 8),
          vx: sim.rand(-40, 40),
          vy: sim.rand(-50, 10),
          gravity: 120,
          life: 350,
          color: 0xfff27a,
        });
      }
    }
    if (!atSpot && !fallen && a.busy && a.frame % 2 === 0) {
      sim.spawn({ kind: 'dot', x: px, y: py, vx: sim.rand(-6, 6), vy: -4, gravity: 0, life: 350, color: 0xc9d1dc });
    }
  }

  private furnish(now: number): void {
    for (const desk of this.sim.desks) {
      const o = desk.owner;
      const present = o !== null && !o.moving && o.dest === desk.spot;
      const v = o?.view;
      const cobweb = present && v !== undefined && v.state === 'blocked' && now - v.since > COBWEB_AFTER_MS;
      const glow =
        present && v?.state === 'working' ? ACTIVITY_GLOW[v.activity ?? 'other'] : present && o?.busy ? 0xffffff : null;
      const chained = present && o !== null && v !== undefined && o.busy && intensity(v, now) >= 2;
      desk.look = { occupied: o !== null, agent: v?.tool ?? null, cups: o?.cups ?? 0, cobweb, glow, chained };
      desk.visible = desk.permanent || o !== null;
    }
  }
}
