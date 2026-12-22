import { type PackManifest, parseRoom, ROOM_REF, type RoomDef } from '@agents-coworkers/protocol';
import { Assets, type Texture } from 'pixi.js';
import { LineBook, type LinePack, parseLinePack } from './lines/lines';

// Nothing here stops the display: what cannot be used is skipped, a default takes its place, and
// the reason comes back to be shown on screen.

export interface Source {
  /** Where packs are served: "/packs". */
  packs: string;
  /** The office's API, for its own rooms and pictures: "/api/offices/<slug>". */
  office: string | null;
}

export interface LoadedRoom {
  def: RoomDef;
  ref: string;
  /** Pictures for the room's image props, by `src`. */
  images: Map<string, Texture>;
}

const manifests = new Map<string, Promise<PackManifest>>();

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { cache: 'no-cache', credentials: 'same-origin' });
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  return res.json();
}

const why = (error: unknown) => (error instanceof Error ? error.message : 'could not be loaded');

export function manifest(source: Source, pack: string): Promise<PackManifest> {
  let found = manifests.get(pack);
  if (!found) {
    found = fetchJson(`${source.packs}/${pack}/pack.json`) as Promise<PackManifest>;
    found.catch(() => manifests.delete(pack));
    manifests.set(pack, found);
  }
  return found;
}

export const packFile = (source: Source, pack: string, file: string) => `${source.packs}/${pack}/${file}`;

async function loadTexture(src: string): Promise<Texture> {
  const texture = await Assets.load<Texture>({ src, format: 'png', parser: 'texture' });
  texture.source.scaleMode = 'nearest';
  return texture;
}

/** One room by its ref ("default/office" or "@<id>"), or why it cannot be had. */
export async function loadRoom(ref: string, source: Source): Promise<LoadedRoom | { problems: string[] }> {
  // It becomes part of an address, and may come from a saved moment.
  if (!new RegExp(ROOM_REF).test(ref)) return { problems: [`room "${ref}": that is not a room`] };
  let raw: unknown;
  let pictureUrl: (src: string) => string;
  try {
    if (ref.startsWith('@')) {
      if (!source.office) return { problems: [`room "${ref}": only an office has rooms of its own`] };
      raw = await fetchJson(`${source.office}/rooms/${ref.slice(1)}`);
      pictureUrl = (src) => `${source.office}/assets/${src}.png`;
    } else {
      const [pack = '', name = ''] = ref.split('/');
      const file = (await manifest(source, pack)).rooms?.[name];
      if (!file) return { problems: [`room "${ref}": the pack has no such room`] };
      raw = await fetchJson(packFile(source, pack, file));
      const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '';
      pictureUrl = (src) => packFile(source, pack, `${dir}${src}`);
    }
  } catch (error) {
    return { problems: [`room "${ref}": ${why(error)}`] };
  }
  const parsed = parseRoom(raw);
  if (!parsed.ok) return { problems: parsed.problems.map((p) => `room "${ref}": ${p}`) };

  const images = new Map<string, Texture>();
  const problems: string[] = [];
  for (const prop of parsed.room.props) {
    if (!prop.src || images.has(prop.src)) continue;
    try {
      images.set(prop.src, await loadTexture(pictureUrl(prop.src)));
    } catch {
      problems.push(`room "${ref}": the picture ${prop.src.slice(0, 16)} could not be loaded`);
    }
  }
  if (problems.length > 0) return { problems };
  return { def: parsed.room, ref, images };
}

export async function loadRoomOrDefault(ref: string, source: Source): Promise<LoadedRoom & { problems: string[] }> {
  const wanted = await loadRoom(ref, source);
  if ('def' in wanted) return { ...wanted, problems: [] };
  const fallback = await loadRoom('default/office', source);
  if (!('def' in fallback)) throw new Error([...wanted.problems, ...fallback.problems].join('; '));
  return { ...fallback, problems: wanted.problems };
}

/** Refs like "default/clean", mixed into one book. */
export async function loadLines(
  refs: readonly string[],
  source: Source,
): Promise<{ lines: LineBook; problems: string[] }> {
  const packs: LinePack[] = [];
  const problems: string[] = [];
  for (const ref of refs) {
    const [pack = '', name = ''] = ref.split('/');
    try {
      const file = (await manifest(source, pack)).lines?.[name];
      if (!file) throw new Error('the pack has no such lines');
      const parsed = parseLinePack(await fetchJson(packFile(source, pack, file)), ref);
      for (const p of parsed.problems) console.warn(`lines "${ref}": ${p}`);
      if (Object.keys(parsed.pack.lines).length === 0) problems.push(`lines "${ref}": no usable lines in it`);
      else packs.push(parsed.pack);
    } catch (error) {
      problems.push(`lines "${ref}": ${why(error)}`);
    }
  }
  return { lines: new LineBook(packs), problems };
}
