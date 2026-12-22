import { describe, expect, test } from 'bun:test';
import { type AgentView, parseScene } from '@agents-coworkers/protocol';
import { capture, replay } from './capture';
import { POSE_FALLBACK, POSES, resolvePose } from './pose';
import { rollFor, SharedTimer } from './shared';
import type { Sim } from './sim';
import { ALL_GAGS, agent, builtInLines, builtInRoom, NO_GAGS, office, START } from './testing';

describe('people', () => {
  test('whoever is there when the display connects is at their own desk, by column', () => {
    const { sim, clock, run } = office();
    sim.apply({ t: 'snapshot', now: clock.now(), agents: [agent('a', 1), agent('b', 2), agent('a2', 1)] });
    run(300);
    const [a, b, a2] = ['a', 'b', 'a2'].map((id) => sim.actors.get(id)!);
    expect(a!.home.role).toBe('seat');
    expect(a!.x).toBe(a!.home.x);
    // Two sessions of one person share a column; another person sits in the next one.
    expect(a2!.home.x).toBe(a!.home.x);
    expect(a2!.home.y).not.toBe(a!.home.y);
    expect(b!.home.x).not.toBe(a!.home.x);
    expect(a!.draw.pose.pose).toBe('sit');
    expect(a!.draw.pose.seated).toBe(true);
  });

  test('a new session walks in from the door, round the furniture, and sits down', () => {
    const { sim, clock, run } = office();
    // Busy, so it stays at the desk once it gets there instead of wandering off for a coffee.
    const busy = { state: 'working', activity: 'edit', turnStartedAt: clock.now() } as const;
    sim.apply({ t: 'agent', now: clock.now(), agent: agent('a', 3, busy) });
    const a = sim.actors.get('a')!;
    expect({ x: a.x, y: a.y }).toEqual({ x: sim.room.door.x, y: sim.room.door.y });
    expect(a.moving).toBe(true);
    // Every leg of the way is straight across or straight up and down.
    let from = { x: a.x, y: a.y };
    for (const p of a.path) {
      expect(p.x === from.x || p.y === from.y).toBe(true);
      from = p;
    }
    run(500);
    expect(a.draw.pose.pose).toBe('walk');
    run(20_000);
    expect(a.moving).toBe(false);
    expect({ x: a.x, y: a.y }).toEqual({ x: a.home.x, y: a.home.y });
  });

  test('status sets the pose and the bubble', () => {
    const { sim, clock, run } = office();
    const now = clock.now();
    sim.apply({ t: 'snapshot', now, agents: [agent('a', 1)] });
    const a = sim.actors.get('a')!;
    const set = (patch: Parameters<typeof agent>[2]) => {
      sim.apply({ t: 'agent', now: clock.now(), agent: agent('a', 1, { since: clock.now(), ...patch }) });
      run(300);
      return a.draw;
    };
    expect(set({ state: 'working', activity: 'edit', turnStartedAt: now })).toMatchObject({ icon: 'edit' });
    expect(a.draw.pose.pose).toBe('type');
    expect(set({ state: 'working', activity: 'read', turnStartedAt: now }).pose.pose).toBe('read');
    expect(set({ state: 'blocked', turnStartedAt: now })).toMatchObject({ icon: 'excl' });
    expect(a.draw.pose.pose).toBe('raise');
    expect(set({ state: 'asking' })).toMatchObject({ icon: 'question' });
    expect(set({ state: 'thinking', turnStartedAt: now, mode: 'yolo' }).pose.shades).toBe(true);
    expect(set({ state: 'working', activity: 'shell', turnStartedAt: now, failStreak: 3 }).pose.dunce).toBe(true);
  });

  test('planning happens at the whiteboard', () => {
    const { sim, clock, run } = office();
    sim.apply({ t: 'snapshot', now: clock.now(), agents: [agent('a', 1)] });
    sim.apply({
      t: 'agent',
      now: clock.now(),
      agent: agent('a', 1, { state: 'thinking', mode: 'plan', turnStartedAt: clock.now(), since: clock.now() }),
    });
    run(15_000);
    const a = sim.actors.get('a')!;
    expect(a.dest.role).toBe('board');
    expect(a.moving).toBe(false);
    expect(a.draw.pose.facing).toBe('up');
  });

  test('a session that ends walks out of the door and is gone', () => {
    const { sim, clock, run } = office();
    sim.apply({ t: 'snapshot', now: clock.now(), agents: [agent('a', 1)] });
    sim.apply({ t: 'gone', now: clock.now(), id: 'a' });
    run(500);
    expect(sim.actors.get('a')!.leaving).toBe(true);
    run(30_000);
    expect(sim.actors.has('a')).toBe(false);
    expect(sim.desks.every((d) => d.owner === null)).toBe(true);
  });

  test('when every desk is taken the rest stand at the back', () => {
    const { sim, clock } = office();
    const agents = Array.from({ length: sim.desks.length + 2 }, (_, i) => agent(`s${i}`, 1 + (i % 6)));
    sim.apply({ t: 'snapshot', now: clock.now(), agents });
    const homes = [...sim.actors.values()].map((a) => a.home);
    expect(homes.filter((h) => h.role === 'seat').length).toBe(sim.desks.length);
    expect(homes.filter((h) => h.role === 'overflow').length).toBe(2);
    expect(new Set(homes).size).toBe(homes.length);
  });

  test('an idle agent takes a break somewhere the room offers, and comes back', () => {
    const { sim, clock, run } = office({ seed: 7 });
    sim.apply({ t: 'snapshot', now: clock.now(), agents: [agent('a', 1, { since: clock.now() })] });
    const a = sim.actors.get('a')!;
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) {
      run(1000);
      seen.add(a.dest.role);
    }
    expect(seen.has('seat')).toBe(true);
    expect([...seen].some((r) => ['coffee', 'play', 'lounge', 'window', 'board'].includes(r))).toBe(true);
  });
});

