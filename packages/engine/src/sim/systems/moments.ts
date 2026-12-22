import type { Moment } from '@agents-coworkers/protocol';
import type { Trigger } from '../../lines/lines';
import type { Pose } from '../pose';
import type { Sim } from '../sim';

const MOMENT_MS: Record<Moment, number> = {
  celebrate: 3200,
  relief: 1800,
  facepalm: 3000,
  startled: 1300,
  short_circuit: 2200,
};

export const MOMENT_POSE: Record<Moment, Pose> = {
  celebrate: 'cheer',
  relief: 'cheer',
  facepalm: 'facepalm',
  startled: 'startled',
  short_circuit: 'zap',
};

const MOMENT_LINE: Record<Moment, Trigger> = {
  celebrate: 'celebrate',
  relief: 'relief',
  facepalm: 'facepalm',
  startled: 'startled',
  short_circuit: 'zap',
};

export class Moments {
  constructor(private sim: Sim) {}

  play(id: string, kind: Moment): void {
    const { sim } = this;
    const a = sim.actors.get(id);
    if (!a || a.leaving) return;
    a.moment = { kind, until: sim.mono() + MOMENT_MS[kind] };
    sim.events.emit('moment', { actor: a, kind });
    sim.say(a, MOMENT_LINE[kind], { chance: 0.85 });
    const hx = a.x;
    const hy = a.y - 20;
    if (kind === 'celebrate') {
      const colors = [0xe5383b, 0xf2c94c, 0x4caf50, 0x2f80ed, 0xbb6bd9, 0xffffff];
      for (let i = 0; i < 28; i++) {
        sim.spawn({
          kind: 'dot',
          x: hx,
          y: hy,
          vx: sim.rand(-45, 45),
          vy: sim.rand(-90, -30),
          gravity: 160,
          life: sim.rand(900, 1600),
          color: colors[i % colors.length]!,
        });
      }
    } else if (kind === 'relief') {
      for (let i = 0; i < 8; i++) {
        sim.spawn({
          kind: 'dot',
          x: hx + sim.rand(-8, 8),
          y: hy,
          vx: sim.rand(-10, 10),
          vy: sim.rand(-40, -15),
          gravity: 40,
          life: sim.rand(500, 900),
          color: 0xfff3b0,
        });
      }
    }
  }
}
