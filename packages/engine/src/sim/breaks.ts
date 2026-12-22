import type { Spot, SpotRole } from '../room/room';
import type { Sim } from './sim';
import type { Actor } from './types';

export const SLEEP_AFTER_MS = 8 * 60_000;

/** Where an idle character may wander off to, and how likely each is when the room has them all. */
const PLACES: readonly (readonly [SpotRole, number])[] = [
  ['coffee', 0.3],
  ['play', 0.25],
  ['lounge', 0.2],
  ['window', 0.15],
  ['board', 0.1],
];

export interface Break {
  /** Server time. */
  start: number;
  until: number;
  role: SpotRole;
  /** Settled when somebody first asks. */
  spot: Spot | null;
}

/**
 * Every break of an idle spell is known from the moment it begins: it follows from the session
 * and when it went idle, so a display opened in the middle of one shows it too.
 */
export class Breaks {
  private plans = new WeakMap<Actor, { since: number; breaks: Break[] }>();

  constructor(private sim: Sim) {}

  /** The break this character is on now, by the plan. */
  at(a: Actor, now: number): Break | null {
    return this.planOf(a).find((b) => b.start <= now && now < b.until) ?? null;
  }

  spotOf(a: Actor, b: Break): Spot {
    if (b.spot) return b.spot;
    const { sim } = this;
    const taken = new Set<Spot>();
    for (const o of sim.present()) {
      if (o === a) continue;
      if (o.place.kind === 'board') taken.add(o.dest);
      // Whoever set off first has the first pick, whenever this display got to hear of it.
      for (const other of this.planOf(o)) {
        const first = other.start < b.start || (other.start === b.start && o.view.id < a.view.id);
        if (first && other.role === b.role && other.until > b.start) taken.add(this.spotOf(o, other));
      }
    }
    const pool = sim.room.byRole(b.role);
    const any = Math.floor(sim.roll('spot', a.view.id, b.start)() * pool.length);
    b.spot = pool.find((s) => !taken.has(s)) ?? pool[any]!;
    return b.spot;
  }

  private planOf(a: Actor): Break[] {
    const { id, state, since } = a.view;
    if (state !== 'idle') return [];
    let plan = this.plans.get(a);
    if (plan?.since !== since) this.plans.set(a, (plan = { since, breaks: this.plan(id, since) }));
    return plan.breaks;
  }

  private plan(id: string, since: number): Break[] {
    const { sim } = this;
    const have = PLACES.filter(([role]) => sim.room.byRole(role).length > 0);
    if (have.length === 0) return [];
    const total = have.reduce((sum, [, weight]) => sum + weight, 0);
    const random = sim.roll('breaks', id, since);
    const between = (min: number, max: number) => Math.round(min + random() * (max - min));
    const breaks: Break[] = [];
    let start = since + between(8000, 25_000);
    while (start < since + SLEEP_AFTER_MS) {
      const until = start + between(18_000, 36_000);
      let left = random() * total;
      const [role] = have.find(([, weight]) => (left -= weight) < 0) ?? have.at(-1)!;
      breaks.push({ start, until, role, spot: null });
      start = until + between(30_000, 80_000);
    }
    return breaks;
  }
}