describe('several displays of one office', () => {
  const FRAMES = [16, 33];
  /** Two displays with their own chance and frame rate; the second opens `later`. Both hear the same messages. */
  function pair(later: number, gags = NO_GAGS) {
    const now = START;
    const views = new Map(
      [1, 2, 3, 1, 4, 5].map((p, i) => [`s${i}`, agent(`s${i}`, p, { since: now - i * 1000, seat: i })]),
    );
    const shows = [office({ gags, seed: 9, chance: 1 }), office({ gags, seed: 9, chance: 2 })];
    let time = now;
    const snapshot = (i: number) =>
      shows[i]!.sim.apply({ t: 'snapshot', now: time, agents: [...views.values()].map((v) => ({ ...v })) });
    snapshot(0);
    const run = (ms: number, each: () => void = () => {}) => {
      for (let done = 0; done < ms; done += 528) {
        shows.forEach(({ sim, clock }, i) => {
          for (let t = 0; t < 528; t += FRAMES[i]!) {
            clock.advance(FRAMES[i]!);
            if (i === 0 || time >= now + later) sim.update(FRAMES[i]!);
          }
        });
        if (time < now + later && time + 528 >= now + later) {
          time += 528;
          snapshot(1);
        } else time += 528;
        each();
      }
    };
    const change = (id: string, patch: Partial<AgentView>) => {
      const v = { ...views.get(id)!, since: time, ...patch };
      views.set(id, v);
      for (const { sim } of shows) sim.apply({ t: 'agent', now: time, agent: { ...v } });
    };
    return { sims: [shows[0]!.sim, shows[1]!.sim] as const, run, change };
  }
  const spots = (sim: Sim) =>
    Object.fromEntries([...sim.actors.values()].map((a) => [a.view.id, `${a.dest.role} ${a.dest.x},${a.dest.y}`]));

  test('one opened later has everybody at the same desk, and on the same break in the same place', () => {
    const { sims, run } = pair(100_000);
    run(100_500);
    let same = 0;
    let total = 0;
    let breaks = 0;
    run(300_000, () => {
      const [a, b] = [spots(sims[0]), spots(sims[1])];
      for (const id of Object.keys(a)) {
        total++;
        if (a[id] === b[id]) same++;
        if (!a[id]!.startsWith('seat')) breaks++;
      }
    });
    expect(breaks).toBeGreaterThan(total / 10);
    expect(same / total).toBeGreaterThan(0.99);
    for (const [id, a] of sims[0].actors) expect(sims[1].actors.get(id)!.home).toEqual(a.home);
  });

  test('the cat, the lights, the sky and most of the talk come at the same time', () => {
    const { sims, run, change } = pair(60_000, ALL_GAGS);
    run(61_000);
    const seen: Record<string, [number, number]> = {};
    const note = (what: string, on: (s: Sim) => boolean) => {
      const [a, b] = sims.map(on);
      const n = (seen[what] ??= [0, 0]);
      if (a || b) n[1]++;
      if (a && b) n[0]++;
    };
    let steps = 0;
    run(40 * 60_000, () => {
      // Work comes and goes, so nobody sleeps through it.
      const id = `s${steps++ % 6}`;
      if (steps % 90 < 6) change(id, { state: 'idle', activity: null, turnStartedAt: null });
      else if (steps % 90 === 60) change(id, { state: 'working', activity: 'edit' });
      note('cat', (s) => s.cat.cat !== null);
      note('blackout', (s) => s.blackout.dark);
      note('flyby', (s) => s.flyby.current !== null);
      note('strike', (s) => [...s.actors.values()].some((a) => a.striking));
      for (const who of sims[0].actors.keys()) {
        const said = sims.map((s) => {
          const a = s.actors.get(who)!;
          return a.draw.talking ? a.sayText : null;
        });
        const n = (seen.talk ??= [0, 0]);
        if (said[0] || said[1]) n[1]++;
        if (said[0] && said[0] === said[1]) n[0]++;
      }
    });
    for (const [what, [both, either]] of Object.entries(seen)) {
      expect([what, either > 0]).toEqual([what, true]);
      expect([what, both / either > (what === 'talk' ? 0.6 : 0.85)]).toEqual([what, true]);
    }
    // 40 simulated minutes take seconds of real ones: too near the default 5 s on a slow CI machine.
  }, 30_000);

  test('another office has its own', () => {
    const at = (seed: number) => {
      const { sim, clock, run } = office({ seed });
      sim.apply({ t: 'snapshot', now: clock.now(), agents: [1, 2, 3, 4].map((p) => agent(`s${p}`, p)) });
      const out: string[] = [];
      for (let i = 0; i < 100; i++) {
        run(1000);
        out.push(JSON.stringify(spots(sim)));
      }
      return out;
    };
    expect(at(1)).not.toEqual(at(2));
    expect(at(1)).toEqual(at(1));
  });

  test('a new seat from the server is moved to, also when its last owner is still on the way out', () => {
    const { sim, clock, run } = office();
    sim.apply({ t: 'snapshot', now: clock.now(), agents: [agent('a', 1, { seat: 0 })] });
    sim.apply({ t: 'gone', now: clock.now(), id: 'a' });
    sim.apply({ t: 'agent', now: clock.now(), agent: agent('b', 1, { seat: 0 }) });
    run(30_000);
    const b = sim.actors.get('b')!;
    expect(sim.actors.has('a')).toBe(false);
    expect(sim.desks[0]!.owner).toBe(b);
    const busy = { state: 'working', activity: 'edit', turnStartedAt: clock.now() } as const;
    sim.apply({ t: 'agent', now: clock.now(), agent: agent('b', 1, { ...busy, seat: 3 }) });
    run(20_000);
    expect({ x: b.x, y: b.y }).toEqual({ x: sim.desks[3]!.spot.x, y: sim.desks[3]!.spot.y });
    expect(sim.desks.map((d) => d.owner).filter((o) => o !== null)).toEqual([b]);
  });
});

