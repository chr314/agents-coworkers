import type { Rect } from '../../room/props';
import type { SharedTimer } from '../shared';
import type { Sim } from '../sim';
import type { FlybyKind, System, Tick } from '../types';

const FLYBY_SPEED = 20;

/** Needs a window. */
export class Flybys implements System {
  current: { kind: FlybyKind; x: number; seen: boolean } | null = null;
  readonly panes: Rect[];
  readonly y: number;
  private from: number;
  private to: number;
  private timer: SharedTimer | null;

  constructor(private sim: Sim) {
    this.panes = sim.room.propsOf('window').map(({ x, y, w, h }) => ({ x, y, w, h }));
    const lefts = this.panes.map((p) => p.x);
    this.from = Math.min(...lefts) - 32;
    this.to = Math.max(...this.panes.map((p) => p.x + p.w)) + 20;
    this.y = Math.min(...this.panes.map((p) => p.y)) + 6;
    this.timer = sim.gags.flyby && this.panes.length > 0 ? sim.timer('flyby', 4 * 60_000) : null;
  }

  start(): void {
    if (this.current || this.panes.length === 0) return;
    const { sim } = this;
    const hour = sim.date().getHours();
    const night = hour < 6 || hour >= 21;
    const kind: FlybyKind = night ? 'ufo' : sim.dice('flyby')() < 0.2 ? 'pig' : 'plane';
    this.current = { kind, x: this.from, seen: false };
  }

  restore(kind: FlybyKind, x: number): void {
    this.current = { kind, x, seen: true };
  }

  frame(dt: number): void {
    if (this.current) this.current.x += (FLYBY_SPEED * dt) / 1000;
  }

  tick({ now, live }: Tick): void {
    if (!live) return;
    const { sim } = this;
    const due = this.timer?.due(now) ?? null;
    if (due !== null) sim.during(due, () => this.start());
    const f = this.current;
    if (!f) return;
    if (!f.seen && f.x > this.from + 60 && f.kind !== 'plane') {
      f.seen = true;
      const watchers = sim.present().filter((a) => !a.moving);
      const gazing = watchers.filter((a) => a.dest.role === 'window');
      const witness = sim.choose(gazing.length > 0 ? gazing : watchers, (a) => a.view.id, 'witness');
      if (witness) sim.say(witness, 'flyby');
    }
    if (f.x > this.to) this.current = null;
  }
}
