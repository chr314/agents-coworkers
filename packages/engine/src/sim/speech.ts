import { fillLine, type Trigger } from '../lines/lines';
import { nextAt } from './shared';
import type { Sim } from './sim';
import type { Actor } from './types';

export const SPEECH_WIDTH = 150;
const SPEECH_STACK = 22;
const CHAT_BALLOON_CHARS = 120;
export const FURIOUS_AFTER_MS = 2 * 60_000;

export class Speech {
  /** Nobody talks over everybody: ambient chatter is rationed office-wide. */
  ambientAt = 0;

  constructor(private sim: Sim) {}

  say(a: Actor, trigger: Trigger, opts: { chance?: number; other?: Actor } = {}): boolean {
    const { sim } = this;
    if (!sim.gags.chatter) return false;
    if (!sim.actors.has(a.view.id)) return false;
    if (opts.chance !== undefined && sim.dice('chance', trigger, a.view.id)() > opts.chance) return false;
    // What their human typed stays up until it has been read.
    if (a.sayLine === null && sim.mono() < a.sayUntil) return false;
    const other = opts.other ?? sim.someoneElse(a);
    const line = sim.lines.choose(trigger, other !== null, sim.dice('line', trigger, a.view.id));
    if (!line) return false;
    const text = fillLine(line, a.view.name, other?.view.name ?? '');
    this.speak(a, text, 2400 + text.length * 55);
    a.sayLine = { line, other: other?.view.personId ?? null };
    return true;
  }

  /**
   * A person typed this in the team chat: one of their characters says it.
   * Nothing is shown when they have nobody in the room.
   */
  sayChat(personId: number, text: string): void {
    const a = this.sim.actorOf(personId);
    if (!a) return;
    const chars = [...text];
    const line = chars.length > CHAT_BALLOON_CHARS ? `${chars.slice(0, CHAT_BALLOON_CHARS - 1).join('')}…` : text;
    this.speak(a, line, 3500 + line.length * 70);
    a.sayLine = null;
  }

  private speak(a: Actor, line: string, forMs: number): void {
    // Stack this balloon above any neighbour who is already talking.
    const clock = this.sim.mono();
    let lift = 0;
    for (let pass = 0; pass < 4; pass++) {
      const clash = [...this.sim.actors.values()].some(
        (o) =>
          o !== a &&
          clock < o.sayUntil &&
          Math.abs(o.x - a.x) < SPEECH_WIDTH + 10 &&
          Math.abs(o.y - o.sayLift - (a.y - lift)) < SPEECH_STACK,
      );
      if (!clash) break;
      lift += SPEECH_STACK;
    }
    a.sayLift = lift;
    a.sayText = line;
    a.sayUntil = clock + forMs;
  }

  due(a: Actor, now: number): boolean {
    const clock = this.sim.mono();
    return now >= a.nextAmbientAt && clock >= this.ambientAt && clock >= a.sayUntil;
  }

  /** Some complain more often than others. */
  nextFor(a: Actor): number {
    const { sim } = this;
    const every = a.striking && a.dest.role === 'picket' ? 9000 : a.view.state === 'blocked' ? 18_000 : 38_000;
    return nextAt(sim.roll, `chatter ${a.view.id}`, every / sim.pace, sim.now());
  }

  chatter(a: Actor, now: number, level: number, seated: boolean, asleep: boolean): void {
    this.sim.during(a.nextAmbientAt, () => this.muse(a, now, level, seated, asleep));
    a.nextAmbientAt = this.nextFor(a);
  }

  private muse(a: Actor, now: number, level: number, seated: boolean, asleep: boolean): void {
    const { sim } = this;
    const random = sim.dice('muse', a.view.id);
    const v = a.view;
    const clock = sim.mono();
    const at = a.dest.role;

    if (asleep) {
      this.say(a, 'sleep');
    } else if (a.striking && at === 'picket') {
      this.say(a, 'strike');
    } else if (v.state === 'blocked') {
      this.say(a, now - v.since > FURIOUS_AFTER_MS ? 'blockedLong' : 'blocked');
    } else if (v.state === 'asking') {
      this.say(a, 'asking');
    } else if (v.state === 'compacting') {
      this.say(a, 'compact');
    } else if (a.busy) {
      if (at === 'board') this.say(a, 'plan');
      else if (v.failStreak >= 3 && random() < 0.4) this.say(a, 'dunce');
      else if (level >= 2 && seated && random() < 0.3) this.say(a, 'chained');
      else if (level >= 3) this.say(a, 'meltdown');
      else if (level >= 2) this.say(a, 'grind');
      else if (v.mode === 'yolo' && random() < 0.4) this.say(a, 'yolo');
      else this.say(a, v.state === 'thinking' ? 'think' : 'work');
    } else if (at === 'coffee') {
      this.say(a, 'coffee');
    } else if (at === 'window') {
      this.say(a, 'window');
    } else if (at === 'board') {
      this.say(a, 'board');
    } else if (at === 'lounge') {
      this.say(a, 'sofa');
    } else if (at === 'play') {
      this.say(a, 'pingpong');
    } else if (random() < 0.12) {
      this.say(a, 'logo');
    } else if (seated && sim.gags.slapstick && random() < 0.2) {
      sim.events.emit('fart', { actor: a });
    } else if (random() < 0.4) {
      this.say(a, 'gripe');
    } else {
      const target = sim.someoneElse(a);
      if (target && this.say(a, 'roast', { other: target })) {
        sim.after(1800 + 800 * random(), () => this.say(target, 'roastReply', { chance: 0.75, other: a }));
      }
    }
    this.ambientAt = clock + 2500 + 2500 * random();
  }

  everyoneSpeaksNow(): void {
    const now = this.sim.now();
    for (const a of this.sim.present()) a.nextAmbientAt = now;
    this.ambientAt = 0;
  }
}