describe('a timer all displays share', () => {
  test('comes due at the same moments whenever it was first asked, and lets what it missed go by', () => {
    const roll = rollFor('x');
    const run = (from: number, to: number, step: number) => {
      const timer = new SharedTimer(roll, 'cat', 60_000);
      const out: number[] = [];
      for (let t = from; t < to; t += step) {
        const due = timer.due(t);
        if (due !== null) out.push(due);
      }
      return out;
    };
    const all = run(START, START + 3_600_000, 110);
    expect(all.length).toBeGreaterThan(55);
    const half = START + 1_800_000;
    expect(run(half, START + 3_600_000, 70)).toEqual(all.filter((t) => t > half));
    const timer = new SharedTimer(roll, 'cat', 60_000);
    timer.due(START);
    expect(timer.due(START + 3_600_000)).toBeNull();
    // The clock of a display that was ahead is put right: nothing is skipped.
    timer.due(START);
    expect(timer.due(all[0]!)).toBe(all[0]!);
  });
});

describe('what people do from the chat', () => {
  test('a tomato flies, lands, and stays on the face for a while', () => {
    const { sim, clock, run } = office({ gags: ALL_GAGS });
    sim.apply({ t: 'snapshot', now: clock.now(), agents: [agent('a', 1), agent('b', 2)] });
    run(300);
    sim.apply({ t: 'act', now: clock.now(), personId: 1, targetId: 2, action: 'tomato' });
    expect(sim.throws.flying.length).toBe(1);
    run(200);
    expect(sim.actors.get('a')!.draw.pose.pose).toBe('point');
    run(2500);
    expect(sim.throws.flying.length).toBe(0);
    expect(sim.actors.get('b')!.draw.splat).toBe(true);
    run(10_000);
    expect(sim.actors.get('b')!.draw.splat).toBe(false);
  });

  test('somebody with several characters is hit on the one that was picked', () => {
    const { sim, clock, run } = office({ gags: ALL_GAGS });
    const mine = ['b', 'c', 'd'].map((id) => agent(id, 2));
    sim.apply({ t: 'snapshot', now: clock.now(), agents: [agent('a', 1), ...mine] });
    run(300);
    sim.apply({ t: 'act', now: clock.now(), personId: 1, targetId: 2, agentId: 'c', action: 'tomato' });
    run(2700);
    expect(['b', 'c', 'd'].filter((id) => sim.actors.get(id)!.draw.splat)).toEqual(['c']);
    // Gone from this display meanwhile: another of theirs will do.
    sim.apply({ t: 'act', now: clock.now(), personId: 1, targetId: 2, agentId: 'zz', action: 'paper' });
    expect(sim.throws.flying[0]!.to.view.personId).toBe(2);
  });

  test('your own agent is hit by another of yours, or from the door when it is the only one', () => {
    const { sim, clock, run } = office({ gags: ALL_GAGS });
    sim.apply({ t: 'snapshot', now: clock.now(), agents: [agent('a', 1), agent('b', 2)] });
    run(300);
    const hit = (agentId: string) => {
      sim.apply({ t: 'act', now: clock.now(), personId: 1, targetId: 1, agentId, action: 'tomato' });
      return sim.throws.flying.at(-1)!;
    };
    const { door } = sim.room;
    const alone = hit('a');
    expect(alone).toMatchObject({ fromX: door.x, fromY: door.y - 18 });
    expect(alone.by?.view.id).toBe('a');
    run(2500);
    expect(sim.actors.get('a')!.draw.splat).toBe(true);

    sim.apply({ t: 'agent', now: clock.now(), agent: agent('a2', 1, { joinedAt: clock.now() }) });
    run(300);
    expect(hit('a2').by?.view.id).toBe('a');
  });

  test('what a person types is said by their character, but never saved in a moment', () => {
    const { sim, clock, run } = office();
    sim.apply({ t: 'snapshot', now: clock.now(), agents: [agent('a', 1)] });
    sim.apply({ t: 'chat', now: clock.now(), personId: 1, text: 'lunch?' });
    run(300);
    const a = sim.actors.get('a')!;
    expect(a.draw.talking).toBe(true);
    expect(a.sayText).toBe('lunch?');
    expect(capture(sim).actors[0]!.say).toBeNull();
  });

  test('the cat can be sent to a desk', () => {
    const { sim, clock, run } = office();
    sim.apply({ t: 'snapshot', now: clock.now(), agents: [agent('a', 1), agent('b', 2)] });
    sim.apply({ t: 'act', now: clock.now(), personId: 1, targetId: 2, action: 'cat' });
    expect(sim.cat.cat?.phase).toBe('in');
    run(8000);
    expect(sim.cat.cat?.phase).toBe('sit');
    expect(sim.deskAt(sim.actors.get('b')!.home)?.catOn).toBe(true);
  });
});

