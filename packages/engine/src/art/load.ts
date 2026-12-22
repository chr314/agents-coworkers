import { type FurnitureKind, type Layer, PackManifest, problems as schemaProblems } from '@agents-coworkers/protocol';
import { Assets, Spritesheet, type SpritesheetData, type Texture } from 'pixi.js';
import { type Catalogue, refOf } from './catalogue';
import { checkAtlas, checkFurniture, checkLogos, checkRig } from './check';
import { Rig } from './rig';

/** `base` is the address of the folder holding the pack's pack.json. */
export interface PackSource {
  id: string;
  base: string;
}

export interface Sheet {
  textures: Readonly<Record<string, Texture>>;
}

export interface FurnitureArt {
  kind: FurnitureKind;
  sheet: Sheet;
}

export interface SeatArt {
  layers: readonly Layer[];
  sheet: Sheet;
}

export interface DeskArt extends SeatArt {
  sticker: { x: number; y: number } | null;
}

export interface RigArt {
  rig: Rig;
  sheet: Sheet;
}

export interface Art {
  catalogue: Catalogue;
  furniture: ReadonlyMap<string, FurnitureArt>;
  desk: DeskArt | null;
  chair: SeatArt | null;
  /** The coding agents' logos. */
  logos: Sheet | null;
  rigs: ReadonlyMap<string, RigArt>;
  /** What could not be used, and why. The rest still works. */
  problems: string[];
}

const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '');

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  return res.json();
}

/** The picture is found beside its frame list. */
async function loadSheet(url: (path: string) => string, path: string): Promise<{ sheet: Sheet; frames: Set<string> }> {
  const atlas = checkAtlas(await fetchJson(url(path)));
  if (!atlas.ok) throw new Error(`${path}: ${atlas.problems.join('; ')}`);
  const texture = await Assets.load<Texture>({
    src: url(dirOf(path) + atlas.file.meta.image),
    format: 'png',
    parser: 'texture',
  });
  texture.source.scaleMode = 'nearest';
  const spritesheet = new Spritesheet(texture, atlas.file as unknown as SpritesheetData);
  await spritesheet.parse();
  return { sheet: { textures: spritesheet.textures }, frames: new Set(Object.keys(atlas.file.frames)) };
}

export async function loadArt(packs: readonly PackSource[]): Promise<Art> {
  const catalogue = new Map<string, FurnitureKind>();
  const furniture = new Map<string, FurnitureArt>();
  const rigs = new Map<string, RigArt>();
  const problems: string[] = [];
  const seats: { desk: DeskArt | null; chair: SeatArt | null }[] = [];
  const logoSheets: Sheet[] = [];

  await Promise.all(
    packs.map(async (pack, order) => {
      const url = (path: string) => `${pack.base.replace(/\/+$/, '')}/${path}`;
      const say = (what: string, error: unknown) => {
        problems.push(`pack "${pack.id}": ${what}: ${error instanceof Error ? error.message : String(error)}`);
      };
      let manifest: PackManifest;
      try {
        const raw = await fetchJson(url('pack.json'));
        const found = schemaProblems(PackManifest, raw);
        if (found.length > 0) throw new Error(found.join('; '));
        manifest = raw as PackManifest;
      } catch (error) {
        say('pack.json', error);
        return;
      }

      const jobs: Promise<void>[] = [];
      const furnitureFile = manifest.furniture;
      if (furnitureFile) {
        jobs.push(
          (async () => {
            const raw = await fetchJson(url(furnitureFile));
            const atlasPath = (raw as { atlas?: unknown }).atlas;
            if (typeof atlasPath !== 'string') throw new Error('names no sprite sheet');
            const { sheet, frames } = await loadSheet(url, dirOf(furnitureFile) + atlasPath);
            const checked = checkFurniture(raw, frames);
            if (!checked.ok) throw new Error(checked.problems.join('; '));
            for (const [name, kind] of Object.entries(checked.file.kinds)) {
              const ref = refOf(name, pack.id);
              catalogue.set(ref, kind);
              furniture.set(ref, { kind, sheet });
            }
            seats[order] = {
              desk: checked.file.desk
                ? { layers: checked.file.desk.layers, sticker: checked.file.desk.sticker ?? null, sheet }
                : null,
              chair: checked.file.chair ? { layers: checked.file.chair.layers, sheet } : null,
            };
          })().catch((error) => say(furnitureFile, error)),
        );
      }
      const logosFile = manifest.logos;
      if (logosFile) {
        jobs.push(
          (async () => {
            const { sheet, frames } = await loadSheet(url, logosFile);
            const missing = checkLogos(frames);
            if (missing.length > 0) throw new Error(missing.join('; '));
            logoSheets[order] = sheet;
          })().catch((error) => say(logosFile, error)),
        );
      }
      for (const [name, file] of Object.entries(manifest.characters ?? {})) {
        jobs.push(
          (async () => {
            const raw = await fetchJson(url(file));
            const atlasPath = (raw as { atlas?: unknown }).atlas;
            if (typeof atlasPath !== 'string') throw new Error('names no sprite sheet');
            const { sheet, frames } = await loadSheet(url, dirOf(file) + atlasPath);
            const checked = checkRig(raw, frames);
            if (!checked.ok) throw new Error(checked.problems.join('; '));
            rigs.set(refOf(name, pack.id), { rig: new Rig(checked.file), sheet });
          })().catch((error) => say(file, error)),
        );
      }
      await Promise.all(jobs);
    }),
  );

  // The first pack in the list that has a desk (or a chair, or logos) provides it.
  const desk = seats.find((s) => s?.desk)?.desk ?? null;
  const chair = seats.find((s) => s?.chair)?.chair ?? null;
  const logos = logoSheets.find((s) => s) ?? null;
  return { catalogue, furniture, desk, chair, logos, rigs, problems };
}

/** The pictures a room's `image` props show, by their `src`: a pack's file or an uploaded picture's hash. */
export async function loadImages(
  srcs: Iterable<string>,
  url: (src: string) => string,
): Promise<{ images: Map<string, Texture>; problems: string[] }> {
  const images = new Map<string, Texture>();
  const problems: string[] = [];
  await Promise.all(
    [...new Set(srcs)].map(async (src) => {
      try {
        const texture = await Assets.load<Texture>({ src: url(src), format: 'png', parser: 'texture' });
        texture.source.scaleMode = 'nearest';
        images.set(src, texture);
      } catch {
        problems.push(`the picture ${src} could not be loaded`);
      }
    }),
  );
  return { images, problems };
}
