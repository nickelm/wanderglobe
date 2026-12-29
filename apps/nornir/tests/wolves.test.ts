/**
 * The wolves (WP-2.127, P-048 section 6, D-708) on synthetic ground: proving grounds of each
 * test's own pieces. Rest and wander round the den; aggro by distance, day and night, and line of
 * sight; the howl and the pack's assist; the chase's speed and Hamstring cut's slow; the bite and
 * the pack spread round its target; the refuges (a ledge, a 40° ramp, the pool) where the chase
 * ends and the wolves circle, then give up; flee under 20% and the return; the leash and reset;
 * death and removal; a fight replayed from its seed; the scripted fights against packs of two and
 * four; the jättevarg (WP-2.161), a pack's leader: its howl for the pack, its holding back, its
 * bite, that it never flees and that its fall routs the pack; and the cost of twelve wolves.
 */
import { describe, expect, it } from 'vitest';
import { Combat } from '../src/game/combat';
import { JATTEVARG, LEADER, Wolves, WOLVES } from '../src/game/wolves';
import type { Wolf, WolfPack } from '../src/game/wolves';
import { arena, DEG, DT, fightBack, scriptedFight, testLayout } from './wolvesArena';

const HALF_PI = Math.PI / 2;

/** A wolf by id, still in the fight. */
function wolf(a: ReturnType<typeof arena>, id: string): Wolf {
  const w = a.wolves.find(id);
  if (!w) throw new Error(`no ${id}`);
  return w;
}

describe('wolves: rest and wander', () => {
  it('rest round the den: one sits, one sniffs within 6 m, one roams within 30 m', () => {
    const a = arena(testLayout());
    a.place(0, -100, 0);
    const pack = a.spawn(0, 40, 3);
    const start = pack.wolves.map((w) => a.at(w));
    let far = 0;
    let sniffFar = 0;
    let roamed = 0;
    a.run(40, () => {
      for (const w of pack.wolves) {
        const p = a.at(w);
        const r = Math.hypot(p.x, p.y - 40);
        far = Math.max(far, r);
        if (w.activity === 'sniff') sniffFar = Math.max(sniffFar, r);
        if (w.activity === 'roam')
          roamed = Math.max(roamed, Math.hypot(p.x - start[2].x, p.y - start[2].y));
      }
    });
    expect(pack.wolves.map((w) => w.activity)).toEqual(['sit', 'sniff', 'roam']);
    expect(pack.wolves.every((w) => w.state === 'rest')).toBe(true);
    const sat = a.at(pack.wolves[0]);
    expect(Math.hypot(sat.x - start[0].x, sat.y - start[0].y)).toBeLessThan(0.05);
    expect(sniffFar).toBeLessThan(WOLVES.rest.sniffRadius + 4.5);
    expect(roamed).toBeGreaterThan(5);
    expect(far).toBeLessThan(WOLVES.pack.home + 1);
    expect(a.wolfEvents.filter((e) => e.type === 'howl')).toHaveLength(0);
  });
});

describe('wolves: aggro, the howl and the assist', () => {
  /** Walks the player north toward a pack resting at (0, 40) from (0, 10); the howl's range. */
  const approach = (night: boolean) => {
    const a = arena(testLayout());
    a.wolves.night = night;
    a.place(0, 10, 0);
    const pack = a.spawn(0, 40, 2);
    let howlAt: number | null = null;
    a.runUntil(
      30,
      () => howlAt !== null,
      () => {
        a.pc.input.forward = 1;
        a.pc.input.run = false;
        const h = a.wolfEvents.find((e) => e.type === 'howl');
        if (h && howlAt === null) {
          const w = wolf(a, h.id);
          howlAt = w.fighter.feet.distanceTo(a.player.feet);
        }
      },
    );
    return { a, pack, howlAt: howlAt as number | null };
  };

  it('see the player at 18 m by day, howl for 1 s, and the pack runs at once', () => {
    const { a, pack, howlAt } = approach(false);
    expect(howlAt).not.toBeNull();
    expect(howlAt!).toBeLessThanOrEqual(18);
    expect(howlAt!).toBeGreaterThan(17.5);
    const howl = a.wolfEvents.find((e) => e.type === 'howl')!;
    const howler = wolf(a, howl.id);
    const other = pack.wolves.find((w) => w !== howler)!;
    expect(howler.state).toBe('howl');
    // The assist: the other wolf chases from the howl's moment.
    expect(other.state).toBe('chase');
    expect(other.fighter.target).toBe('player');
    a.stand();
    a.run(0.9);
    expect(howler.state).toBe('howl');
    a.run(0.15);
    expect(howler.state).toBe('chase');
  });

  it('see it at 26 m after sunset', () => {
    const { howlAt } = approach(true);
    expect(howlAt!).toBeLessThanOrEqual(26);
    expect(howlAt!).toBeGreaterThan(25.5);
  });

  it('do not see through a wall', () => {
    // A 3 m wall between the player and the den; the player stands 12 m off.
    const a = arena(
      testLayout([{ kind: 'box', x: 0, y: 34, heading: HALF_PI, length: 1, width: 14, height: 3 }]),
    );
    a.place(0, 28, 0);
    a.spawn(0, 42, 2);
    a.run(10);
    expect(a.wolfEvents.filter((e) => e.type === 'howl')).toHaveLength(0);
    expect(a.wolves.all.every((w) => w.state === 'rest')).toBe(true);
  });

  it('bring only the pack within 25 m of the howler', () => {
    const a = arena(testLayout());
    a.place(0, 16, 0);
    const pack = a.spawn(0, 30, 3);
    // The third wolf lies up 45 m beyond the others, out of the howl's reach and the player's sight range.
    const far = pack.wolves[2];
    far.activity = 'sit';
    far.controller.place(a.ground.direction(0, 75), 0);
    a.runUntil(5, () => a.wolfEvents.some((e) => e.type === 'howl'));
    a.run(0.1);
    expect(pack.wolves.filter((w) => w.fighting)).toHaveLength(2);
    expect(far.state).toBe('rest');
    expect(far.fighter.target).toBeNull();
  });

  it('turn on a player that strikes a resting wolf', () => {
    const a = arena(testLayout());
    a.place(0, -60, 0);
    const pack = a.spawn(0, 40, 2);
    a.run(0.5);
    a.wolves.observe([
      {
        type: 'hit',
        time: a.combat.time,
        id: 'player',
        target: pack.wolves[1].id,
        ability: 'auto',
        amount: 10,
        health: 60,
      },
    ]);
    expect(pack.wolves[1].state).toBe('howl');
    expect(pack.wolves[0].state).toBe('chase');
    expect(pack.wolves[1].fighter.target).toBe('player');
  });
});

