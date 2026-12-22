import type { Point, Spot } from '../room/room';

export type Place =
  | { kind: 'desk' }
  | { kind: 'door'; spot: Spot }
  | { kind: 'board'; spot: Spot }
  /** `until` is server time. */
  | { kind: 'break'; spot: Spot; until: number }
  | { kind: 'strike'; spot: Spot; until: number }
  /** Beside a colleague's seat (`near`), helping with their request. */
  | { kind: 'visit'; spot: Spot; requestId: number; near: Spot };

export type Motion =
  | { kind: 'still' }
  | { kind: 'walking'; path: Point[] }
  /** On the floor after a trip, the rest of the way still ahead; `until` is the timer clock. */
  | { kind: 'fallen'; path: Point[]; until: number }
  /** Dangling from the human's mouse pointer, in a straight line to the desk. */
  | { kind: 'carried'; path: Point[] };

export interface ActorState {
  place: Place;
  motion: Motion;
}

export type ActorEvent =
  /** `path` is the walk there; a carried character goes straight to its end instead. */
  | { type: 'send'; place: Place; path: Point[] }
  | { type: 'arrived' }
  | { type: 'trip'; until: number }
  | { type: 'getUp' }
  | { type: 'carry'; to: Point };

const moving = (path: Point[]): Motion => (path.length > 0 ? { kind: 'walking', path } : { kind: 'still' });

/** Every change to where a character is and how it moves goes through here. */
export function transition(state: ActorState, event: ActorEvent): ActorState {
  const { place, motion } = state;
  switch (event.type) {
    case 'send': {
      const end = event.path.at(-1);
      if (motion.kind === 'carried')
        return { place: event.place, motion: end ? { kind: 'carried', path: [end] } : { kind: 'still' } };
      if (motion.kind === 'fallen') return { place: event.place, motion: { ...motion, path: event.path } };
      return { place: event.place, motion: moving(event.path) };
    }
    case 'arrived':
      return motion.kind === 'walking' || motion.kind === 'carried' ? { place, motion: { kind: 'still' } } : state;
    case 'trip':
      return motion.kind === 'walking'
        ? { place, motion: { kind: 'fallen', path: motion.path, until: event.until } }
        : state;
    case 'getUp':
      return motion.kind === 'fallen' ? { place, motion: moving(motion.path) } : state;
    case 'carry':
      return { place: { kind: 'desk' }, motion: { kind: 'carried', path: [event.to] } };
  }
}

export function pathOf(motion: Motion): Point[] {
  return motion.kind === 'still' ? [] : motion.path;
}
