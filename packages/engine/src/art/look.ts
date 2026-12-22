import { LOOK_RANGE, type LookChoice } from '@agents-coworkers/protocol';
import { hashString } from '../sim/util';
import { refOf } from './catalogue';
import { hex } from './color';
import type { Rig } from './rig';

export interface CharacterLook {
  rig: string;
  hairStyle: number;
  accessory: string;
  /** The person's colour, which helpers and caps are painted in too. */
  shirt: number;
  colors: Record<string, number>;
}

/**
 * What the person picked is used as it is; anything they did not pick is worked out from the
 * session id, so it stays the same for as long as the session lives.
 */
export function makeLook(
  id: string,
  shirt: string,
  choice: LookChoice | null,
  defaultRig: string,
  rigs: ReadonlyMap<string, Rig>,
): CharacterLook {
  const h = hashString(id);
  const wanted = refOf(choice?.rig ?? defaultRig);
  const rig = rigs.has(wanted) ? wanted : rigs.has('human') ? 'human' : ([...rigs.keys()][0] ?? wanted);
  const index = {
    skin: choice ? choice.skin : h % LOOK_RANGE.skin,
    hair: choice ? choice.hair : (h >>> 4) % LOOK_RANGE.hair,
  };
  const shirtColor = hex(shirt);
  const colors: Record<string, number> = {};
  for (const [name, slot] of Object.entries(rigs.get(rig)?.file.slots ?? {})) {
    if (slot.from === 'shirt') {
      colors[name] = shirtColor;
      continue;
    }
    const palette = slot.palette ?? [];
    const i = slot.from === 'seed' ? h >>> (slot.shift ?? 0) : index[slot.from];
    colors[name] = palette.length > 0 ? hex(palette[i % palette.length]!) : 0xffffff;
  }
  return {
    rig,
    hairStyle: choice ? choice.hairStyle : (h >>> 9) % LOOK_RANGE.hairStyle,
    accessory: choice?.accessory ?? 'none',
    shirt: shirtColor,
    colors,
  };
}
