import type { AgentView, DeskDef, ServerMessage } from '@agents-coworkers/protocol';
import { ChatRoom } from '../chat/room.ts';
import type { Config } from '../config.ts';
import { Hub } from './hub.ts';
import type { Bus, LivePerson, LiveStore, Sockets } from './live.ts';

export interface Running {
  hub: Hub;
  chat: ChatRoom;
}

/** An emptied office's chat is kept this long, so a quick restart of somebody's tools finds it. */
const CHAT_KEEP_MS = 30 * 60_000;

export class Live {
  private running = new Map<string, Running>();

  constructor(
    private deps: {
      config: Pick<Config, 'staleMs' | 'expireMs' | 'quietExpireMs' | 'maxSessionsPerPerson'>;
      store: LiveStore;
      bus: Bus;
      desksOf: (officeId: string) => readonly DeskDef[];
    },
  ) {}

  office(officeId: string): Running {
    let running = this.running.get(officeId);
    if (running) return running;
    const { config, store, bus, desksOf } = this.deps;
    const state = store.of(officeId);
    const publish = (message: ServerMessage) => bus.publish(officeId, message);
    running = {
      hub: new Hub({
        staleMs: config.staleMs,
        expireMs: config.expireMs,
        quietExpireMs: config.quietExpireMs,
        maxSessionsPerPerson: config.maxSessionsPerPerson,
        publish,
        desks: () => desksOf(officeId),
        state,
      }),
      chat: new ChatRoom({
        // One held poll per session, plus room for a restart overlapping and a browser or two.
        maxWaitersPerPerson: config.maxSessionsPerPerson + 6,
        messages: state.chat,
        onMessage: (m) => {
          // What is said about a request stays off the display, which shows only who asks whom.
          if (m.request !== undefined || m.to !== undefined) return;
          publish(
            m.action !== undefined && m.targetId !== undefined
              ? {
                  t: 'act',
                  now: m.at,
                  personId: m.personId,
                  targetId: m.targetId,
                  agentId: m.agentId,
                  action: m.action,
                }
              : { t: 'chat', now: m.at, personId: m.personId, text: m.byAgent ? `Agent: ${m.text}` : m.text },
          );
        },
      }),
    };
    this.running.set(officeId, running);
    return running;
  }

  snapshot(officeId: string, now = Date.now()): ServerMessage {
    return this.running.get(officeId)?.hub.snapshot(now) ?? { t: 'snapshot', now, agents: [] };
  }

  /** The office's settings or its room changed: displays load it again, and find everybody seated in it. */
  changed(officeId: string, now = Date.now()): void {
    this.running.get(officeId)?.hub.reseat();
    this.publish(officeId, { t: 'office', now });
  }

  publish(officeId: string, message: ServerMessage): void {
    this.deps.bus.publish(officeId, message);
  }

  subscribe(officeId: string, listener: (message: ServerMessage) => void): () => void {
    return this.deps.bus.subscribe(officeId, listener);
  }

  attach(sockets: Sockets): void {
    this.deps.bus.attach(sockets);
  }

  /** One of the person's characters in the office: `wanted` when it is theirs, else any; null when they have none. */
  characterOf(officeId: string, personId: number, wanted?: string): string | null {
    const ids = this.running.get(officeId)?.hub.idsOf(personId) ?? [];
    if (wanted !== undefined && ids.includes(wanted)) return wanted;
    return ids[Math.floor(Math.random() * ids.length)] ?? null;
  }

  /** The character as every display has it now; null when it is not in the office. */
  viewOf(officeId: string, agentId: string): AgentView | null {
    return this.running.get(officeId)?.hub.viewOf(agentId) ?? null;
  }

  /** By real people: the pretend ones must not keep an unused office from being removed. */
  occupied(officeId: string): boolean {
    return this.running.get(officeId)?.hub.occupied ?? false;
  }

  updatePerson(person: LivePerson, now = Date.now()): void {
    for (const { hub } of this.running.values()) hub.updatePerson(person, now);
  }

  dropPerson(officeId: string | null, personId: number, now = Date.now()): void {
    for (const [id, { hub, chat }] of this.running) {
      if (officeId !== null && id !== officeId) continue;
      hub.dropPerson(personId, now);
      chat.release(personId);
    }
  }

  /** A poll held open was let in before; the next one is checked again. */
  releasePolls(personId: number): void {
    for (const { chat } of this.running.values()) chat.release(personId);
  }

  get agents(): number {
    let n = 0;
    for (const { hub } of this.running.values()) n += hub.size;
    return n;
  }

  get active(): number {
    return this.running.size;
  }

  sweep(now = Date.now()): void {
    for (const [id, { hub, chat }] of this.running) {
      hub.sweep(now);
      const lastChat = chat.lastAt;
      if (hub.size === 0 && chat.waiting === 0 && (lastChat === null || now - lastChat >= CHAT_KEEP_MS)) {
        this.running.delete(id);
        this.deps.store.drop(id);
      }
    }
  }

  close(officeId: string, now = Date.now()): void {
    const running = this.running.get(officeId);
    if (running) {
      running.hub.clear(now);
      running.chat.release();
      this.running.delete(officeId);
    }
    this.deps.store.drop(officeId);
  }
}
