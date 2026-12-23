import { type IdleScore, idleStretch } from '@agents-coworkers/protocol';
import type { LivePerson } from './live.ts';
import type { Session } from './reducer.ts';

const isBusy = (s: Session) => (s.state !== 'idle' && s.state !== 'asking') || s.subagents > 0;

/** One forgotten session is not neglect while another is at work. */
export const areWaiting = (sessions: readonly Session[]): boolean =>
  sessions.some((s) => s.waiting) && !sessions.some(isBusy);

/** Today's scores of one office. In memory only: a restart or midnight clears them, and nothing is kept. */
export class IdleBoard {
  private people = new Map<number, IdleScore>();
  private day: string;

  constructor(now: number) {
    this.day = new Date(now).toDateString();
  }

  /** Each method says whether the board changed. */
  set(person: LivePerson, waiting: boolean, now: number): boolean {
    const turned = this.turn(now);
    const score = this.people.get(person.id);
    if (waiting === (score !== undefined && score.since !== null)) return turned;
    if (score?.since != null) {
      score.total += idleStretch(score.since, now);
      score.since = null;
    } else {
      const { id, name, color } = person;
      this.people.set(id, { personId: id, name, color, total: score?.total ?? 0, since: now });
    }
    return true;
  }

  /** Starts over when the day has changed. */
  turn(now: number): boolean {
    const day = new Date(now).toDateString();
    if (day === this.day) return false;
    this.day = day;
    const had = this.people.size > 0;
    for (const [id, score] of this.people) {
      if (score.since === null) this.people.delete(id);
      else score.total = -idleStretch(score.since, now);
    }
    return had;
  }

  rename({ id, name, color }: LivePerson): boolean {
    const score = this.people.get(id);
    if (!score || (score.name === name && score.color === color)) return false;
    Object.assign(score, { name, color });
    return true;
  }

  drop(personId: number): boolean {
    return this.people.delete(personId);
  }

  list(): IdleScore[] {
    return [...this.people.values()];
  }
}