describe('wolves: chase, bite and spread', () => {
  it('chase at 11 m/s and catch a running player', () => {
    const a = arena(testLayout());
    a.place(0, 0, 180);
    const pack = a.spawn(0, 16, 2);
    a.runUntil(3, () => pack.wolves.some((w) => w.fighting));
    let top = 0;
    const caught = a.runUntil(
      15,
      () => a.events.some((e) => e.type === 'hit' && e.target === 'player'),
      () => {
        a.runToward(180);
        for (const w of pack.wolves) top = Math.max(top, w.speed);
      },
    );
    expect(top).toBeGreaterThan(10.8);
    expect(top).toBeLessThanOrEqual(11.01);
    // From about 16 m and the second of the howl (9 m more), closing at 2 m/s: 13 s at most.
    expect(caught).toBeGreaterThan(5);
    expect(caught).toBeLessThan(13.5);
  });

  it('bite every 1.8 s for 27 to 39 after a 0.5 s wind-up, within 1 m', () => {
    const a = arena(testLayout());
    a.place(0, 0, 0);
    a.spawn(0, 12, 2);
    a.run(12);
    const bites = a.events.filter((e) => e.type === 'hit' && e.target === 'player');
    expect(bites.length).toBeGreaterThan(6);
    for (const b of bites) if (b.type === 'hit') expect(b.amount).toBeGreaterThanOrEqual(27);
    for (const b of bites) if (b.type === 'hit') expect(b.amount).toBeLessThanOrEqual(39);
    const one = bites.filter((b) => b.id === bites[0].id).map((b) => b.time);
    for (let i = 1; i < one.length; i++) expect(one[i] - one[i - 1]).toBeCloseTo(1.8, 1);
    const w = a.events.find((e) => e.type === 'windup' && e.id === bites[0].id);
    expect(w && w.type === 'windup' ? w.duration : 0).toBe(0.5);
    // Between the bodies' surfaces, within the bite's reach.
    const biter = wolf(a, bites[0].id);
    expect(a.combat.distance(biter.fighter, a.player)).toBeLessThanOrEqual(WOLVES.bite.reach);
  });

  it('spread a pack of four round its target rather than stacking', () => {
    const a = arena(testLayout());
    a.place(0, 0, 0);
    const pack = a.spawn(0, 14, 4);
    const t = a.runUntil(15, () =>
      pack.wolves.every((w) => a.combat.distance(w.fighter, a.player) <= WOLVES.bite.reach),
    );
    expect(t).toBeLessThan(10);
    a.run(1);
    const p = a.at();
    const bearings = pack.wolves
      .map((w) => {
        const q = a.at(w);
        return Math.atan2(q.x - p.x, q.y - p.y);
      })
      .sort((x, y) => x - y);
    let least = Infinity;
    for (let i = 0; i < 4; i++) {
      let gap = bearings[(i + 1) % 4] - bearings[i];
      if (gap <= 0) gap += 2 * Math.PI;
      least = Math.min(least, gap);
    }
    expect(least).toBeGreaterThan(60 * DEG);
    // All four bite.
    const biters = new Set(
      a.events.filter((e) => e.type === 'hit' && e.target === 'player').map((e) => e.id),
    );
    expect(biters.size).toBe(4);
  });

  it('are slowed to half speed by Hamstring cut, for 8 s', () => {
    const a = arena(testLayout());
    a.place(0, 0, 0);
    const pack = a.spawn(0, 12, 2);
    const w = pack.wolves[0];
    // Wait for the wolf in reach, then cut it.
    a.runUntil(8, () => a.combat.distance(a.player, w.fighter) < 3);
    const p = a.at();
    const q = a.at(w);
    a.pc.heading = Math.atan2(q.x - p.x, q.y - p.y);
    a.stepOnce();
    a.combat.select('player', w.id);
    expect(a.combat.use('player', 'hamstring')).toBe(true);
    // A blow after it would end the slow (D-1386).
    a.combat.clear('player');
    a.runUntil(1, () => a.events.some((e) => e.type === 'slow'));
    expect(w.fighter.speedFactor(a.combat.time)).toBe(0.5);
    // The player runs; the slowed wolf follows at no more than half its speed.
    let slowTop = 0;
    a.run(4, () => {
      a.runToward(180);
      slowTop = Math.max(slowTop, w.speed);
    });
    expect(slowTop).toBeLessThanOrEqual(WOLVES.speed.chase * 0.5 + 0.01);
    expect(slowTop).toBeGreaterThan(4.5);
    // After 8 s the slow ends, and the wolf runs it down again at full speed.
    a.run(4.5, () => a.runToward(180));
    expect(w.fighter.speedFactor(a.combat.time)).toBe(1);
    let top = 0;
    a.run(3, () => {
      a.runToward(180);
      top = Math.max(top, w.speed);
    });
    expect(top).toBeGreaterThan(WOLVES.speed.chase * 0.5 + 0.5);
  });
});

