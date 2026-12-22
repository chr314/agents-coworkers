import {
  AtlasFile,
  FurnitureFile,
  type Layer,
  type Piece,
  RigFile,
  problems as schemaProblems,
} from '@agents-coworkers/protocol';
import { LOGO_FRAMES } from './logos';

export type Checked<T> = { ok: true; file: T } | { ok: false; problems: string[] };

const MAX = 20;
const FACINGS = ['down', 'up', 'left', 'right'];

export function checkAtlas(value: unknown): Checked<AtlasFile> {
  const found = schemaProblems(AtlasFile, value, MAX);
  return found.length > 0 ? { ok: false, problems: found } : { ok: true, file: value as AtlasFile };
}

function checkPieces(
  pieces: readonly Piece[],
  where: string,
  frames: ReadonlySet<string> | null,
  tints: ReadonlySet<string>,
  out: string[],
): void {
  pieces.forEach((p, i) => {
    const at = `${where}[${i}]`;
    if (!p.f && !p.anim) out.push(`${at}: needs an image ("f") or an animation`);
    if (frames && p.f !== undefined && !frames.has(p.f)) out.push(`${at}: no image "${p.f}" in the sprite sheet`);
    for (const fr of p.anim?.frames ?? []) {
      if (frames && fr.f !== null && !frames.has(fr.f)) out.push(`${at}: no image "${fr.f}" in the sprite sheet`);
    }
    if (p.tint && !tints.has(p.tint)) out.push(`${at}: no colour "${p.tint}" to tint with`);
  });
}

export function checkFurniture(value: unknown, frames: ReadonlySet<string> | null = null): Checked<FurnitureFile> {
  const found = schemaProblems(FurnitureFile, value, MAX);
  if (found.length > 0) return { ok: false, problems: found };
  const file = value as FurnitureFile;
  const out: string[] = [];
  const layers = (list: readonly Layer[], where: string, tints: ReadonlySet<string>) => {
    list.forEach((l, i) => {
      checkPieces(l.pieces, `${where}.layers[${i}].pieces`, frames, tints, out);
    });
  };
  for (const [name, kind] of Object.entries(file.kinds)) {
    const where = `kinds.${name}`;
    const tints = new Set(['color']);
    if (kind.art && kind.layers) out.push(`${where}: has both "art" and "layers"`);
    if (kind.layer === 'floor' && kind.art) out.push(`${where}: standing furniture is drawn in "layers"`);
    if (kind.layer !== 'floor' && kind.layers) out.push(`${where}: only standing furniture has "layers"`);
    if (!kind.drawn && !kind.art && !kind.layers) out.push(`${where}: has nothing to draw`);
    for (const axis of ['w', 'h'] as const) {
      const r = kind.resizable?.[axis];
      if (r && r.min > r.max) out.push(`${where}.resizable.${axis}: min is more than max`);
    }
    checkPieces(kind.art ?? [], `${where}.art`, frames, tints, out);
    layers(kind.layers ?? [], where, tints);
  }
  if (file.desk) layers(file.desk.layers, 'desk', new Set());
  if (file.chair) layers(file.chair.layers, 'chair', new Set());
  return out.length > 0 ? { ok: false, problems: out.slice(0, MAX) } : { ok: true, file };
}

/** An agent without a row of its own gets the `other` row, so that one must be whole. */
export function checkLogos(frames: ReadonlySet<string>): string[] {
  return LOGO_FRAMES.filter((f) => !frames.has(`other/${f}`)).map((f) => `no image "other/${f}" in the sprite sheet`);
}

export function checkRig(value: unknown, frames: ReadonlySet<string> | null = null): Checked<RigFile> {
  const found = schemaProblems(RigFile, value, MAX);
  if (found.length > 0) return { ok: false, problems: found };
  const file = value as RigFile;
  const out: string[] = [];
  const poses = new Set(file.poses);
  if (!poses.has('stand')) out.push('poses: every rig needs "stand"');
  for (const [name, slot] of Object.entries(file.slots)) {
    if (slot.from !== 'shirt' && !slot.palette) out.push(`slots.${name}: needs a palette to pick from`);
  }
  checkPieces(file.pieces, 'pieces', frames, new Set(Object.keys(file.slots)), out);
  file.frames.forEach((ids, i) => {
    const bad = ids.find((id) => id >= file.pieces.length);
    if (bad !== undefined) out.push(`frames[${i}]: no piece ${bad}`);
  });
  for (const [key, runs] of Object.entries(file.timelines)) {
    if (!poses.has(key.split('/')[0]!)) out.push(`timelines.${key}: "${key.split('/')[0]}" is not one of the poses`);
    const bad = runs.find(([frame]) => frame >= file.frames.length);
    if (bad) out.push(`timelines.${key}: no frame ${bad[0]}`);
  }
  for (const pose of file.poses) {
    for (const facing of FACINGS) {
      for (const seat of ['standing', 'seated']) {
        if (!file.timelines[`${pose}/${facing}/${seat}`]) out.push(`timelines: nothing for ${pose}/${facing}/${seat}`);
      }
    }
  }
  for (const [pose, next] of Object.entries(file.fallback)) {
    let p: string | undefined = next;
    const seen = new Set([pose]);
    while (p !== undefined && !poses.has(p) && !seen.has(p)) {
      seen.add(p);
      p = file.fallback[p];
    }
    if (p === undefined || !poses.has(p)) out.push(`fallback.${pose}: leads to no pose the rig has`);
  }
  return out.length > 0 ? { ok: false, problems: out.slice(0, MAX) } : { ok: true, file };
}
