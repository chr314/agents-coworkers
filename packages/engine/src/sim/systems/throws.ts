import type { OfficeAction } from '@agents-coworkers/protocol';
import type { Sim } from '../sim';
import type { Thrown } from '../types';
import { clamp } from '../util';

const SPLAT_MS = 9000;

/**
 * Things people do to each other from the chat (`!tomato Ada`). Nothing of it shows
 * when the target has nobody in the room.
 */
export class Throws {
  /** Moves every frame, not every tick. */
  flying: Thrown[] = [];

  constructor(private sim: Sim) {}

  act(personId: number, targetId: number, action: OfficeAction, agentId?: string): void {
    const { sim } = this;
    const to = sim.present().find((a) => a.view.id === agentId) ?? sim.actorOf(targetId);
    if (!to) return;
    if (action === 'cat') {
      sim.events.emit('catCalled', { to });
      return;
    }
    // Thrown from the sender's own character, or from the door when they have none in the room
    // or it is the one being hit.
    const sender = sim.actorOf(personId);
    const from = sender === to ? null : sender;
    const clock = sim.mono();
    const door = sim.room.door;
    const fromX = from ? from.x : door.x;
    const fromY = (from ? from.y : door.y) - 18;
    if (from) {
      from.throwUntil = clock + 700;
      if (action !== 'coffee') sim.say(from, 'thrower', { chance: 0.5, other: to });
    }
    const dist = Math.hypot(to.x - fromX, to.y - 19 - fromY);
    const ms = clamp(dist * (action === 'coffee' ? 7 : 4.5), 450, 1600);
    this.flying.push({
      kind: action,
      fromX,
      fromY,
      to,
      // Hit by their own human, they blame them, not some colleague.
      by: from ?? sender,
      start: clock,
      ms,
      x: fromX,
      y: fromY,
      step: 0,
    });
  }

  frame(): void {
    if (this.flying.length === 0) return;
    const clock = this.sim.mono();
    const still: Thrown[] = [];
    for (const t of this.flying) {
      const k = (clock - t.start) / t.ms;
      // It follows its target, so walking away does not help.
      const tx = t.to.x + (t.kind === 'coffee' ? 9 : 0);
      const ty = t.to.y - (t.kind === 'coffee' ? 11 : 19);
      if (k >= 1) {
        this.land(t, tx, ty);
        continue;
      }
      const arc = (t.kind === 'coffee' ? 12 : 30) * 4 * k * (1 - k);
      t.x = Math.round(t.fromX + (tx - t.fromX) * k);
      t.y = Math.round(t.fromY + (ty - t.fromY) * k - arc);
      t.step = Math.floor(k * 10);
      still.push(t);
    }
    this.flying = still;
  }

  private land(t: Thrown, x: number, y: number): void {
    const { sim } = this;
    const a = t.to;
    if (!sim.actors.has(a.view.id) || a.leaving) return;
    const clock = sim.mono();
    const other = t.by ?? undefined;
    if (t.kind === 'tomato') {
      a.splatUntil = clock + SPLAT_MS;
      a.moment = { kind: 'facepalm', until: clock + 1800 };
      for (let i = 0; i < 16; i++) {
        sim.spawn({
          kind: 'dot',
          x,
          y,
          vx: sim.rand(-55, 55),
          vy: sim.rand(-70, -5),
          gravity: 190,
          life: sim.rand(350, 800),
          color: sim.pick([0xd62828, 0xd62828, 0xb81d24, 0xf28482, 0x4caf50]),
        });
      }
      sim.say(a, 'tomato', { other });
    } else if (t.kind === 'paper') {
      a.moment = { kind: 'startled', until: clock + 700 };
      for (let i = 0; i < 6; i++) {
        sim.spawn({
          kind: 'dot',
          x,
          y,
          vx: sim.rand(-40, 40),
          vy: sim.rand(-60, -20),
          gravity: 220,
          life: sim.rand(300, 600),
          color: i % 2 === 0 ? 0xf4f4f8 : 0xc9d1dc,
        });
      }
      sim.say(a, 'paper', { other });
    } else {
      a.cups = Math.min(5, a.cups + 1);
      a.moment = { kind: 'relief', until: clock + 1200 };
      for (let i = 0; i < 5; i++) {
        sim.spawn({
          kind: 'dot',
          x: x + sim.rand(-2, 2),
          y: y - 4,
          vx: sim.rand(-3, 3),
          vy: sim.rand(-16, -8),
          gravity: 0,
          life: sim.rand(500, 900),
          color: 0xffffff,
        });
      }
      sim.say(a, 'coffeeGift', { other });
    }
  }
}
