import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AGENT_TOOLS,
  type AtlasFile,
  type FurnitureFile,
  type PackManifest,
  parseRoom,
  type RigFile,
} from '@agents-coworkers/protocol';
import { Room } from '../room/room';
import { DEFAULT_PACK_DIR } from '../room/testing';
import { catalogueOf } from './catalogue';
import { checkAtlas, checkFurniture, checkLogos, checkRig } from './check';
import { LOGO_FRAMES } from './logos';

const json = <T>(path: string) => JSON.parse(readFileSync(join(DEFAULT_PACK_DIR, path), 'utf8')) as T;
const framesOf = (atlas: string) => {
  const a = checkAtlas(json(atlas));
  if (!a.ok) throw new Error(a.problems.join('; '));
  return new Set(Object.keys(a.file.frames));
};
const clone = <T>(v: T): T => structuredClone(v);

describe('the default pack', () => {
  test('its furniture and characters pass every check', () => {
    expect(checkFurniture(json('furniture/furniture.json'), framesOf('furniture/furniture.atlas.json'))).toMatchObject({
      ok: true,
    });
    for (const id of ['human', 'robot']) {
      const r = checkRig(json(`characters/${id}.json`), framesOf(`characters/${id}.atlas.json`));
      expect(r.ok ? [] : r.problems).toEqual([]);
    }
  });
});

describe('the other packs that ship with the server', () => {
  const packs = readdirSync(join(DEFAULT_PACK_DIR, '..')).map((id) => ({
    id,
    manifest: json<PackManifest>(`../${id}/pack.json`),
    furniture: json<FurnitureFile>(`../${id}/furniture/furniture.json`),
  }));
  const all = catalogueOf(packs);
  for (const { id, manifest, furniture } of packs.filter((p) => p.id !== 'default')) {
    test(`${id}: its furniture can be drawn, and nothing in its rooms is unknown or out of reach`, () => {
      const atlas = `../${id}/furniture/furniture.atlas.json`;
      expect(checkFurniture(furniture, framesOf(atlas))).toMatchObject({ ok: true });
      const png = readFileSync(join(DEFAULT_PACK_DIR, `../${id}/furniture/furniture.png`));
      for (const { frame } of Object.values(json<AtlasFile>(atlas).frames)) {
        expect(frame.x + frame.w).toBeLessThanOrEqual(png.readUInt32BE(16));
        expect(frame.y + frame.h).toBeLessThanOrEqual(png.readUInt32BE(20));
      }
      const files = Object.values(manifest.rooms ?? {});
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        const parsed = parseRoom(json(`../${id}/${file}`));
        if (!parsed.ok) throw new Error(parsed.problems.join('; '));
        const room = new Room(parsed.room, all);
        expect(room.problems).toEqual([]);
        for (const role of ['seat', 'overflow', 'picket', 'coffee', 'board', 'window', 'lounge'] as const)
          expect({ role, any: room.byRole(role).length > 0 }).toEqual({ role, any: true });
      }
    });
  }
});

describe('the default pack’s sprite sheets', () => {
  const sheets = ['furniture/furniture', 'characters/human', 'characters/robot', 'logos/logos'];
  for (const sheet of sheets) {
    test(`${sheet}: every image lies inside the picture`, () => {
      const png = readFileSync(join(DEFAULT_PACK_DIR, `${sheet}.png`));
      const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
      for (const [name, { frame }] of Object.entries(json<AtlasFile>(`${sheet}.atlas.json`).frames)) {
        expect({ name, fits: frame.x + frame.w <= w && frame.y + frame.h <= h }).toEqual({ name, fits: true });
      }
    });
  }

  test('every agent has its logos, and a sheet without the plain ones is refused', () => {
    const frames = framesOf('logos/logos.atlas.json');
    expect(checkLogos(frames)).toEqual([]);
    for (const tool of AGENT_TOOLS) for (const f of LOGO_FRAMES) expect(frames).toContain(`${tool}/${f}`);
    frames.delete('other/lit');
    expect(checkLogos(frames)).toEqual(['no image "other/lit" in the sprite sheet']);
  });
});

