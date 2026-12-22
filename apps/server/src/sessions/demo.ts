import type { LivePerson } from './live.ts';
import { pretendSessions } from './pretend.ts';
import type { Live } from './runtime.ts';

// DEMO: a pretend team in every office or in one, that lives in memory only, never in the database, an invite or a page.
const TEAM: LivePerson[] = [
  { id: -1, name: 'Ada', color: '#e4572e', look: null },
  { id: -2, name: 'Bob', color: '#17bebb', look: null },
  { id: -3, name: 'Chen', color: '#ffc914', look: null },
  { id: -4, name: 'Dana', color: '#9b5de5', look: null },
];

export const demoPerson = (id: number): LivePerson | null => TEAM.find((p) => p.id === id) ?? null;

export class Demo {
  private running = new Map<string, AbortController>();

  constructor(
    private live: Live,
    private sessionsEach = 2,
  ) {}

  open(officeId: string): void {
    if (this.running.has(officeId)) return;
    const stop = new AbortController();
    this.running.set(officeId, stop);
    for (const person of TEAM) {
      for (let k = 0; k < this.sessionsEach; k++) {
        void pretendSessions({
          signal: stop.signal,
          send: (sid, ev, extra) => {
            // A late event would bring a removed office back to life.
            if (stop.signal.aborted) return;
            this.live.office(officeId).hub.ingest(person, { v: 1, sid, ev, ts: Date.now(), ...extra });
          },
        });
      }
    }
  }

  close(officeId: string): void {
    this.running.get(officeId)?.abort();
    this.running.delete(officeId);
  }

  stop(): void {
    for (const officeId of [...this.running.keys()]) this.close(officeId);
  }
}
