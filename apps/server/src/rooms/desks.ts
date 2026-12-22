import type { DeskDef, RoomDef } from '@agents-coworkers/protocol';
import type { Ctx } from '../context.ts';
import { settingsOf } from '../offices/store.ts';

/** Of the room the office's displays show, which is the default one when its own does not load. */
export function desksOf(
  { offices, rooms, packs }: Pick<Ctx, 'offices' | 'rooms' | 'packs'>,
  officeId: string,
): readonly DeskDef[] {
  const office = offices.byId(officeId);
  const ref = office ? settingsOf(office).room : 'default/office';
  const own = ref.startsWith('@') ? (rooms.get(officeId, ref.slice(1))?.def as RoomDef | undefined) : packs.room(ref);
  return (own ?? packs.room('default/office'))?.desks ?? [];
}
