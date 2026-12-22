import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type FurnitureFile, parseRoom } from '@agents-coworkers/protocol';
import { type Catalogue, catalogueOf } from '../art/catalogue';
import { Room } from './room';

// For tests and tools that run outside a browser: the default pack straight from the repository.

export const DEFAULT_PACK_DIR = join(import.meta.dir, '../../../../packs/default');

const readJson = (path: string): unknown => JSON.parse(readFileSync(join(DEFAULT_PACK_DIR, path), 'utf8'));

let catalogue: Catalogue | undefined;

export function defaultCatalogue(): Catalogue {
  catalogue ??= catalogueOf([{ id: 'default', furniture: readJson('furniture/furniture.json') as FurnitureFile }]);
  return catalogue;
}

export function defaultRoomFile(id: string): unknown {
  return readJson(`rooms/${id}.json`);
}

export function defaultRoom(id: string): Room {
  const parsed = parseRoom(defaultRoomFile(id));
  if (!parsed.ok) throw new Error(`room ${id}: ${parsed.problems.join('; ')}`);
  return new Room(parsed.room, defaultCatalogue());
}
