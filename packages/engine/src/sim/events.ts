import type { AgentView, Moment } from '@agents-coworkers/protocol';
import type { Place } from './state';
import type { Actor } from './types';

/** How the parts of the office hear about each other; none of them holds a reference to another. */
export interface SimEvents {
  arrived: { actor: Actor };
  /** Put down at the desk by the mouse pointer. */
  dropped: { actor: Actor };
  tripped: { actor: Actor };
  /** `place` is where the character was meant to be before the change. */
  statusChanged: { actor: Actor; before: AgentView; place: Place };
  /** Went busy while away from the desk. */
  workLanded: { actor: Actor };
  moment: { actor: Actor; kind: Moment };
  catCalled: { to: Actor };
  fart: { actor: Actor };
}

type Listener<T> = (payload: T) => void;

export class Emitter<E> {
  private listeners: { [K in keyof E]?: Listener<E[K]>[] } = {};

  on<K extends keyof E>(type: K, listener: Listener<E[K]>): void {
    (this.listeners[type] ??= []).push(listener);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    for (const listener of this.listeners[type] ?? []) listener(payload);
  }
}