describe('wolves: refuges', () => {
  it('stop at a 3 m ledge they cannot climb, circle below, and give up', () => {
    // A 3 m ledge facing north, its ramp up the south side; the den north of it.
    const a = arena(
      testLayout([
        {
          kind: 'ledge',
          x: 0,
          y: 20,
          heading: 0,
          size: 6,
          height: 3,
          rampWidth: 3,
          rampAngle: 0.5236,
        },
      ]),
    );
    a.place(0, 21.5, 0);
    expect(a.feetOver()).toBeCloseTo(3, 3);
    const pack = a.spawn(0, 34, 3);
    let highest = 0;
    let heldSeen = false;
    const tGone = a.runUntil(
      60,
      () => pack.wolves.every((w) => w.state === 'return' || w.state === 'rest') && heldSeen,
      () => {
        for (const w of pack.wolves) {
          highest = Math.max(highest, a.feetOver(w));
          if (w.state === 'held') heldSeen = true;
        }
      },
    );
    expect(a.wolfEvents.some((e) => e.type === 'howl')).toBe(true);
    expect(heldSeen).toBe(true);
    expect(highest).toBeLessThan(0.3);
    expect(a.events.filter((e) => e.type === 'hit' && e.target === 'player')).toHaveLength(0);
    expect(a.player.health).toBe(a.player.spec.health);
    // The pack gave up after its held time and went home.
    expect(tGone).toBeLessThan(60);
    expect(a.wolfEvents.some((e) => e.type === 'state' && e.state === 'return')).toBe(true);
  });

  it('circle at the standoff below the ledge while held', () => {
    const a = arena(
      testLayout([
        {
          kind: 'ledge',
          x: 0,
          y: 20,
          heading: 0,
          size: 6,
          height: 3,
          rampWidth: 3,
          rampAngle: 0.5236,
        },
      ]),
    );
    a.place(0, 21.5, 0);
    const pack = a.spawn(0, 34, 2);
    a.runUntil(20, () => pack.wolves.some((w) => w.state === 'held'));
    const held = pack.wolves.find((w) => w.state === 'held')!;
    const p0 = a.at(held);
    a.run(2);
    const p1 = a.at(held);
    const me = a.at();
    expect(Math.hypot(p1.x - p0.x, p1.y - p0.y)).toBeGreaterThan(1);
    expect(Math.hypot(p1.x - me.x, p1.y - me.y)).toBeGreaterThan(3);
  });

  it('stop at the foot of a 40° ramp', () => {
    // A 40° ramp rising 4 m toward the south; the player on its top, the den north of its foot.
    const a = arena(
      testLayout([
        { kind: 'ramp', x: 0, y: 20, heading: Math.PI, width: 6, rise: 4, angle: 40 * DEG, top: 4 },
      ]),
    );
    a.place(0, 13, 0);
    expect(a.feetOver()).toBeCloseTo(4, 3);
    const pack = a.spawn(0, 32, 2);
    let highest = 0;
    a.run(15, () => {
      for (const w of pack.wolves) highest = Math.max(highest, a.feetOver(w));
    });
    expect(a.wolfEvents.some((e) => e.type === 'howl')).toBe(true);
    expect(highest).toBeLessThan(0.5);
    expect(a.events.filter((e) => e.type === 'hit' && e.target === 'player')).toHaveLength(0);
  });

  it('climb a 30° ramp to the player', () => {
    const a = arena(
      testLayout([
        { kind: 'ramp', x: 0, y: 20, heading: Math.PI, width: 6, rise: 4, angle: 30 * DEG, top: 4 },
      ]),
    );
    a.place(0, 11.5, 0);
    expect(a.feetOver()).toBeCloseTo(4, 3);
    a.spawn(0, 30, 2);
    a.run(12);
    expect(
      a.events.filter((e) => e.type === 'hit' && e.target === 'player').length,
    ).toBeGreaterThan(0);
  });

  it("stop at the pool's wade line and do not swim", () => {
    // A pool 2 m deep, its beach shelving toward the den in the north.
    const a = arena(
      testLayout([
        { kind: 'pool', x: 0, y: 10, heading: Math.PI, length: 20, width: 10, depth: 2, beach: 8 },
      ]),
    );
    a.place(0, 15, 0);
    const pc = a.pc;
    pc.step(DT);
    expect(pc.swimming).toBe(true);
    expect(pc.waterDepth).toBeCloseTo(1.25, 2);
    const pack = a.spawn(0, 30, 3);
    let deepest = 0;
    let heldSeen = false;
    a.run(15, () => {
      for (const w of pack.wolves) {
        deepest = Math.max(deepest, w.controller.last.depth);
        if (w.state === 'held') heldSeen = true;
      }
    });
    expect(a.wolfEvents.some((e) => e.type === 'howl')).toBe(true);
    expect(heldSeen).toBe(true);
    expect(deepest).toBeLessThanOrEqual(WOLVES.body.wade + 1e-6);
    expect(a.events.filter((e) => e.type === 'hit' && e.target === 'player')).toHaveLength(0);
  });
});

