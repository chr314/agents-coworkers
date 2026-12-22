import type { Sim } from '../sim';
import type { Actor } from '../types';

export const DRAG_SPEED = 130;
export const ESC_FALL_MS = 220;
export const ESC_MS = 1800;

/** All of it is off with the `slapstick` gag. */
export class Slapstick {
  constructor(private sim: Sim) {
    sim.events.on('workLanded', ({ actor }) => this.runBack(actor));
    sim.events.on('tripped', ({ actor }) => {
      sim.say(actor, 'trip');
      this.dust(actor, -22, -6, 500);
    });
    sim.events.on('dropped', ({ actor }) => this.dust(actor, -16, -4, 450));
    sim.events.on('moment', ({ actor, kind }) => {
      if (kind === 'startled') this.dropEsc(actor);
    });
    sim.events.on('fart', ({ actor }) => this.fart(actor));
  }

  private get on(): boolean {
    return this.sim.gags.slapstick;
  }

  private runBack(a: Actor): void {
    const { sim } = this;
    const random = sim.dice('runBack', a.view.id);
    if (this.on && random() < 0.35) {
      this.drag(a);
      return;
    }
    sim.say(a, 'runBack', { chance: 0.6 });
    if (this.on && random() < 0.3) a.tripAt = sim.mono() + 500 + 1000 * random();
  }

  drag(a: Actor): void {
    a.tripAt = 0;
    this.sim.dispatch(a, { type: 'carry', to: { x: a.home.x, y: a.home.y } });
    this.sim.say(a, 'dragged', { chance: 0.85 });
  }

  private dust(a: Actor, minVy: number, maxVy: number, life: number): void {
    const { sim } = this;
    for (let i = 0; i < 6; i++) {
      sim.spawn({
        kind: 'dot',
        x: a.x + sim.rand(-6, 6),
        y: a.y,
        vx: sim.rand(-18, 18),
        vy: sim.rand(minVy, maxVy),
        gravity: 60,
        life,
        color: 0xc9d1dc,
      });
    }
  }

  private dropEsc(a: Actor): void {
    if (!this.on) return;
    a.escAt = this.sim.mono();
    a.escHit = false;
  }

  private fart(a: Actor): void {
    const { sim } = this;
    for (let i = 0; i < 10; i++) {
      sim.spawn({
        kind: 'dot',
        x: a.x + sim.rand(-7, 7),
        y: a.y - sim.rand(2, 8),
        vx: sim.rand(-9, 9),
        vy: sim.rand(-12, -3),
        gravity: 0,
        life: sim.rand(900, 1700),
        color: i % 2 === 0 ? 0xa7c957 : 0x6a994e,
      });
    }
    sim.say(a, 'fart');
    let nearest: Actor | null = null;
    for (const o of sim.actors.values()) {
      if (o === a || o.moving || o.leaving) continue;
      const d = Math.hypot(o.x - a.x, o.y - a.y);
      if (d < 90 && (!nearest || d < Math.hypot(nearest.x - a.x, nearest.y - a.y))) nearest = o;
    }
    const victim = nearest;
    if (victim) sim.after(1400, () => sim.say(victim, 'fartNeighbour', { other: a }));
  }
}
