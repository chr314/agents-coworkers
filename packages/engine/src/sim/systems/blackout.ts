import type { Point } from '../../room/room';
import { BODY } from '../pose';
import type { SharedTimer } from '../shared';
import type { Sim } from '../sim';
import type { System, Tick } from '../types';

const BLACKOUT_MS = 5500;

export class Blackout implements System {
  dark = false;
  eyes: Point[] = [];
  until = 0;
  private timer: SharedTimer | null;

  constructor(private sim: Sim) {
    this.timer = sim.gags.blackout ? sim.timer('blackout', 16 * 60_000) : null;
  }

  start(): void {
    const { sim } = this;
    const clock = sim.mono();
    this.until = clock + BLACKOUT_MS;
    // The first few to find their voice.
    const quiet = sim.present();
    for (let i = 0; i < 3; i++) {
      const a = sim.choose(quiet, (o) => o.view.id, 'blackout');
      if (!a) break;
      quiet.splice(quiet.indexOf(a), 1);
      sim.after(500 + i * 900, () => sim.say(a, 'blackout'));
    }
  }

  tick({ now, clock, live }: Tick): void {
    const { sim } = this;
    const due = live ? (this.timer?.due(now) ?? null) : null;
    if (due !== null && sim.actors.size > 0) sim.during(due, () => this.start());
    const left = this.until - clock;
    if (left <= 0) {
      this.dark = false;
      return;
    }
    // The lights stutter on the way out and on the way back.
    const flicker = left > BLACKOUT_MS - 450 || left < 450;
    this.dark = !flicker || sim.frame % 2 === 0;
    this.eyes = [];
    for (const a of sim.actors.values()) {
      if (a.facing === 'up' || a.fallen(clock)) continue;
      // Everybody blinks.
      if (a.frame % 37 === 0) continue;
      const seated = !a.moving && (a.dest.role === 'seat' || a.dest.role === 'lounge');
      this.eyes.push({ x: Math.round(a.x), y: Math.round(a.y) - BODY.eyes(seated) });
    }
  }
}