describe('wolves: what stands on the ground', () => {
  it('keep a wolf body off a trunk, and tell the records which wolves to follow', () => {
    const followed = new Set<unknown>();
    const trunk = { x: 0, y: 8, r: 0.5 };
    const a = arena(
      testLayout([{ kind: 'trunk', x: trunk.x, y: trunk.y, radius: trunk.r, height: 6 }]),
      { obstacles: true, followed },
    );
    a.place(0, 0, 0);
    const pack = a.spawn(0, 16, 2);
    expect([...followed]).toEqual(pack.wolves.map((w) => w.controller.body));
    let nearest = Infinity;
    a.runUntil(
      15,
      () => a.events.some((e) => e.type === 'hit' && e.target === 'player'),
      () => {
        for (const w of pack.wolves) {
          const p = a.at(w);
          nearest = Math.min(nearest, Math.hypot(p.x - trunk.x, p.y - trunk.y));
        }
      },
    );
    // Round it and at the player, never nearer than the two radii.
    expect(a.events.some((e) => e.type === 'hit' && e.target === 'player')).toBe(true);
    expect(nearest).toBeGreaterThan(trunk.r + WOLVES.radius - 0.02);
    a.wolves.clear();
    expect(followed.size).toBe(0);
  });
});

describe('wolves: flee, leash and death', () => {
  it('flee under 20% toward the den and come back after 20 s while the pack fights', () => {
    const a = arena(testLayout());
    a.place(0, 0, 0);
    const pack = a.spawn(0, 14, 2);
    const [w, other] = pack.wolves;
    a.runUntil(5, () => w.state === 'chase');
    a.combat.hurt(w.id, 171, 'player');
    a.run(0.02);
    expect(w.state).toBe('flee');
    expect(w.fighter.target).toBeNull();
    const fledAt = a.combat.time;
    const d0 = Math.hypot(a.at(w).x, a.at(w).y - 14);
    a.run(3);
    expect(Math.hypot(a.at(w).x, a.at(w).y - 14)).toBeLessThan(Math.max(3.5, d0));
    expect(other.fighting).toBe(true);
    a.runUntil(25, () => w.state !== 'flee');
    expect(a.combat.time - fledAt).toBeCloseTo(WOLVES.flee.for, 1);
    expect(w.state).toBe('chase');
    expect(w.fighter.target).toBe('player');
  });

  it('go home after fleeing when the pack no longer fights', () => {
    const a = arena(testLayout());
    a.place(0, 0, 0);
    const pack = a.spawn(0, 14, 2);
    const [w, other] = pack.wolves;
    a.runUntil(5, () => w.state === 'chase');
    a.combat.hurt(w.id, 171, 'player');
    a.combat.hurt(other.id, 210, 'player');
    a.run(0.02);
    expect(w.state).toBe('flee');
    a.runUntil(25, () => w.state !== 'flee');
    expect(w.state).toBe('return');
    a.runUntil(15, () => w.state === 'rest');
    expect(w.state).toBe('rest');
    expect(w.fighter.health).toBe(WOLVES.health);
  });

  it('leash at 150 m from the chase start, go home ignoring the player, and rest at full health', () => {
    const a = arena(testLayout([], 300), { run: 14 });
    a.place(0, 0, 180);
    const pack = a.spawn(0, 16, 2);
    a.runUntil(3, () => pack.wolves.some((w) => w.fighting));
    const start = a.at(pack.wolves.find((w) => w.state === 'howl')!);
    a.combat.hurt(pack.wolves[0].id, 20, 'player');
    let leashAt: { x: number; y: number } | null = null;
    a.runUntil(
      30,
      () => leashAt !== null,
      () => {
        a.runToward(180);
        const r = pack.wolves.find((w) => w.state === 'return');
        if (r) leashAt = a.at(r);
      },
    );
    expect(leashAt).not.toBeNull();
    const dist = Math.hypot(leashAt!.x - start.x, leashAt!.y - start.y);
    expect(dist).toBeGreaterThan(149);
    expect(dist).toBeLessThan(152);
    expect(pack.wolves.every((w) => w.state === 'return')).toBe(true);
    expect(pack.wolves.every((w) => w.fighter.target === null)).toBe(true);
    // The player turns and follows them home: they ignore it on the way.
    const howls = a.wolfEvents.filter((e) => e.type === 'howl').length;
    a.runUntil(
      40,
      () => pack.wolves.every((w) => w.state === 'rest'),
      () => a.stand(),
    );
    expect(pack.wolves.every((w) => w.state === 'rest')).toBe(true);
    expect(pack.wolves[0].fighter.health).toBe(WOLVES.health);
    expect(a.wolfEvents.filter((e) => e.type === 'howl').length).toBe(howls);
  });

  it('go home when the player falls', () => {
    const a = arena(testLayout());
    a.place(0, 0, 0);
    const pack = a.spawn(0, 12, 4);
    a.runUntil(60, () => a.player.dead);
    expect(a.player.dead).toBe(true);
    a.run(0.1);
    expect(pack.wolves.every((w) => w.state === 'return')).toBe(true);
  });

  it('die, and leave the fight 3 s later, clearing the selection', () => {
    const a = arena(testLayout());
    a.place(0, 0, 0);
    const pack = a.spawn(0, 14, 2);
    const w = pack.wolves[0];
    a.runUntil(5, () => w.fighting);
    a.combat.select('player', w.id);
    a.combat.hurt(w.id, 210, 'player');
    a.run(0.02);
    expect(w.state).toBe('dead');
    a.run(2.85);
    expect(a.combat.fighters.has(w.id)).toBe(true);
    expect(a.player.target).toBe(w.id);
    a.run(0.2);
    expect(a.combat.fighters.has(w.id)).toBe(false);
    expect(a.player.target).toBeNull();
    expect(a.events.some((e) => e.type === 'target' && e.id === 'player' && e.how === 'gone')).toBe(
      true,
    );
    expect(a.wolfEvents.some((e) => e.type === 'gone' && e.id === w.id)).toBe(true);
  });
});