describe('requests', () => {
  const busy = { state: 'working', activity: 'edit', turnStartedAt: 0 } as const;

  test('an open request is a sign over the asker; whoever takes a help request walks over, then back', () => {
    const { sim, clock, run } = office({ gags: ALL_GAGS });
    const now = clock.now();
    sim.apply({ t: 'snapshot', now, agents: [agent('a', 1, busy), agent('b', 2, busy)] });
    run(300);
    const [a, b] = ['a', 'b'].map((id) => sim.actors.get(id)!);
    const shown = { id: 7, kind: 'help', personId: 1, takenBy: null, startsAt: null } as const;
    sim.apply({ t: 'requests', now: clock.now(), requests: [shown], solved: [] });
    run(300);
    expect(a!.draw.icon).toBe('hand');
    expect(b!.draw.icon).toBe('edit');

    sim.apply({
      t: 'requests',
      now: clock.now(),
      requests: [{ ...shown, takenBy: 2, startsAt: clock.now() }],
      solved: [],
    });
    run(300);
    expect(a!.draw.icon).toBe('edit');
    expect(b!.place.kind).toBe('visit');
    expect(b!.draw.talking).toBe(true);
    run(20_000);
    expect(b!.moving).toBe(false);
    expect(Math.abs(b!.x - a!.home.x)).toBeLessThanOrEqual(24);
    expect(Math.abs(b!.y - a!.home.y)).toBeLessThanOrEqual(16);
    // A saved moment keeps the helper standing there, and nothing of the request.
    expect(capture(sim).actors.find((x) => x.view.id === 'b')!.place.kind).toBe('break');

    sim.apply({ t: 'requests', now: clock.now(), requests: [], solved: [7] });
    run(300);
    expect(a!.moment?.kind).toBe('relief');
    expect(b!.place.kind).toBe('desk');
    run(20_000);
    expect({ x: b!.x, y: b!.y }).toEqual({ x: b!.home.x, y: b!.home.y });
  });

  test('a visit waits for its time, and a review or a question sends nobody anywhere', () => {
    const { sim, clock, run } = office();
    sim.apply({ t: 'snapshot', now: clock.now(), agents: [agent('a', 1, busy), agent('b', 2, busy)] });
    const later = { id: 1, kind: 'help', personId: 1, takenBy: 2, startsAt: clock.now() + 60_000 } as const;
    const review = { id: 2, kind: 'review', personId: 2, takenBy: 1, startsAt: clock.now() } as const;
    sim.apply({ t: 'requests', now: clock.now(), requests: [later, review], solved: [] });
    run(30_000);
    expect(sim.actors.get('a')!.place.kind).toBe('desk');
    expect(sim.actors.get('b')!.place.kind).toBe('desk');
    run(31_000);
    expect(sim.actors.get('b')!.place.kind).toBe('visit');
    expect(sim.actors.get('a')!.place.kind).toBe('desk');
  });
});

