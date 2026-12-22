import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import {
  LinesFile,
  PackManifest,
  type PackSummary,
  parseRoom,
  problems,
  type RoomDef,
} from '@agents-coworkers/protocol';

export interface Pack {
  manifest: PackManifest;
  dir: string;
  summary: PackSummary;
  /** What the characters may say, by line pack. */
  lines: Map<string, ReadonlySet<string>>;
  rooms: Map<string, RoomDef>;
}

/** Room pictures and sprite sheets; anything bigger is not something a pack should hand out. */
const MAX_PACK_FILE = 4 * 1024 * 1024;
/** Packs are served to anyone, so only their data and pictures are: notes or sources left in the folder are not. */
const SERVED = /\.(json|png)$/i;

/** A pack that does not load is left out and the reason logged; it never stops the server from starting. */
export class Packs {
  private packs = new Map<string, Pack>();

  constructor(dirs: string[], log: (line: string) => void = console.warn) {
    for (const root of dirs) {
      if (!existsSync(root)) continue;
      for (const name of readdirSync(root).sort()) {
        const dir = join(root, name);
        if (!statSync(dir).isDirectory()) continue;
        if (!existsSync(join(dir, 'pack.json'))) {
          log(`pack ${dir} left out: it has no pack.json`);
          continue;
        }
        try {
          const pack = load(dir);
          if (this.packs.has(pack.manifest.id))
            throw new Error(`a pack called "${pack.manifest.id}" is already loaded`);
          this.packs.set(pack.manifest.id, pack);
        } catch (err) {
          log(`pack ${dir} left out: ${(err as Error).message}`);
        }
      }
    }
  }

  list(): PackSummary[] {
    // The default pack first: it is what an office starts with.
    return [...this.packs.values()]
      .map((p) => p.summary)
      .sort((a, b) => Number(b.id === 'default') - Number(a.id === 'default'));
  }

  hasRoom(ref: string): boolean {
    return this.room(ref) !== null;
  }

  room(ref: string): RoomDef | null {
    const [pack, room] = ref.split('/');
    return this.packs.get(pack ?? '')?.rooms.get(room ?? '') ?? null;
  }

  hasLines(ref: string): boolean {
    const [pack, lines] = ref.split('/');
    return this.packs.get(pack ?? '')?.manifest.lines?.[lines ?? ''] !== undefined;
  }

  /** Whether one of these line packs has the line, word for word. */
  hasLine(refs: readonly string[], line: string): boolean {
    return refs.some((ref) => {
      const [pack, lines] = ref.split('/');
      return (
        this.packs
          .get(pack ?? '')
          ?.lines.get(lines ?? '')
          ?.has(line) ?? false
      );
    });
  }

  hasRig(ref: string): boolean {
    const [pack, rig] = ref.includes('/') ? ref.split('/') : ['default', ref];
    return this.packs.get(pack ?? '')?.manifest.characters?.[rig ?? ''] !== undefined;
  }

  /** The file behind `/packs/<id>/<path>`, or null for anything outside the pack's folder. */
  file(id: string, path: string): string | null {
    const pack = this.packs.get(id);
    if (!pack) return null;
    const full = resolve(pack.dir, path);
    if (!SERVED.test(full)) return null;
    if (!full.startsWith(pack.dir + sep) || !existsSync(full)) return null;
    // A link inside a pack must not lead out of it.
    const real = realpathSync(full);
    if (!real.startsWith(realpathSync(pack.dir) + sep)) return null;
    const stat = statSync(real);
    return stat.isFile() && stat.size <= MAX_PACK_FILE ? real : null;
  }
}

function readJson(dir: string, file: string): unknown {
  return JSON.parse(readFileSync(join(dir, file), 'utf8'));
}

/** Of a `[level, text]` line; one that is not made like that is never said. */
const textOf = (line: unknown): string => (typeof line === 'string' ? line : '');

function load(dir: string): Pack {
  const raw = readJson(dir, 'pack.json');
  const found = problems(PackManifest, raw);
  if (found.length > 0) throw new Error(`pack.json: ${found.join('; ')}`);
  const manifest = raw as PackManifest;

  const defs = new Map<string, RoomDef>();
  const rooms = Object.entries(manifest.rooms ?? {}).map(([id, file]) => {
    const parsed = parseRoom(readJson(dir, file));
    if (!parsed.ok) throw new Error(`${file}: ${parsed.problems.join('; ')}`);
    defs.set(id, parsed.room);
    return { id, name: parsed.room.name };
  });
  const texts = new Map<string, ReadonlySet<string>>();
  const lines = Object.entries(manifest.lines ?? {}).map(([id, file]) => {
    const value = readJson(dir, file);
    const bad = problems(LinesFile, value);
    if (bad.length > 0) throw new Error(`${file}: ${bad.join('; ')}`);
    texts.set(
      id,
      new Set(
        Object.values((value as LinesFile).lines)
          .flat()
          .map(textOf),
      ),
    );
    return { id, name: (value as LinesFile).name };
  });
  for (const file of [manifest.furniture, manifest.logos, ...Object.values(manifest.characters ?? {})]) {
    if (file && !existsSync(join(dir, file))) throw new Error(`${file} is missing`);
  }

  return {
    manifest,
    dir: resolve(dir),
    lines: texts,
    rooms: defs,
    summary: {
      id: manifest.id,
      name: manifest.name,
      about: manifest.about ?? null,
      rooms,
      lines,
      characters: Object.keys(manifest.characters ?? {}),
    },
  };
}
