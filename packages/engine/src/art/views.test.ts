import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FurnitureFile, RigFile } from '@agents-coworkers/protocol';
import { type Container, type Sprite, Texture } from 'pixi.js';
import { DEFAULT_PACK_DIR, defaultCatalogue, defaultRoom } from '../room/testing';
import { boxOf, colorsOf } from './furniture';
import { NO_BOX, place } from './layout';
import type { Art, Sheet } from './load';
import { logoOf } from './logos';
import { makeLook } from './look';
import { type PoseInput, Rig } from './rig';
import { CharacterView, furnitureView } from './views';

// The Pixi side without a GPU: the sprites end up where the pure layout puts the pieces.

const json = <T>(path: string) => JSON.parse(readFileSync(join(DEFAULT_PACK_DIR, path), 'utf8')) as T;

function fakeSheet(atlas: string): Sheet {
  const frames = json<{ frames: Record<string, { frame: { w: number; h: number } }> }>(atlas).frames;
  const textures: Record<string, Texture> = {};
  for (const [name, { frame }] of Object.entries(frames)) {
    textures[name] = new Texture({ frame: { x: 0, y: 0, width: frame.w, height: frame.h } as never });
    textures[name].orig.width = frame.w;
    textures[name].orig.height = frame.h;
  }
  return { textures };
}

function art(): Art {
  const furniture = json<FurnitureFile>('furniture/furniture.json');
  const sheet = fakeSheet('furniture/furniture.atlas.json');
  const rig = (id: string) => ({
    rig: new Rig(json<RigFile>(`characters/${id}.json`)),
    sheet: fakeSheet(`characters/${id}.atlas.json`),
  });
  return {
    catalogue: defaultCatalogue(),
    furniture: new Map(Object.entries(furniture.kinds).map(([k, kind]) => [k, { kind, sheet }])),
    desk: { layers: furniture.desk!.layers, sticker: furniture.desk!.sticker ?? null, sheet },
    chair: { layers: furniture.chair!.layers, sheet },
    logos: fakeSheet('logos/logos.atlas.json'),
    rigs: new Map([
      ['human', rig('human')],
      ['robot', rig('robot')],
    ]),
    problems: [],
  };
}

const shown = (root: Container) =>
  (root.children as Sprite[])
    .filter((s) => s.visible)
    .map((s) => [s.x, s.y, Math.round(s.width), Math.round(s.height), s.tint]);

describe('views', () => {
  const a = art();

  test('a character shows the sprites its pose calls for, and reuses them from tick to tick', () => {
    const view = new CharacterView(a);
    const rigs = new Map([...a.rigs].map(([k, r]) => [k, r.rig]));
    const look = makeLook(
      'x',
      '#e4572e',
      { rig: 'robot', skin: 1, hair: 2, hairStyle: 0, accessory: 'cap' },
      'human',
      rigs,
    );
    const rig = a.rigs.get('robot')!.rig;
    let most = 0;
    for (const [pose, frame] of [
      ['walk', 3],
      ['sit', 8],
      ['zap', 2],
      ['read', 0],
      ['stand', 41],
    ] as const) {
      const p: PoseInput = {
        pose,
        facing: 'left',
        seated: false,
        fast: false,
        frame,
        shades: false,
        flushed: true,
        party: true,
        dunce: false,
      };
      view.draw(look, p);
      const want = place(rig.pieces(p), NO_BOX, rig.vars(look, p), look.colors, frame).map((q) => {
        const t = a.rigs.get('robot')!.sheet.textures[q.f]!;
        return [q.x, q.y, q.w ?? t.width, q.h ?? t.height, q.tint ?? 0xffffff];
      });
      expect(shown(view.root)).toEqual(want);
      most = Math.max(most, want.length);
    }
    expect(view.root.children.length).toBe(most);
  });

  test('furniture is placed at its depth lines, with its colour', () => {
    const room = defaultRoom('loft');
    for (const p of room.props) {
      const found = furnitureView(a, p, room.wallH);
      if (!found) continue;
      found.view.draw({}, found.colors, 0);
      const layers = p.art!.layers ?? [{ z: 0, pieces: p.art!.art! }];
      expect(found.view.parts.map((c) => c.zIndex)).toEqual(layers.map((l) => p.y + (l.z as number)));
      expect(found.colors).toEqual(colorsOf(p.art!, p.def.color));
      const first = place(layers[0]!.pieces, boxOf(p, room.wallH), {}, found.colors, 0);
      expect(shown(found.view.parts[0]!).length).toBe(first.length);
      expect(found.view.parts[0]!.position).toMatchObject({ x: p.x, y: p.y });
    }
  });

  test('an agent that is not told gets the plain logo', () => {
    const { textures } = a.logos!;
    expect(logoOf(a.logos, 'codex', 'sticker')).toBe(textures['codex/sticker']!);
    expect(logoOf(a.logos, null, 'sticker')).toBe(textures['other/sticker']!);
    expect(logoOf(null, 'codex', 'sticker')).toBe(Texture.EMPTY);
  });
});