describe('wolves: determinism and the fights', () => {
  const trace = (attempt: number) => {
    const a = arena(testLayout(), { seed: 1983, attempt });
    a.place(0, 0, 0);
    a.spawn(0, 16, 3);
    a.run(30, fightBack(a));
    return JSON.stringify({
      events: a.events,
      wolves: a.wolfEvents,
      at: a.wolves.all.map((w) => [a.at(w), w.state, w.fighter.health]),
    });
  };

  it('replay a fight from its seed and attempt', () => {
    const one = trace(1);
    expect(trace(1)).toBe(one);
    expect(trace(2)).not.toBe(one);
  });

  it('make a pack of two a fair fight and a pack of four a dangerous one', () => {
    const rows = (n: number) => Array.from({ length: 6 }, (_, i) => scriptedFight(n, 1983, i + 1));
    const two = rows(2);
    const four = rows(4);
    const show = (n: number, r: ReturnType<typeof rows>) =>
      `pack of ${n}: ` +
      r
        .map(
          (x) =>
            `${x.won ? 'won' : 'lost'} ${x.time.toFixed(1)} s, lowest ${Math.round(x.lowest)}, ${x.killed} killed, ${x.fled} fled`,
        )
        .join(' | ');
    console.info(show(2, two));
    console.info(show(4, four));
    const mean = (r: ReturnType<typeof rows>) => r.reduce((s, x) => s + x.lowest, 0) / r.length;
    // Two: always won, the player never under half its health.
    expect(two.every((x) => x.won)).toBe(true);
    expect(two.every((x) => x.lowest > 100)).toBe(true);
    // Four: far costlier.
    expect(mean(four)).toBeLessThan(mean(two) - 50);
  });
});

describe("wolves: the combat rules' additions", () => {
  it("measure a wolf's bite by its own reach, and remove a fighter cleanly", () => {
    const combat = new Combat({ seed: 1, attempt: 1 });
    const ground = arena(testLayout()).ground;
    combat.add(combat.playerSpec());
    const wolves = new Wolves({ combat, ground, radius: ground.radius, seed: 1, attempt: 1 });
    const pack = wolves.spawn(ground.direction(0, 0), 2);
    const w = pack.wolves[0];
    combat.pose('player', ground.point(0, 0, 0), 0);
    // 1.2 m between the surfaces: out of a bite's reach, inside the player's.
    const at = ground.point(0, 0.35 + 0.4 + 1.2, 0);
    combat.pose(w.id, at, Math.PI);
    combat.engage(w.id, 'player');
    combat.select('player', w.id);
    expect(combat.swingState(w.id)).toBe('range');
    combat.pose('player', ground.point(0, 0, 0), 0);
    expect(combat.swingState('player')).toBe('swinging');
    combat.remove(w.id);
    expect(combat.fighters.has(w.id)).toBe(false);
    expect(combat.get('player').target).toBeNull();
  });
});

