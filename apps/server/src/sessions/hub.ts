import {
  type AgentView,
  chooseSeat,
  type DeskDef,
  type IngestEvent,
  type ServerMessage,
  TOOLS_WITHOUT_GOODBYE,
} from '@agents-coworkers/protocol';
import { areWaiting } from './idle.ts';
import type { LivePerson, LiveSession, Table } from './live.ts';
import { newSession, reduce, sweep } from './reducer.ts';

export interface HubOptions {
  staleMs: number;
  expireMs: number;
  /** How long an idle session of a tool that never says goodbye stays after its last event. */
  quietExpireMs?: number;
  maxSessionsPerPerson: number;
  publish: (message: ServerMessage) => void;
  /** After anything that can start or stop the wait of a person's agents for a prompt. */
  onWaiting?: (person: LivePerson, waiting: boolean, now: number) => void;
  /** The desks of the room the office uses now. */
  desks: () => readonly DeskDef[];
  state?: { sessions: Table<LiveSession>; ended: Table<number> };
}

/** Hooks post in the background, so a stray event can land after its session ended. */
const TOMBSTONE_MS = 2 * 60_000;

export class Hub {
  private entries: Table<LiveSession>;
  private ended: Table<number>;
  /** The desks the seats were given out for. */
  private layout: string;

  constructor(private opts: HubOptions) {
    this.entries = opts.state?.sessions ?? new Map();
    this.ended = opts.state?.ended ?? new Map();
    this.layout = JSON.stringify(opts.desks());
  }

  ingest(person: LivePerson, event: IngestEvent, now = Date.now()): boolean {
    const key = `${person.id}:${event.sid}`;
    let entry = this.entries.get(key);

    if (!entry) {
      if (event.ev === 'session_end') return true;
      // Only a fresh start (a resume) may revive a session that just ended.
      const endedAt = this.ended.get(key);
      if (endedAt !== undefined && now - endedAt < TOMBSTONE_MS && event.ev !== 'session_start') return true;
      this.ended.delete(key);
      if (this.countFor(person.id) >= this.opts.maxSessionsPerPerson) return false;
      const taken = new Set([...this.entries.values()].map((e) => e.seat));
      entry = {
        id: `${person.id}-${event.sid.slice(0, 10)}`,
        person,
        session: newSession(now),
        seat: chooseSeat(this.opts.desks(), person.id, taken),
      };
      this.entries.set(key, entry);
    }
    entry.person = person;

    const { moments, ended } = reduce(entry.session, event, now);
    if (ended) {
      this.entries.delete(key);
      this.ended.set(key, now);
      this.opts.publish({ t: 'gone', now, id: entry.id });
      this.settle(person, now);
      return true;
    }
    this.opts.publish({ t: 'agent', now, agent: view(entry) });
    for (const moment of moments) this.opts.publish({ t: 'moment', now, id: entry.id, moment });
    this.settle(person, now);
    return true;
  }

  snapshot(now = Date.now()): ServerMessage {
    const agents = [...this.entries.values()].map(view).sort((a, b) => a.joinedAt - b.joinedAt);
    return { t: 'snapshot', now, agents };
  }

  /** When the room has other desks than before, everybody gets a seat in it, in the order they came. */
  reseat(): void {
    const desks = this.opts.desks();
    const layout = JSON.stringify(desks);
    if (layout === this.layout) return;
    this.layout = layout;
    const taken = new Set<number>();
    for (const entry of [...this.entries.values()].sort((a, b) => a.session.joinedAt - b.session.joinedAt)) {
      entry.seat = chooseSeat(desks, entry.person.id, taken);
      taken.add(entry.seat);
    }
  }

  sweep(now = Date.now()): void {
    for (const [key, at] of this.ended.entries()) if (now - at >= TOMBSTONE_MS) this.ended.delete(key);
    for (const [key, entry] of this.entries.entries()) {
      const { tool, state, subagents } = entry.session;
      const quietMs = this.opts.quietExpireMs;
      // Only an idle one is let go early: a busy session is still reporting.
      const quiet =
        quietMs !== undefined &&
        tool !== null &&
        TOOLS_WITHOUT_GOODBYE.includes(tool) &&
        state === 'idle' &&
        subagents === 0;
      const outcome = sweep(
        entry.session,
        now,
        this.opts.staleMs,
        quiet ? Math.min(this.opts.expireMs, quietMs) : this.opts.expireMs,
      );
      if (outcome === 'expire') {
        this.entries.delete(key);
        this.opts.publish({ t: 'gone', now, id: entry.id });
      } else if (outcome === 'changed') {
        this.opts.publish({ t: 'agent', now, agent: view(entry) });
      }
      if (outcome !== 'keep') this.settle(entry.person, now);
    }
  }

  clear(now = Date.now()): void {
    for (const [key, entry] of [...this.entries.entries()]) {
      this.entries.delete(key);
      this.opts.publish({ t: 'gone', now, id: entry.id });
    }
  }

  dropPerson(personId: number, now = Date.now()): void {
    for (const [key, entry] of [...this.entries.entries()]) {
      if (entry.person.id !== personId) continue;
      this.entries.delete(key);
      this.opts.publish({ t: 'gone', now, id: entry.id });
    }
  }

  /** Picks up renames and new looks before the next event does. */
  updatePerson(person: LivePerson, now = Date.now()): void {
    for (const entry of this.entries.values()) {
      if (entry.person.id !== person.id) continue;
      entry.person = person;
      this.opts.publish({ t: 'agent', now, agent: view(entry) });
    }
  }

  get size(): number {
    return this.entries.size;
  }

  get occupied(): boolean {
    for (const { person } of this.entries.values()) if (person.id > 0) return true;
    return false;
  }

  viewOf(id: string): AgentView | null {
    for (const entry of this.entries.values()) if (entry.id === id) return view(entry);
    return null;
  }

  idsOf(personId: number): string[] {
    return [...this.entries.values()].filter((e) => e.person.id === personId).map((e) => e.id);
  }

  /** Says again of everybody whether their agents wait. */
  settleAll(now: number): void {
    const people = new Map([...this.entries.values()].map((e) => [e.person.id, e.person]));
    for (const person of people.values()) this.settle(person, now);
  }

  private settle(person: LivePerson, now: number): void {
    const theirs = [...this.entries.values()].filter((e) => e.person.id === person.id).map((e) => e.session);
    this.opts.onWaiting?.(person, areWaiting(theirs), now);
  }

  private countFor(personId: number): number {
    let n = 0;
    for (const entry of this.entries.values()) if (entry.person.id === personId) n++;
    return n;
  }
}

function view({ id, person, seat, session: s }: LiveSession): AgentView {
  return {
    id,
    personId: person.id,
    name: person.name,
    color: person.color,
    look: person.look,
    tool: s.tool,
    state: s.state,
    activity: s.activity,
    mode: s.mode,
    since: s.since,
    joinedAt: s.joinedAt,
    turnStartedAt: s.turnStartedAt,
    toolCount: s.toolCount,
    failStreak: s.failStreak,
    subagents: s.subagents,
    seat,
  };
}
