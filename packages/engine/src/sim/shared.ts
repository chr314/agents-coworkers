import { hashString, seeded } from './util';

// What keeps every display of an office alike without a word between them: the same dice, thrown
// for the same things, and timers on a grid of server time instead of from when the page opened.
// Only what nobody could compare (sparks, dust) is left to plain chance.

/** Dice for one thing that happens: the same key gives the same throws on every display. */
export type Roll = (...key: (string | number)[]) => () => number;

export const rollFor =
  (seed: string): Roll =>
  (...key) =>
    seeded(hashString([seed, ...key].join('|')));

/** The first time after `after` that this comes round: once in every `every` ms, never quite regularly. */
export function nextAt(roll: Roll, key: string, every: number, after: number): number {
  for (let k = Math.floor(after / every) - 1; ; k++) {
    const at = Math.round((k + 0.2 + 0.6 * roll(key, Math.round(every), k)()) * every);
    if (at > after) return at;
  }
}

/** A display that was asleep, or whose clock was just put right, lets what it missed go by. */
const LATE_MS = 3000;

export class SharedTimer {
  private at: number | null = null;
  private asked = 0;

  constructor(
    private roll: Roll,
    private key: string,
    private every: number,
  ) {}

  /** When it is time: the moment it was due, which is the same on every display. Otherwise null. */
  due(now: number): number | null {
    // The clock went back: the server's time has only just been heard.
    if (this.at === null || now < this.asked - 1000) this.at = nextAt(this.roll, this.key, this.every, now);
    this.asked = now;
    const at = this.at;
    if (now < at) return null;
    this.at = nextAt(this.roll, this.key, this.every, now);
    return now - at < LATE_MS ? at : null;
  }
}
