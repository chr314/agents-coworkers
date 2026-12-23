/** Leaving agents alone longer than this in one go counts no further, so lunch does not win the day. */
export const IDLE_STRETCH_MS = 10 * 60_000;

/** How long somebody's agents have waited for a prompt today. Read it with `idleTime`. */
export interface IdleScore {
  personId: number;
  name: string;
  color: string;
  /** Below zero when the wait going on now began before midnight: that part was yesterday's. */
  total: number;
  /** When the wait going on now began, by the server's clock; null while an agent of theirs is busy. */
  since: number | null;
}

export const idleStretch = (since: number, now: number): number => Math.min(Math.max(0, now - since), IDLE_STRETCH_MS);

export const idleTime = ({ total, since }: Pick<IdleScore, 'total' | 'since'>, now: number): number =>
  Math.max(0, total + (since === null ? 0 : idleStretch(since, now)));
