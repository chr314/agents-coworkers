import { SLEEP_AFTER_MS } from '../breaks';
import type { SharedTimer } from '../shared';
import type { Sim } from '../sim';
import type { System, Tick } from '../types';

export class Strikes implements System {
  private until = 0;
  private timer: SharedTimer | null;

  constructor(private sim: Sim) {
    this.timer = sim.gags.strike ? sim.timer('strike', 17 * 60_000) : null;
    sim.events.on('statusChanged', ({ actor, place }) => {
      if (place.kind !== 'strike' || actor.view.state === 'idle') return;
      const striker = [...sim.actors.values()].find((o) => o !== actor && o.striking && !o.moving);
      if (striker) sim.after(900, () => sim.say(striker, 'scab', { other: actor }));
    });
  }

  call(): void {
    const { sim } = this;
    const now = sim.now();
    const clock = sim.mono();
    const picket = sim.room.byRole('picket');
    const idle = sim.present().filter((a) => a.view.state === 'idle' && now - a.view.since < SLEEP_AFTER_MS - 90_000);
    // One agent with a sign is a complaint; it takes two for a strike.
    if (this.until > 0 || picket.length === 0 || idle.length < 2) return;
    const random = sim.dice('strike');
    const length = 35_000 + 15_000 * random();
    this.until = clock + length;
    idle.slice(0, picket.length).forEach((a, i) => {
      sim.send(a, { kind: 'strike', spot: picket[i]!, until: now + length + 5000 });
      a.nextAmbientAt = now + 3000 + 6000 * random();
    });
  }

  tick({ clock, now, live }: Tick): void {
    if (!live) return;
    const { sim } = this;
    const strikers = [...sim.actors.values()].filter((a) => a.striking);
    if (this.until > 0 && (clock >= this.until || strikers.length === 0)) {
      this.until = 0;
      const voice = strikers.find((a) => !a.moving);
      if (voice) sim.say(voice, 'strikeEnd');
      for (const a of strikers) sim.send(a, { kind: 'desk' });
      return;
    }
    const due = this.timer?.due(now) ?? null;
    if (due !== null) sim.during(due, () => this.call());
  }
}