describe('gags', () => {
  test('with every gag off nobody says anything and nothing unscheduled happens', () => {
    const { sim, clock, run } = office();
    sim.apply({ t: 'snapshot', now: clock.now(), agents: [agent('a', 1), agent('b', 2), agent('c', 3)] });
    for (let i = 0; i < 60; i++) {
      run(30_000);
      for (const a of sim.actors.values()) a.view = { ...a.view, since: clock.now() };
      expect([...sim.actors.values()].some((a) => a.draw.talking)).toBe(false);
      expect(sim.cat.cat).toBeNull();
      expect(sim.flyby.current).toBeNull();
      expect(sim.blackout.dark).toBe(false);
    }
  });

  test('with them on, the office talks and things turn up', () => {
    const { sim, clock, run } = office({ gags: ALL_GAGS, seed: 3 });
    sim.apply({ t: 'snapshot', now: clock.now(), agents: [agent('a', 1), agent('b', 2), agent('c', 3)] });
    let talked = false;
    let cat = false;
    let flyby = false;
    for (let i = 0; i < 1500 && !(talked && cat && flyby); i++) {
      run(1000);
      for (const a of sim.actors.values()) a.view = { ...a.view, since: clock.now() };
      talked ||= [...sim.actors.values()].some((a) => a.draw.talking);
      cat ||= sim.cat.cat !== null;
      flyby ||= sim.flyby.current !== null;
    }
    expect({ talked, cat, flyby }).toEqual({ talked: true, cat: true, flyby: true });
  });

  test('a strike needs two idle agents and somewhere to picket', () => {
    const { sim, clock, run } = office({ gags: ALL_GAGS });
    sim.apply({ t: 'snapshot', now: clock.now(), agents: [agent('a', 1, { since: clock.now() })] });
    sim.debug('strike');
    expect([...sim.actors.values()].some((a) => a.striking)).toBe(false);
    sim.apply({ t: 'agent', now: clock.now(), agent: agent('b', 2, { since: clock.now() }) });
    sim.debug('strike');
    expect([...sim.actors.values()].filter((a) => a.striking).length).toBe(2);
    run(15_000);
    expect(sim.actors.get('a')!.dest.role).toBe('picket');
    expect(sim.actors.get('a')!.draw.pose.pose).toBe('picket');
  });
});

