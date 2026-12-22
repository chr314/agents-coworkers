import { KINDS, type RequestKind, type ShownRequest } from '@agents-coworkers/protocol';
import type { Spot } from '../../room/room';
import type { Sim } from '../sim';
import type { Place } from '../state';
import type { Actor, IconName, System, Tick } from '../types';

type Visit = Extract<Place, { kind: 'visit' }>;

const SIGN: Record<RequestKind, IconName> = { help: 'hand', review: 'review', question: 'ask', poll: 'poll' };

/** Where to stand beside someone's seat, tried in order: their right, their left, behind them. */
const BESIDE = [
  [24, 0],
  [-24, 0],
  [24, -10],
  [-24, -10],
  [0, -16],
] as const;

/**
 * What people ask each other for, as far as the display may know: who asks, for what kind of
 * thing, and who helps. Never what about. An open request is a sign over the asker; a colleague
 * who takes a help request walks over to the asker's desk and stays until it is done.
 */
export class Requests implements System {
  private shown: ShownRequest[] = [];
  /** By the helper's character id. Kept between ticks: a character is sent on only when it changes. */
  private visits = new Map<string, Visit>();
  private started = new Set<number>();

  constructor(private sim: Sim) {}

  update(list: ShownRequest[], solved: number[]): void {
    const { sim } = this;
    const before = new Map(this.shown.map((r) => [r.id, r]));
    this.shown = list;
    for (const id of solved) {
      const r = before.get(id);
      const asker = r ? sim.actorOf(r.personId) : null;
      if (!r || !asker) continue;
      const helper = r.takenBy === null ? null : sim.actorOf(r.takenBy);
      asker.moment = { kind: 'relief', until: sim.mono() + 1500 };
      // Thanks by name only: with nobody named, a line would pick any colleague in the room.
      if (helper) sim.say(asker, 'helped', { other: helper });
    }
    const ids = new Set(list.map((r) => r.id));
    for (const id of this.started) if (!ids.has(id)) this.started.delete(id);
  }

  /** The sign over this character, when it is the one standing for someone who is asking. */
  signOf(a: Actor): IconName | null {
    const r = this.shown.find((x) => x.personId === a.view.personId && x.takenBy === null);
    return r && this.sim.actorOf(r.personId) === a ? SIGN[r.kind] : null;
  }

  visitOf(a: Actor): Visit | null {
    return this.visits.get(a.view.id) ?? null;
  }

  tick(t: Tick): void {
    if (!t.live) return;
    const { sim } = this;
    const next = new Map<string, Visit>();
    for (const r of this.shown) {
      if (!KINDS[r.kind].visit || r.takenBy === null || (r.startsAt ?? 0) > t.now) continue;
      const asker = sim.actorOf(r.personId);
      const helper = sim.actorOf(r.takenBy);
      if (!this.started.has(r.id)) {
        this.started.add(r.id);
        if (helper && asker) sim.say(helper, 'helpOnWay', { other: asker });
        // The helper is not in the room: whatever they are, they are not a character here.
        else if (asker) sim.say(asker, 'helpComing');
      }
      if (!helper || !asker || helper.view.personId === asker.view.personId) continue;
      const kept = this.visits.get(helper.view.id);
      const near = kept?.requestId === r.id && kept.near === asker.home ? kept : this.besideOf(r.id, asker, helper);
      if (near) next.set(helper.view.id, near);
    }
    this.visits = next;
  }

  private besideOf(requestId: number, asker: Actor, helper: Actor): Visit | null {
    const { sim } = this;
    const seat = asker.home;
    const taken = new Set([...sim.actors.values()].filter((o) => o !== helper).map((o) => `${o.dest.x},${o.dest.y}`));
    for (const [dx, dy] of BESIDE) {
      const p = { x: seat.x + dx, y: seat.y + dy };
      if (!sim.room.walkable(p) || taken.has(`${p.x},${p.y}`)) continue;
      const spot: Spot = {
        role: 'overflow',
        x: p.x,
        y: p.y,
        face: dx > 0 ? 'left' : dx < 0 ? 'right' : 'down',
        lowLabel: true,
      };
      return { kind: 'visit', spot, requestId, near: seat };
    }
    return null;
  }
}