describe('furniture files', () => {
  const good = json<FurnitureFile>('furniture/furniture.json');
  const frames = framesOf('furniture/furniture.atlas.json');
  const problems = (value: unknown) => {
    const r = checkFurniture(value, frames);
    return r.ok ? [] : r.problems;
  };

  test('the format is checked first, with the place of every problem', () => {
    const bad = clone(good) as unknown as { kinds: Record<string, Record<string, unknown>>; extra?: boolean };
    bad.kinds.sofa!.layer = 'ceiling';
    bad.kinds.rug!.size = { w: -1, h: 3 };
    bad.extra = true;
    const found = problems(bad).join('\n');
    expect(found).toContain('extra');
    expect(found).toContain('kinds.sofa.layer');
    expect(found).toContain('kinds.rug.size.w');
  });

  test('images the sprite sheet does not have, and colours nobody gives', () => {
    const bad = clone(good);
    bad.kinds.door!.art![0]!.f = 'nope';
    bad.kinds.sofa!.layers![0]!.pieces[0]!.tint = 'paint';
    bad.desk!.layers[0]!.pieces.push({ x: 0, y: 0 });
    expect(problems(bad)).toEqual([
      'kinds.door.art[0]: no image "nope" in the sprite sheet',
      'kinds.sofa.layers[0].pieces[0]: no colour "paint" to tint with',
      `desk.layers[0].pieces[${bad.desk!.layers[0]!.pieces.length - 1}]: needs an image ("f") or an animation`,
    ]);
  });

  test('a kind drawn the wrong way for where it stands', () => {
    const bad = clone(good);
    bad.kinds.plant!.art = [];
    bad.kinds.logo!.layers = [{ z: 0, pieces: bad.kinds.logo!.art! }];
    delete bad.kinds.logo!.art;
    delete bad.kinds.cooler!.art;
    bad.kinds.rug!.resizable = { w: { min: 50, max: 20 } };
    expect(problems(bad)).toEqual(
      [
        'kinds.logo: only standing furniture has "layers"',
        'kinds.cooler: has nothing to draw',
        'kinds.rug.resizable.w: min is more than max',
        'kinds.plant: has both "art" and "layers"',
        'kinds.plant: standing furniture is drawn in "layers"',
      ].sort((a, b) => order(a) - order(b)),
    );
  });

  const order = (p: string) => Object.keys(good.kinds).indexOf(p.split(/[.:]/)[1]!);
});

describe('character files', () => {
  const good = json<RigFile>('characters/robot.json');
  const frames = framesOf('characters/robot.atlas.json');
  const problems = (value: unknown) => {
    const r = checkRig(value, frames);
    return r.ok ? [] : r.problems;
  };

  test('references that lead nowhere', () => {
    const bad = clone(good);
    bad.frames[0] = [0, 99_999];
    bad.timelines['stand/down/standing'] = [[99_999, 4]];
    bad.timelines['fly/down/standing'] = [[0, 4]];
    bad.pieces[0]!.tint = 'paint';
    expect(problems(bad)).toEqual([
      'pieces[0]: no colour "paint" to tint with',
      'frames[0]: no piece 99999',
      'timelines.stand/down/standing: no frame 99999',
      'timelines.fly/down/standing: "fly" is not one of the poses',
    ]);
  });

  test('a pose without every way of facing, a fallback going round in circles, a slot with nothing to pick', () => {
    const bad = clone(good);
    delete bad.timelines['wave/left/seated'];
    bad.fallback = { ...bad.fallback, read: 'search', search: 'read' };
    delete bad.slots.metal!.palette;
    expect(problems(bad)).toEqual([
      'slots.metal: needs a palette to pick from',
      'timelines: nothing for wave/left/seated',
      'fallback.read: leads to no pose the rig has',
      'fallback.search: leads to no pose the rig has',
    ]);
  });

  test('a rig with no standing pose is refused', () => {
    const bad = clone(good);
    bad.poses = bad.poses.filter((p) => p !== 'stand');
    expect(problems(bad)[0]).toBe('poses: every rig needs "stand"');
  });

  test('an atlas that is not one', () => {
    const r = checkAtlas({ frames: { a: { frame: { x: 0, y: 0, w: 0, h: 1 } } }, meta: { image: '../x.png' } });
    expect(r.ok ? [] : r.problems.join('\n')).toContain('frames.a.frame.w');
    expect(r.ok ? [] : r.problems.join('\n')).toContain('meta.image');
  });
});
