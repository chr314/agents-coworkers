import type { Point } from '../../room/room';
import type { SharedTimer } from '../shared';
import type { Sim } from '../sim';
import type { Actor, Cat, Desk, System, Tick } from '../types';

const CAT_SPEED = 40;
export const CAT_COLORS = [0xf2994a, 0x2b2b33, 0xb5b5c0, 0xfdfdf5];

export class CatVisits implements System {
  cat: Cat | null = null;
  private timer: SharedTimer | null;
  /** How long this one will sit. */
  private stay = 0;

  constructor(private sim: Sim) {
    this.timer = sim.gags.cat ? sim.timer('cat', 6 * 60_000) : null;
    sim.events.on('catCalled', ({ to }) => this.send(to));
  }

  private beside(desk: Desk): Point {
    return { x: desk.spot.x + 14, y: desk.spot.y - 14 };
  }

  private enter(desk: Desk): void {
    const { sim } = this;
    const door = sim.room.door;
    const random = sim.dice('cat');
    this.stay = 9000 + 7000 * random();
    this.cat = {
      x: door.x,
      y: door.y,
      path: sim.room.route(door, this.beside(desk)),
      phase: 'in',
      desk,
      until: 0,
      color: CAT_COLORS[Math.floor(random() * CAT_COLORS.length)]!,
      frame: 0,
      dir: 1,
    };
  }

  visit(): void {
    if (this.cat) return;
    const { sim } = this;
    const occupied = sim.desks.filter((d) => d.owner && !d.owner.moving && d.owner.dest === d.spot);
    const pool = occupied.length > 0 ? occupied : sim.desks.filter((d) => d.permanent);
    const desk = sim.choose(pool, (d) => sim.desks.indexOf(d), 'cat');
    if (desk) this.enter(desk);
  }

  /** If the cat is already in the room it changes its mind. */
  private send(target: Actor): void {
    const { sim } = this;
    const desk = sim.desks.find((d) => d.owner === target);
    if (!desk) return;
    const cat = this.cat;
    if (!cat) {
      this.enter(desk);
      return;
    }
    if (cat.phase === 'sit') {
      if (cat.desk === desk) return;
      cat.desk.catOn = false;
      Object.assign(cat, this.beside(cat.desk));
    }
    cat.desk = desk;
    cat.phase = 'in';
    cat.path = sim.room.route(cat, this.beside(desk));
  }

  restore(cat: Cat): void {
    this.cat = cat;
    cat.desk.catOn = cat.phase === 'sit';
  }

  frame(dt: number): void {
    const cat = this.cat;
    if (!cat || cat.phase === 'sit') return;
    let budget = (CAT_SPEED * dt) / 1000;
    while (budget > 0 && cat.path.length > 0) {
      const next = cat.path[0]!;
      const dx = next.x - cat.x;
      const dy = next.y - cat.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= budget) {
        cat.x = next.x;
        cat.y = next.y;
        cat.path.shift();
        budget -= dist;
      } else {
        cat.x += (dx / dist) * budget;
        cat.y += (dy / dist) * budget;
        if (Math.abs(dx) > 0.01) cat.dir = dx < 0 ? -1 : 1;
        budget = 0;
      }
    }
  }

  tick({ now, clock, live }: Tick): void {
    const { sim } = this;
    const cat = this.cat;
    if (!live) {
      if (cat) cat.frame++;
      return;
    }
    const due = this.timer?.due(now) ?? null;
    if (due !== null) sim.during(due, () => this.visit());
    if (!cat) return;

    cat.frame++;
    if (cat.phase === 'in' && cat.path.length === 0) {
      cat.phase = 'sit';
      cat.x = cat.desk.spot.x + 1;
      cat.y = cat.desk.spot.y - 4;
      cat.dir = -1;
      cat.until = clock + this.stay;
      cat.desk.catOn = true;
      const owner = cat.desk.owner;
      if (owner) sim.after(600, () => sim.say(owner, 'cat'));
    } else if (cat.phase === 'sit' && clock >= cat.until) {
      cat.phase = 'out';
      cat.desk.catOn = false;
      Object.assign(cat, this.beside(cat.desk));
      cat.path = sim.room.route(cat, sim.room.door);
    } else if (cat.phase === 'out' && cat.path.length === 0) {
      this.cat = null;
    }
  }
}