describe('wolves: the jättevarg', () => {
  /** The player at the center, standing and not fighting back; a pack of `n` under a leader 16 m north. */
  const led = (n = 2, attempt = 1) => {
    const a = arena(testLayout(), { seed: 1983, attempt });
    a.place(0, 0, 0);
    const pack = a.spawn(0, 16, n, { leader: true });
    return { a, pack, lead: pack.leader! };
  };
  /** How far a wolf is from the player over the ground (m). */
  const off = (a: ReturnType<typeof arena>, w: Wolf) => {
    const p = a.at();
    const q = a.at(w);
    return Math.hypot(q.x - p.x, q.y - p.y);
  };
  /** The pack's wolves, the leader apart. */
  const others = (pack: WolfPack) => pack.wolves.filter((w) => !w.leader);
  const stateEvents = (a: ReturnType<typeof arena>, id: string) =>
    a.wolfEvents.flatMap((e) => (e.type === 'state' && e.id === id ? [e.state] : []));

  it('is one above its pack, named Jättevarg, with its own body and health, sitting at the den', () => {
    const { a, pack, lead } = led(3);
    expect(pack.size).toBe(3);
    expect(pack.wolves).toHaveLength(4);
    expect(pack.wolves[3]).toBe(lead);
    expect(pack.wolves.map((w) => w.leader)).toEqual([false, false, false, true]);
    expect(lead.id).toBe('wolf-0-lead');
    expect(lead.fighter.name).toBe('Jättevarg');
    expect(others(pack).every((w) => w.fighter.name === 'Varg')).toBe(true);
    expect(lead.fighter.spec.health).toBe(660);
    expect(lead.fighter.health).toBe(660);
    expect(lead.fighter.spec.radius).toBe(0.7);
    expect(lead.fighter.spec.height).toBe(1.5);
    expect(lead.n).toBe(JATTEVARG);
    expect(others(pack).every((w) => w.n === WOLVES)).toBe(true);
    expect(a.combat.fighters.size).toBe(1 + 4);
    // At the den itself, sitting.
    expect(lead.activity).toBe('sit');
    expect(Math.hypot(a.at(lead).x, a.at(lead).y - 16)).toBeLessThan(0.01);
    // The page's reset puts the pack back with its leader.
    a.wolves.reset();
    expect(a.wolves.packs).toHaveLength(1);
    expect(a.wolves.packs[0].wolves).toHaveLength(4);
    expect(a.wolves.packs[0].leader?.fighter.name).toBe('Jättevarg');
  });

  it('comes back with its pack on the reset when all have fallen and gone, not after a clear', () => {
    const { a, pack } = led(3);
    expect(a.wolves.led).toBe(true);
    for (const w of pack.wolves) a.combat.hurt(w.id, 9999);
    a.run(WOLVES.gone + 1);
    expect(a.wolves.packs).toHaveLength(0);
    expect(a.wolves.led).toBe(true);
    // Twice: what the reset puts back is kept for the next one, and put back once.
    for (let i = 0; i < 2; i++) {
      a.wolves.reset();
      expect(a.wolves.packs.map((p) => [p.size, p.leader !== null])).toEqual([[3, true]]);
      expect(a.wolves.all.every((w) => w.alive && w.state === 'rest')).toBe(true);
      expect(Math.abs(a.at(a.wolves.packs[0].leader!).y - 16)).toBeLessThan(0.01);
      expect(a.combat.fighters.size).toBe(1 + 4);
    }
    a.wolves.clear();
    a.wolves.reset();
    expect(a.wolves.all).toHaveLength(0);
    expect(a.wolves.led).toBe(false);
  });

  it('leaves the wolves of its pack the numbers they drew without it', () => {
    const start = (leader: boolean) => {
      const a = arena(testLayout(), { seed: 1983, attempt: 1 });
      a.place(0, -100, 0);
      const pack = a.spawn(0, 16, 3, { leader });
      const r = (v: number) => Math.round(v * 1000) / 1000;
      const row = () =>
        others(pack).map((w) => [
          r(a.at(w).x),
          r(a.at(w).y),
          r(w.controller.heading),
          r(w.pauseUntil),
        ]);
      const spawned = row();
      // Half a minute of sniffing and roaming, out of the player's sight.
      a.run(30);
      return { spawned, later: row() };
    };
    const without = start(false);
    // What a pack of three drew before the leader's fork existed (WP-2.127's code, read off it).
    expect(without.spawned).toEqual([
      [0.951, 18.741, 0.951, 2.966],
      [1.86, 13.953, 2.205, 4.77],
      [-2.727, 13.89, 2.656, 2.004],
    ]);
    expect(without.later.map((w) => w.slice(0, 2))).toEqual([
      [0.951, 18.741],
      [-0.395, 16.402],
      [12.277, 18.68],
    ]);
    expect(start(true)).toEqual(without);
  });

  it('howls for the pack whichever wolf saw the player, and the whole pack joins', () => {
    // The den 24 m from the player, beyond a wolf's sight by day; one wolf lies nearer and sees
    // it, another lies 35 m beyond the den, out of a wolf's howl.
    const a = arena(testLayout());
    a.place(0, 16, 0);
    const pack = a.spawn(0, 40, 3, { leader: true });
    const lead = pack.leader!;
    const [near, , far] = pack.wolves;
    for (const w of others(pack)) w.activity = 'sit';
    near.controller.place(a.ground.direction(0, 30), 0);
    far.controller.place(a.ground.direction(0, 75), 0);
    a.runUntil(2, () => a.wolfEvents.some((e) => e.type === 'howl'));
    const howls = a.wolfEvents.filter((e) => e.type === 'howl');
    expect(howls).toHaveLength(1);
    expect(howls[0].id).toBe(lead.id);
    expect(lead.state).toBe('howl');
    expect(lead.fighter.target).toBe('player');
    // Every wolf runs at once: the one that saw, and the one a wolf's howl would not reach.
    expect(off(a, far) - off(a, near)).toBeGreaterThan(WOLVES.pack.assist);
    expect(others(pack).map((w) => w.state)).toEqual(['chase', 'chase', 'chase']);
    expect(others(pack).every((w) => w.fighter.target === 'player')).toBe(true);
    // It howls for 1.6 s, standing where it sat, and then holds back.
    const sat = a.at(lead);
    a.run(1.5);
    expect(lead.state).toBe('howl');
    expect(Math.hypot(a.at(lead).x - sat.x, a.at(lead).y - sat.y)).toBeLessThan(0.05);
    a.run(0.15);
    expect(lead.state).toBe('hold');
    expect(a.wolfEvents.filter((e) => e.type === 'howl')).toHaveLength(1);
  });

  it('holds back 7 m off while its pack fights, and joins after 6 s', () => {
    const { a, pack, lead } = led(2);
    a.runUntil(5, () => lead.state === 'hold');
    expect(lead.state).toBe('hold');
    const from = a.combat.time;
    // It walks up and circles; it counts as hunting the player (the save's rule) throughout.
    let nearest = Infinity;
    let fighting = true;
    a.run(3, () => {
      fighting &&= lead.fighting;
    });
    const p0 = a.at(lead);
    a.run(LEADER.hold.for - 3 - 0.1, () => {
      nearest = Math.min(nearest, off(a, lead));
      fighting &&= lead.fighting;
    });
    const p1 = a.at(lead);
    expect(lead.state).toBe('hold');
    expect(fighting).toBe(true);
    expect(nearest).toBeGreaterThan(LEADER.hold.standoff - 1);
    expect(off(a, lead)).toBeLessThan(LEADER.hold.standoff + 1);
    expect(Math.hypot(p1.x - p0.x, p1.y - p0.y)).toBeGreaterThan(2);
    // Its wolves fought meanwhile; it did not.
    const bites = a.events.filter((e) => e.type === 'hit' && e.target === 'player');
    expect(new Set(bites.map((e) => e.id))).toEqual(new Set(others(pack).map((w) => w.id)));
    expect(a.events.some((e) => e.type === 'windup' && e.id === lead.id)).toBe(false);
    // After 6 s it comes in and bites.
    a.run(0.2);
    expect(lead.state).toBe('chase');
    expect(a.combat.time - from).toBeLessThan(LEADER.hold.for + 0.15);
    const bit = a.runUntil(4, () =>
      a.events.some((e) => e.type === 'hit' && e.id === lead.id && e.target === 'player'),
    );
    expect(bit).toBeLessThan(3);
  });

  it('joins at once when a wolf of its pack falls', () => {
    const { a, pack, lead } = led(2);
    a.runUntil(5, () => lead.state === 'hold');
    a.run(1);
    expect(lead.state).toBe('hold');
    a.combat.hurt(pack.wolves[0].id, WOLVES.health, 'player');
    a.run(0.03);
    expect(pack.wolves[0].state).toBe('dead');
    expect(pack.fallen).toBe(1);
    expect(lead.state).toBe('chase');
    expect(lead.fighter.target).toBe('player');
  });

  it('holds back no longer once it is struck itself', () => {
    const { a, lead } = led(2);
    a.runUntil(5, () => lead.state === 'hold');
    a.run(0.5);
    a.wolves.observe([
      {
        type: 'hit',
        time: a.combat.time,
        id: 'player',
        target: lead.id,
        ability: 'auto',
        amount: 20,
        health: 200,
      },
    ]);
    expect(lead.state).toBe('chase');
  });

  it('does not hold back when no wolf of its pack fights', () => {
    const { a, pack, lead } = led(2);
    // Its wolves fall before the player is seen: it howls and comes itself.
    a.place(0, -100, 0);
    for (const w of others(pack)) a.combat.hurt(w.id, WOLVES.health, null);
    a.run(0.1);
    a.place(0, 0, 0);
    a.runUntil(5, () => lead.state === 'chase');
    expect(stateEvents(a, lead.id)).toEqual(['howl', 'chase']);
  });

  it('bites every 2.4 s for 54 to 72 after a 0.7 s wind-up, within 1.6 m, at 10 m/s on the way', () => {
    const { a, pack, lead } = led(2);
    a.runUntil(3, () => lead.state === 'howl');
    for (const w of others(pack)) a.combat.hurt(w.id, WOLVES.health, 'player');
    let top = 0;
    a.run(16, () => {
      top = Math.max(top, lead.speed);
    });
    expect(top).toBeGreaterThan(9.8);
    expect(top).toBeLessThanOrEqual(10.01);
    const bites = a.events.filter((e) => e.type === 'hit' && e.target === 'player');
    expect(bites.length).toBeGreaterThanOrEqual(5);
    expect(bites.every((b) => b.id === lead.id)).toBe(true);
    for (const b of bites) if (b.type === 'hit') expect(b.amount).toBeGreaterThanOrEqual(54);
    for (const b of bites) if (b.type === 'hit') expect(b.amount).toBeLessThanOrEqual(72);
    const times = bites.map((b) => b.time);
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeCloseTo(2.4, 1);
    const w = a.events.find((e) => e.type === 'windup' && e.id === lead.id);
    expect(w && w.type === 'windup' ? w.duration : 0).toBe(0.7);
    // Between the bodies' surfaces: within its reach, and farther off than a varg stands.
    const gap = a.combat.distance(lead.fighter, a.player);
    expect(gap).toBeLessThanOrEqual(JATTEVARG.bite.reach);
    expect(gap).toBeGreaterThan(WOLVES.bite.reach * 0.6);
  });

  it('never flees', () => {
    const { a, pack, lead } = led(2);
    a.runUntil(5, () => lead.state === 'hold');
    a.combat.hurt(pack.wolves[0].id, WOLVES.health, 'player');
    a.runUntil(3, () => a.combat.distance(lead.fighter, a.player) <= JATTEVARG.bite.reach);
    // A tenth of its health left, where a varg under a fifth would run.
    a.combat.hurt(lead.id, 594, 'player');
    expect(lead.fighter.health).toBe(66);
    a.run(4, () => {
      // Out of the fight's regeneration's way: the health stays low.
      if (!lead.fighter.dead) lead.fighter.health = Math.min(lead.fighter.health, 66);
    });
    expect(lead.state).toBe('chase');
    expect(lead.fighter.target).toBe('player');
    expect(stateEvents(a, lead.id)).not.toContain('flee');
    expect(
      a.events.some((e) => e.type === 'hit' && e.id === lead.id && e.time > a.combat.time - 3),
    ).toBe(true);
  });

  it('routs its pack when it falls: the living wolves run from the player and go home', () => {
    const { a, pack, lead } = led(3);
    a.runUntil(5, () => lead.state === 'hold');
    a.run(2);
    const wolves = others(pack);
    expect(wolves.every((w) => w.state === 'chase')).toBe(true);
    // One was already running for its den, under a fifth of its health.
    a.combat.hurt(wolves[2].id, 171, 'player');
    a.run(0.5);
    expect(wolves[2].state).toBe('flee');
    a.combat.hurt(lead.id, JATTEVARG.health, 'player');
    a.run(0.03);
    const routedAt = a.combat.time;
    expect(lead.state).toBe('dead');
    expect(a.wolfEvents.filter((e) => e.type === 'rout')).toEqual([
      expect.objectContaining({ id: lead.id, pack: pack.id }),
    ]);
    // One whose bite is on its way runs once it has landed (D-1066).
    for (const w of wolves) expect(w.state).toBe(w.biteUntil > routedAt ? 'chase' : 'flee');
    a.run(WOLVES.bite.windup);
    expect(wolves.map((w) => w.state)).toEqual(['flee', 'flee', 'flee']);
    expect(wolves.every((w) => w.routed && w.fighter.target === null)).toBe(true);
    // They run from the player, not for the den beside it, and bite no more.
    const d0 = wolves.map((w) => off(a, w));
    a.run(3);
    wolves.forEach((w, i) => expect(off(a, w)).toBeGreaterThan(d0[i] + 20));
    a.run(routedAt + LEADER.rout - 0.1 - a.combat.time);
    expect(wolves.map((w) => w.state)).toEqual(['flee', 'flee', 'flee']);
    a.run(0.2);
    // Then home, the one that fled before the rout too, though the fight was not 20 s old.
    expect(wolves.map((w) => w.state)).toEqual(['return', 'return', 'return']);
    expect(wolves.every((w) => !w.routed)).toBe(true);
    expect(
      a.events.some((e) => e.type === 'hit' && e.target === 'player' && e.time > routedAt + 0.8),
    ).toBe(false);
    // The leader leaves the fight after its 3 s; the wolves rest at the den at full health.
    expect(a.combat.fighters.has(lead.id)).toBe(false);
    a.runUntil(30, () => wolves.every((w) => w.state === 'rest'));
    expect(wolves.every((w) => w.state === 'rest')).toBe(true);
    expect(wolves.every((w) => w.fighter.health === WOLVES.health)).toBe(true);
    expect(pack.target).toBeNull();
  });

  it('goes home with its pack when the player falls', () => {
    const { a, pack, lead } = led(2);
    a.runUntil(5, () => lead.state === 'hold');
    // On its way from the den, holding back.
    a.run(2);
    expect(Math.hypot(a.at(lead).x, a.at(lead).y - 16)).toBeGreaterThan(4);
    a.combat.hurt('player', a.player.spec.health, null);
    a.run(0.1);
    expect(pack.wolves.map((w) => w.state)).toEqual(['return', 'return', 'return']);
    expect(lead.fighter.target).toBeNull();
    a.runUntil(20, () => lead.state === 'rest');
    expect(lead.state).toBe('rest');
    expect(Math.hypot(a.at(lead).x, a.at(lead).y - 16)).toBeLessThan(WOLVES.rest.arrive * 4 + 0.1);
  });

  it('makes a pack of three under a jättevarg a hard fight that can be won', () => {
    const rows = Array.from({ length: 6 }, (_, i) => {
      const { a, pack, lead } = led(3, i + 1);
      const script = fightBack(a);
      let lowest = a.player.health;
      const each = () => {
        script();
        lowest = Math.min(lowest, a.player.health);
      };
      a.runUntil(5, () => pack.fighting, each);
      const time = a.runUntil(
        120,
        () =>
          a.player.dead ||
          pack.wolves.every(
            (w) => w.removed || !w.alive || w.state === 'rest' || w.state === 'return',
          ),
        each,
      );
      const joined = a.wolfEvents.find(
        (e) => e.type === 'state' && e.id === lead.id && e.state === 'chase',
      );
      return { won: !a.player.dead, time, lowest, led: !lead.alive, joined: joined?.time ?? NaN };
    });
    console.info(
      'three under a jättevarg: ' +
        rows
          .map(
            (x) =>
              `${x.won ? 'won' : 'lost'} ${x.time.toFixed(1)} s, lowest ${Math.round(x.lowest)}, leader in at ${x.joined.toFixed(1)} s${x.led ? ', fell' : ''}`,
          )
          .join(' | '),
    );
    // The scripted player wins most of them and is brought under half its health in each.
    expect(rows.filter((x) => x.won).length).toBeGreaterThanOrEqual(4);
    expect(rows.every((x) => x.lowest < 300)).toBe(true);
    expect(rows.every((x) => !x.won || x.led)).toBe(true);
  });
});

