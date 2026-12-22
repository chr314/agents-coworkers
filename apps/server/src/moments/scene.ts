import type { Scene } from '@agents-coworkers/protocol';
import { type lookOf, toLivePerson } from '../auth/store.ts';
import type { Ctx } from '../context.ts';
import { fail } from '../lib/errors.ts';
import { type OfficeRow, settingsOf } from '../offices/store.ts';
import { demoPerson } from '../sessions/demo.ts';

/** Shown for somebody whose account is gone, and stored for everybody. */
const SOMEBODY = { name: 'somebody', color: '#888888', look: null };

/**
 * The scene as it is stored. It comes from a member's browser, so what it says about people is not
 * taken from it: characters not in the office are left out, the others' status is the one the
 * server has, a line must be one of the office's own, and no name is kept, only whose character it is.
 */
export function sceneToKeep(ctx: Ctx, office: OfficeRow, scene: Scene): Scene {
  const { ref } = scene.room;
  if (ref.startsWith('@') ? !ctx.rooms.get(office.id, ref.slice(1)) : !ctx.packs.hasRoom(ref))
    fail(400, 'invalid', 'That moment is in a room this office does not have');
  const { lines } = settingsOf(office);
  const actors = scene.actors.flatMap((actor) => {
    const view = ctx.live.viewOf(office.id, actor.view.id);
    if (!view) return [];
    const say = actor.say && ctx.packs.hasLine(lines, actor.say.line) ? actor.say : null;
    return [{ ...actor, view: { ...view, ...SOMEBODY }, say }];
  });
  return { ...scene, actors };
}

/** The scene to show: everybody by the name and look they have now, or as somebody when they are gone. */
export function sceneToShow({ accounts }: Ctx, scene: Scene): Scene {
  const people = new Map<number, typeof SOMEBODY | { name: string; color: string; look: ReturnType<typeof lookOf> }>();
  const person = (id: number) => {
    let found = people.get(id);
    if (!found) {
      const account = id > 0 ? accounts.get(id) : null;
      const { name, color, look } = account ? toLivePerson(account) : (demoPerson(id) ?? SOMEBODY);
      people.set(id, (found = { name, color, look }));
    }
    return found;
  };
  return { ...scene, actors: scene.actors.map((a) => ({ ...a, view: { ...a.view, ...person(a.view.personId) } })) };
}
