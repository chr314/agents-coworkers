import type { Piece, RigFile } from '@agents-coworkers/protocol';
import type { Vars } from './layout';

export interface PoseInput {
  pose: string;
  facing: string;
  seated: boolean;
  fast: boolean;
  frame: number;
  shades: boolean;
  flushed: boolean;
  party: boolean;
  dunce: boolean;
}

export class Rig {
  private known: ReadonlySet<string>;
  private timelines = new Map<string, Int32Array>();
  private frames = new Map<number, Piece[]>();

  constructor(readonly file: RigFile) {
    this.known = new Set(file.poses);
    for (const [key, runs] of Object.entries(file.timelines)) {
      const total = runs.reduce((n, [, ticks]) => n + ticks, 0);
      const table = new Int32Array(total);
      let at = 0;
      for (const [frame, ticks] of runs) table.fill(frame, at, (at += ticks));
      this.timelines.set(key, table);
    }
  }

  /** The pose this rig draws for `pose`: its own, or the nearest one down the fallback chain. */
  resolve(pose: string): string {
    let p = pose;
    for (let i = 0; i < 64 && !this.known.has(p); i++) p = this.file.fallback[p] ?? 'stand';
    return this.known.has(p) ? p : this.file.poses[0]!;
  }

  pieces(p: PoseInput): readonly Piece[] {
    const key = `${this.resolve(p.pose)}/${p.facing}/${p.seated ? 'seated' : 'standing'}`;
    const table = (p.fast && this.timelines.get(`${key}/fast`)) || this.timelines.get(key);
    if (!table) return [];
    const index = table[((p.frame % table.length) + table.length) % table.length]!;
    let pieces = this.frames.get(index);
    if (!pieces) {
      pieces = (this.file.frames[index] ?? []).map((i) => this.file.pieces[i]!);
      this.frames.set(index, pieces);
    }
    return pieces;
  }

  vars(look: { hairStyle: number; accessory: string }, p: PoseInput): Vars {
    return {
      hairStyle: look.hairStyle,
      accessory: look.accessory,
      shades: p.shades,
      flushed: p.flushed,
      party: p.party,
      dunce: p.dunce,
      blink: p.frame % this.file.blink.every === 0,
    };
  }
}
