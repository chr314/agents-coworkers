import type { Scene, ScenePlace, SceneSpot } from '@agents-coworkers/protocol';
import { fillLine } from '../lines/lines';
import type { Spot } from '../room/room';
import { Sim, type SimOptions } from './sim';
import type { Motion, Place } from './state';
import { ESC_MS } from './systems/slapstick';

const whole = (ms: number, max = 600_000) => Math.max(0, Math.min(max, Math.round(ms)));
const at = (n: number) => Math.round(n * 10) / 10;
const spot = (s: Spot): SceneSpot => ({ role: s.role, x: s.x, y: s.y });

function scenePlace(place: Place, now: number): ScenePlace {
  switch (place.kind) {
    case 'desk':
    case 'door':
      return { kind: place.kind };
    case 'board':
      return { kind: 'board', spot: spot(place.spot) };
    // A saved scene keeps no requests: the helper is simply standing there for a while.
    case 'visit':
      return { kind: 'break', spot: spot(place.spot), left: 600_000 };
    default:
      return { kind: place.kind, spot: spot(place.spot), left: whole(place.until - now) };
  }
}

/**
 * Everything needed to draw this instant again later, in a few kilobytes. What a person typed in
 * the chat is left out on purpose: a saved moment holds only the office's own lines, names and
 * coarse status.
 */
export function capture(sim: Sim): Scene {
  const clock = sim.clock();
  const now = sim.now();
  const cat = sim.cat.cat;
  const flyby = sim.flyby.current;
  return {
    v: 5,
    room: { ref: sim.roomRef, version: sim.room.version },
    now: Math.round(now),
    wall: sim.date().getTime(),
    frame: sim.frame % 1_000_000,
    blackoutLeft: whole(sim.blackout.until - clock),
    flyby: flyby ? { kind: flyby.kind, x: at(flyby.x) } : null,
    cat: cat
      ? {
          x: at(cat.x),
          y: at(cat.y),
          sitting: cat.phase === 'sit',
          desk: spot(cat.desk.spot),
          color: cat.color,
          frame: cat.frame % 1_000_000,
          dir: cat.dir,
        }
      : null,
    actors: [...sim.actors.values()].map((a) => {
      const escAge = a.escAt > 0 ? clock - a.escAt : -1;
      return {
        view: a.view,
        home: spot(a.home),
        place: scenePlace(a.place, now),
        motion: a.motion.kind === 'fallen' ? 'fallen' : a.moving ? a.motion.kind : 'still',
        fallenLeft: a.motion.kind === 'fallen' ? whole(a.motion.until - clock) : 0,
        x: at(a.x),
        y: at(a.y),
        facing: a.facing,
        frame: a.frame % 1_000_000,
        cups: Math.max(0, Math.min(5, a.cups)),
        moment: a.moment ? { kind: a.moment.kind, left: whole(a.moment.until - clock) } : null,
        escAge: escAge >= 0 && escAge < ESC_MS ? whole(escAge) : null,
        say:
          clock < a.sayUntil && a.sayLine !== null
            ? { ...a.sayLine, left: whole(a.sayUntil - clock), lift: whole(a.sayLift, 200) }
            : null,
      };
    }),
  };
}

/** `opts.room` must be the scene's room. */
export function replay(scene: Scene, opts: SimOptions): Sim {
  const sim = new Sim({ ...opts, roomRef: scene.room.ref });
  sim.freeze(scene.now, scene.wall);
  const clock = sim.clock();
  sim.setOnline(true);
  sim.frame = scene.frame;
  sim.blackout.until = clock + scene.blackoutLeft;
  if (scene.flyby) sim.flyby.restore(scene.flyby.kind, scene.flyby.x);

  for (const s of scene.actors) {
    const home = sim.room.resolveSpot(s.home);
    const a = sim.people.add(s.view, home, { x: s.x, y: s.y });
    const p = s.place;
    const place: Place =
      p.kind === 'desk'
        ? { kind: 'desk' }
        : p.kind === 'door'
          ? { kind: 'door', spot: sim.room.door }
          : p.kind === 'board'
            ? { kind: 'board', spot: sim.room.resolveSpot(p.spot) }
            : { kind: p.kind, spot: sim.room.resolveSpot(p.spot), until: scene.now + p.left };
    const to = sim.spotOf(a, place);
    const path = [{ x: to.x, y: to.y }];
    const motion: Motion =
      s.motion === 'still'
        ? { kind: 'still' }
        : s.motion === 'fallen'
          ? { kind: 'fallen', path, until: clock + s.fallenLeft }
          : { kind: s.motion, path };
    a.state = { place, motion };
    a.facing = s.facing;
    a.frame = s.frame;
    a.cups = s.cups;
    a.turn = s.view.turnStartedAt;
    a.moment = s.moment ? { kind: s.moment.kind, until: clock + Math.max(1, s.moment.left) } : null;
    if (s.escAge !== null) {
      a.escAt = clock - s.escAge;
      a.escHit = true;
    }
    if (s.say) {
      const { line, other } = s.say;
      const about = scene.actors.find((o) => o.view.personId === other)?.view.name ?? 'somebody';
      a.sayText = fillLine(line, s.view.name, about);
      a.sayLine = { line, other };
      a.sayUntil = clock + Math.max(1, s.say.left);
      a.sayLift = s.say.lift;
    }
  }

  if (scene.cat) {
    const c = scene.cat;
    const seat = sim.room.resolveSpot(c.desk);
    const desk = sim.desks.find((d) => d.spot === seat) ?? sim.desks[0];
    if (desk) {
      sim.cat.restore({
        x: c.x,
        y: c.y,
        path: [],
        phase: c.sitting ? 'sit' : 'in',
        desk,
        until: 0,
        color: c.color,
        frame: c.frame,
        dir: c.dir,
      });
    }
  }
  sim.tick();
  return sim;
}
