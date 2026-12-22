/** Keys can be addresses, which anybody can have plenty of: past this many, the oldest is forgotten. */
const MAX_KEYS = 20_000;

/** Fixed window: at most `limit` hits per key per window; a limit of 0 allows none. */
export class RateLimiter {
  /** In the order the windows began, so the ones that are over are always at the front. */
  private windows = new Map<number | string, { start: number; count: number }>();

  constructor(
    private limit: number,
    private windowMs = 60_000,
    private maxKeys = MAX_KEYS,
  ) {}

  allow(key: number | string, now = Date.now()): boolean {
    this.hit(key, now);
    return !this.over(key, now, 0);
  }

  /** Whether the key has used up its hits, without counting one: for limits that count only failures. */
  spent(key: number | string, now = Date.now()): boolean {
    return this.over(key, now, 1);
  }

  hit(key: number | string, now = Date.now()): void {
    const w = this.windows.get(key);
    if (w && now - w.start < this.windowMs) {
      w.count += 1;
      return;
    }
    this.windows.delete(key);
    for (const [old, { start }] of this.windows) {
      if (now - start < this.windowMs && this.windows.size < this.maxKeys) break;
      this.windows.delete(old);
    }
    this.windows.set(key, { start: now, count: 1 });
  }

  private over(key: number | string, now: number, next: number): boolean {
    const w = this.windows.get(key);
    const used = w && now - w.start < this.windowMs ? w.count : 0;
    return used + next > this.limit;
  }

  get size(): number {
    return this.windows.size;
  }
}