describe('saved moments', () => {
  const busyOffice = (room: string) => {
    const o = office({ room, gags: ALL_GAGS, seed: 5 });
    const now = o.clock.now();
    o.sim.apply({
      t: 'snapshot',
      now,
      agents: [
        agent('a', 1, { state: 'working', activity: 'edit', turnStartedAt: now, toolCount: 50 }),
        agent('b', 2, { since: now }),
        agent('c', 3, { state: 'blocked', turnStartedAt: now, since: now }),
      ],
    });
    o.sim.apply({ t: 'agent', now, agent: agent('d', 4) });
    o.sim.debug('cat');
    o.run(4000);
    return o;
  };

  for (const room of ['office', 'loft']) {
    test(`a moment from the ${room} passes the check and comes back as it was`, () => {
      const { sim } = busyOffice(room);
      const scene = capture(sim);
      expect(scene.room).toEqual({ ref: `default/${room}`, version: 1 });
      // It is what the server would accept, after a trip through JSON.
      const stored = parseScene(JSON.parse(JSON.stringify(scene)));
      expect(stored).not.toBeNull();

      const again = replay(stored!, {
        room: builtInRoom(room),
        lines: builtInLines('clean', 'cheeky'),
        gags: ALL_GAGS,
        pace: 1,
      });
      expect(again.actors.size).toBe(sim.actors.size);
      for (const [id, was] of sim.actors) {
        const is = again.actors.get(id)!;
        expect(Math.abs(is.x - was.x)).toBeLessThanOrEqual(0.05);
        expect(Math.abs(is.y - was.y)).toBeLessThanOrEqual(0.05);
        expect(is.home).toEqual(was.home);
        expect(is.draw.pose.pose).toBe(was.draw.pose.pose);
        expect(is.draw.icon).toBe(was.draw.icon);
      }
      expect(again.cat.cat?.x).toBeCloseTo(sim.cat.cat!.x, 0);
      // Time stands still in it: nobody moves on.
      const before = JSON.stringify([...again.actors.values()].map((a) => [a.x, a.y]));
      for (let i = 0; i < 50; i++) again.update(110);
      expect(JSON.stringify([...again.actors.values()].map((a) => [a.x, a.y]))).toBe(before);
      expect(again.live).toBe(false);
    });
  }

  test('the same seed gives the same office', () => {
    const one = JSON.stringify(capture(busyOffice('office').sim));
    const two = JSON.stringify(capture(busyOffice('office').sim));
    expect(one).toBe(two);
  });
});

describe('poses a rig does not have', () => {
  test('every pose falls back to stand in the end', () => {
    for (const pose of POSES) {
      let p: (typeof POSES)[number] | null = pose;
      for (let hops = 0; p !== null && p !== 'stand'; hops++) {
        expect(hops).toBeLessThan(POSES.length);
        p = POSE_FALLBACK[p];
      }
      expect(p).toBe('stand');
    }
  });

  test('a rig that knows a few poses borrows the nearest one', () => {
    const known = new Set(['stand', 'sit', 'raise'] as const);
    expect(resolvePose('type', known)).toBe('sit');
    expect(resolvePose('picket', known)).toBe('raise');
    expect(resolvePose('zap', known)).toBe('stand');
    expect(resolvePose('sit', known)).toBe('sit');
  });
});