describe('wolves: cost', () => {
  it("run twelve wolves' rules and movement within a frame's budget", () => {
    const a = arena(testLayout());
    a.place(0, 0, 0);
    for (const [x, y] of [
      [0, 10],
      [9, -5],
      [-9, -5],
    ])
      a.spawn(x, y, 4);
    // Warm up into the chase; the player stands and does not fight back.
    a.run(2);
    expect(a.wolves.all.filter((w) => w.fighting)).toHaveLength(12);
    const frames = 600;
    const t0 = performance.now();
    for (let f = 0; f < frames; f++) {
      // A 60 Hz frame: the wolves' step and the rules', as the page runs them.
      a.combat.step(1 / 60);
      a.wolves.observe(a.combat.drain());
      a.wolves.step(1 / 60);
      a.wolves.drain();
      if (a.player.dead) a.combat.revive('player');
    }
    const ms = (performance.now() - t0) / frames;
    console.info(`twelve wolves: ${ms.toFixed(3)} ms a frame (Node, this machine's CPU)`);
    expect(ms).toBeLessThan(4);
  });

  it("run three packs of three under their leaders within the same frame's budget", () => {
    const a = arena(testLayout());
    a.place(0, 0, 0);
    for (const [x, y] of [
      [0, 10],
      [9, -5],
      [-9, -5],
    ])
      a.spawn(x, y, 3, { leader: true });
    // Into the chase, the leaders past their howl; the player stands and does not fight back.
    a.run(2);
    expect(a.wolves.all.filter((w) => w.fighting)).toHaveLength(12);
    expect(a.wolves.all.filter((w) => w.state === 'hold')).toHaveLength(3);
    const frames = 600;
    const t0 = performance.now();
    for (let f = 0; f < frames; f++) {
      a.combat.step(1 / 60);
      a.wolves.observe(a.combat.drain());
      a.wolves.step(1 / 60);
      a.wolves.drain();
      if (a.player.dead) a.combat.revive('player');
    }
    const ms = (performance.now() - t0) / frames;
    console.info(`nine wolves under three leaders: ${ms.toFixed(3)} ms a frame (Node)`);
    expect(ms).toBeLessThan(4);
  });
});
