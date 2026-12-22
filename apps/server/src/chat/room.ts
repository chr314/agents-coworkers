import { agentOf, CHAT_HISTORY, type ChatMessage, type Person } from '@agents-coworkers/protocol';

export type StoredMessage = ChatMessage & {
  /** Only these people get it (a private request's notice); everyone when unset. */
  to?: readonly number[];
  /** Which of the target's characters an action happens to: for the displays, not the chats. */
  agentId?: string;
  /** The person's agent wrote it, and it is signed so. */
  byAgent?: boolean;
};

export type PostExtra = Pick<ChatMessage, 'action' | 'targetId' | 'request'> &
  Pick<StoredMessage, 'to' | 'agentId' | 'byAgent'>;

const visibleTo = (m: StoredMessage, personId: number) => m.to === undefined || m.to.includes(personId);

function shown({ to: _, agentId: __, byAgent: ___, ...message }: StoredMessage): ChatMessage {
  return message;
}

interface Waiter {
  personId: number;
  finish: (messages: ChatMessage[]) => void;
}

/** The last few messages of one office, in memory only, and the polls held open for the next. */
export class ChatRoom {
  private messages: StoredMessage[];
  private waiters = new Set<Waiter>();
  private lastId: number;

  constructor(
    private opts: {
      /** Polls one person may hold open at once; one more is answered at once. */
      maxWaitersPerPerson: number;
      onMessage?: (message: StoredMessage) => void;
      messages?: StoredMessage[];
    },
  ) {
    this.messages = opts.messages ?? [];
    this.lastId = this.messages.at(-1)?.id ?? 0;
  }

  post(from: Person, text: string, now = Date.now(), extra: PostExtra = {}): ChatMessage {
    // Ids follow the clock so they keep growing across a restart, which forgets the messages but
    // must not strand a client's "after" cursor.
    this.lastId = Math.max(this.lastId + 1, now);
    const message: StoredMessage = {
      id: this.lastId,
      personId: from.id,
      name: extra.byAgent ? agentOf(from.name) : from.name,
      color: from.color,
      text,
      at: now,
      ...extra,
    };
    this.messages.push(message);
    if (this.messages.length > CHAT_HISTORY) this.messages.splice(0, this.messages.length - CHAT_HISTORY);

    for (const waiter of [...this.waiters]) if (visibleTo(message, waiter.personId)) waiter.finish([shown(message)]);
    this.opts.onMessage?.(message);
    return shown(message);
  }

  since(after: number | null, personId: number): ChatMessage[] {
    return this.messages.filter((m) => (after === null || m.id > after) && visibleTo(m, personId)).map(shown);
  }

  /**
   * The messages after the cursor: at once when there are some (or no cursor was given), else when
   * the next one arrives, and an empty list after `waitMs` or when `signal` aborts.
   */
  wait(personId: number, after: number | null, waitMs: number, signal?: AbortSignal): Promise<ChatMessage[]> {
    const ready = this.since(after, personId);
    if (after === null || ready.length > 0 || waitMs <= 0 || signal?.aborted) return Promise.resolve(ready);
    if (this.countFor(personId) >= this.opts.maxWaitersPerPerson) return Promise.resolve([]);

    return new Promise((resolve) => {
      const waiter: Waiter = {
        personId,
        finish: (messages) => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          this.waiters.delete(waiter);
          resolve(messages);
        },
      };
      const onAbort = () => waiter.finish([]);
      const timer = setTimeout(() => waiter.finish([]), waitMs);
      signal?.addEventListener('abort', onAbort, { once: true });
      this.waiters.add(waiter);
    });
  }

  get waiting(): number {
    return this.waiters.size;
  }

  get lastAt(): number | null {
    return this.messages.at(-1)?.at ?? null;
  }

  /** Answers the polls held open, of one person or of everybody. */
  release(personId?: number): void {
    for (const waiter of [...this.waiters])
      if (personId === undefined || waiter.personId === personId) waiter.finish([]);
  }

  private countFor(personId: number): number {
    let n = 0;
    for (const waiter of this.waiters) if (waiter.personId === personId) n++;
    return n;
  }
}
