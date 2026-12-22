import { readFileSync } from 'node:fs';
import type { AgentView, Gag } from '@agents-coworkers/protocol';
import { LineBook, parseLinePack } from '../lines/lines';
import type { Room } from '../room/room';
import { defaultRoom } from '../room/testing';
import { Sim, TICK_MS } from './sim';
import type { Clock } from './types';
import { seeded } from './util';

/** When the fake clock starts: a Wednesday morning. */
export const START = Date.UTC(2026, 0, 14, 10, 0, 0);

export class FakeClock implements Clock {
  constructor(
    private wall = START,
    private steady = 1000,
  ) {}
  now(): number {
    return this.wall;
  }
  mono(): number {
    return this.steady;
  }
  advance(ms: number): void {
    this.wall += ms;
    this.steady += ms;
  }
}

const packFile = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../packs/default/${path}`, import.meta.url), 'utf8'));

export const builtInRoom = (id: string): Room => defaultRoom(id);

export function builtInLines(...ids: string[]): LineBook {
  return new LineBook(ids.map((id) => parseLinePack(packFile(`lines/${id}.json`), `default/${id}`).pack));
}

export const ALL_GAGS: Record<Gag, boolean> = {
  chatter: true,
  cat: true,
  flyby: true,
  blackout: true,
  strike: true,
  slapstick: true,
};
export const NO_GAGS: Record<Gag, boolean> = {
  chatter: false,
  cat: false,
  flyby: false,
  blackout: false,
  strike: false,
  slapstick: false,
};

export interface Office {
  sim: Sim;
  clock: FakeClock;
  run(ms: number): void;
}

export function office(
  opts: { room?: string; gags?: Record<Gag, boolean>; seed?: number; chance?: number; lines?: string[] } = {},
): Office {
  const clock = new FakeClock();
  const sim = new Sim({
    room: builtInRoom(opts.room ?? 'office'),
    lines: builtInLines(...(opts.lines ?? ['clean', 'cheeky'])),
    gags: opts.gags ?? NO_GAGS,
    pace: 1,
    clock,
    // The office's own dice, and this display's.
    seed: String(opts.seed ?? 1),
    random: seeded(opts.chance ?? 1),
  });
  sim.setOnline(true);
  const run = (ms: number) => {
    for (let left = ms; left > 0; left -= TICK_MS / 2) {
      clock.advance(TICK_MS / 2);
      sim.update(TICK_MS / 2);
    }
  };
  return { sim, clock, run };
}

export function agent(id: string, personId: number, patch: Partial<AgentView> = {}, now = START): AgentView {
  return {
    id,
    personId,
    name: `User ${personId}`,
    color: '#e4572e',
    look: null,
    tool: null,
    state: 'idle',
    activity: null,
    mode: 'default',
    since: now,
    joinedAt: now,
    turnStartedAt: null,
    toolCount: 0,
    failStreak: 0,
    subagents: 0,
    ...patch,
  };
}
