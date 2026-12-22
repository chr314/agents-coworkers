import type { FurnitureFile, FurnitureKind } from '@agents-coworkers/protocol';

/** Keyed "sofa" for the default pack's kinds, "<pack>/<kind>" for another's. */
export type Catalogue = ReadonlyMap<string, FurnitureKind>;

export const DEFAULT_PACK = 'default';

/** The one spelling of a reference to something in a pack: the default pack's things go without the pack's name. */
export function refOf(ref: string, pack = DEFAULT_PACK): string {
  const slash = ref.indexOf('/');
  const id = slash < 0 ? pack : ref.slice(0, slash);
  const name = slash < 0 ? ref : ref.slice(slash + 1);
  return id === DEFAULT_PACK ? name : `${id}/${name}`;
}

export function catalogueOf(packs: readonly { id: string; furniture: FurnitureFile }[]): Map<string, FurnitureKind> {
  const out = new Map<string, FurnitureKind>();
  for (const { id, furniture } of packs) {
    for (const [name, kind] of Object.entries(furniture.kinds)) out.set(refOf(name, id), kind);
  }
  return out;
}
