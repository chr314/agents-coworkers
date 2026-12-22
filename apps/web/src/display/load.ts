import {
  type Art,
  type LoadedRoom,
  loadArt,
  loadLines,
  loadRoom,
  loadRoomOrDefault,
  Room,
  type Setting,
  type Source,
} from '@agents-coworkers/engine';
import type { OfficeView } from '@agents-coworkers/protocol';
import { api } from '../api';

export const sourceOf = (office: Pick<OfficeView, 'slug'>): Source => ({
  packs: '/packs',
  office: `/api/offices/${office.slug}`,
});

/** Every pack on the server, since any room may use any of them. */
export async function loadAllArt(): Promise<Art> {
  const packs = await api.packs();
  return loadArt(packs.map((p) => ({ id: p.id, base: `/packs/${p.id}` })));
}

function settingFrom(loaded: LoadedRoom, base: Omit<Setting, 'room' | 'roomRef' | 'images'>): Setting {
  return { ...base, room: new Room(loaded.def, base.art.catalogue), roomRef: loaded.ref, images: loaded.images };
}

export async function loadSetting(
  office: Pick<OfficeView, 'slug' | 'settings'> & { id?: string },
  art: Art,
): Promise<{ setting: Setting; problems: string[] }> {
  const source = sourceOf(office);
  const s = office.settings;
  const [room, book] = await Promise.all([loadRoomOrDefault(s.room, source), loadLines(s.lines, source)]);
  const setting = settingFrom(room, {
    art,
    lines: book.lines,
    gags: s.gags,
    pace: s.pace,
    rig: s.rig,
    seed: office.id,
  });
  return { setting, problems: [...art.problems, ...room.problems, ...setting.room.problems, ...book.problems] };
}

/** A saved moment needs the room it was taken in, which may not be the one on show. */
export async function settingFor(office: OfficeView, live: Setting, ref: string): Promise<Setting | string> {
  if (ref === live.roomRef) return live;
  const other = await loadRoom(ref, sourceOf(office));
  if (!('def' in other)) return 'This moment was saved in a room this office no longer has';
  return settingFrom(other, live);
}
