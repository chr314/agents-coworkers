import type { LookChoice, ServerMessage } from '@agents-coworkers/protocol';
import type { StoredMessage } from '../chat/room.ts';
import type { Session } from './reducer.ts';

// Everything about the offices that is not in the database: who is in them right now, what was
// just said, and what should reach the displays. One process keeps it all in memory, which is
// plenty. `Bus` and `LiveStore` are the seam for the day it is not: versions kept in Redis would
// let several instances share it, and nothing else would need to know.

export interface Bus {
  publish(officeId: string, message: ServerMessage): void;
  /** For code in this process; displays' sockets subscribe to the topics below instead. */
  subscribe(officeId: string, listener: (message: ServerMessage) => void): () => void;
  attach(sockets: Sockets): void;
}

/** The part of Bun's server the bus sends through: one encode, then a native send to every subscriber. */
export interface Sockets {
  publish(topic: string, data: string): unknown;
}

/** What everybody watching an office gets. */
export const topicOf = (officeId: string) => `office:${officeId}`;
/** What people typed, and the leaderboard: for the office's own people and screens, not for visitors of a public one. */
export const chatTopicOf = (officeId: string) => `office:${officeId}:chat`;

export class MemoryBus implements Bus {
  private listeners = new Map<string, Set<(message: ServerMessage) => void>>();
  private sockets: Sockets | null = null;

  attach(sockets: Sockets): void {
    this.sockets = sockets;
  }

  publish(officeId: string, message: ServerMessage): void {
    for (const listener of this.listeners.get(officeId) ?? []) listener(message);
    const inside = message.t === 'chat' || message.t === 'leaderboard';
    const topic = inside ? chatTopicOf(officeId) : topicOf(officeId);
    this.sockets?.publish(topic, JSON.stringify(message));
  }

  subscribe(officeId: string, listener: (message: ServerMessage) => void): () => void {
    let set = this.listeners.get(officeId);
    if (!set) this.listeners.set(officeId, (set = new Set()));
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(officeId);
    };
  }
}

export interface Table<V> {
  get(key: string): V | undefined;
  set(key: string, value: V): unknown;
  delete(key: string): boolean;
  entries(): IterableIterator<[string, V]>;
  values(): IterableIterator<V>;
  readonly size: number;
}

/** Pretend people (DEMO) have negative ids. */
export interface LivePerson {
  id: number;
  name: string;
  color: string;
  look: LookChoice | null;
}

export interface LiveSession {
  id: string;
  person: LivePerson;
  session: Session;
  seat: number;
}

export interface OfficeLive {
  /** By `<person id>:<session id>`. */
  sessions: Table<LiveSession>;
  /** Recently ended sessions, so a late event does not bring one back. */
  ended: Table<number>;
  chat: StoredMessage[];
}

export interface LiveStore {
  of(officeId: string): OfficeLive;
  drop(officeId: string): void;
}

export class MemoryLiveStore implements LiveStore {
  private offices = new Map<string, OfficeLive>();

  of(officeId: string): OfficeLive {
    let live = this.offices.get(officeId);
    if (!live) {
      live = { sessions: new Map(), ended: new Map(), chat: [] };
      this.offices.set(officeId, live);
    }
    return live;
  }

  drop(officeId: string): void {
    this.offices.delete(officeId);
  }
}
