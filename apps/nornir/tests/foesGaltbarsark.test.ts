/**
 * The galtbärsärk (WP-2.170, D-1071): the bärsärk's overlay with the boar's shape and its gift, the
 * charge (D-1070, `charge.test.ts`). That it is roused as its fight begins and charges from the end
 * of its roar; that nothing slows it on its way and nobody outruns it; when it does not charge, and
 * that it keeps the charge for later; every end of one on the ground; that no swing is won or lost
 * by it; two of them; and how hard a fight it is beside the bärsärk of its people, under both rules
 * of when the player's styles strike.
 */
import { describe, expect, it } from 'vitest';
import { capsuleInShape, shapeById } from '../src/game/character/shapes';
import { COMBAT } from '../src/game/combat';
import type { ChargeEnd, StyleMode } from '../src/game/combat';
import { foeKind, FOES, foeVariant } from '../src/game/foes';
import type { FoeNumbers } from '../src/game/foes';
import { PROVING_GALTBARSARK, ProvingGround } from '../src/game/proving';
import type { ProvingPiece } from '../src/game/proving';
import { foesArena, scriptedFight, testLayout } from './foesArena';
import type { FoesArena, FoesArenaOptions } from './foesArena';

const RAGE = FOES.rage;
const CHARGE = COMBAT.charge;
const STEP = FOES.step;
const PEOPLES = foeKind('galtbarsark').peoples!;
const rowOf = (people: string, kind: 'galtbarsark' | 'barsark' = 'galtbarsark'): FoeNumbers =>
  FOES.variants[foeVariant(kind, people, 'human')];
const SEEDS = [1983, 7, 4242, 11, 99, 5, 42, 777];
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

type Event = FoesArena['events'][number];
type Of<T extends Event['type']> = Extract<Event, { type: T }>;
const told = <T extends Event['type']>(a: FoesArena, type: T, id?: string) =>
  a.events.filter((e): e is Of<T> => e.type === type && (!id || !('id' in e) || e.id === id));

interface Opts extends FoesArenaOptions {
  people?: string;
  off?: number;
  pieces?: ProvingPiece[];
  at?: [number, number];
}

/** The player at (0, 0), facing north, and one galtbärsärk `off` m north of it that rests. */
function meet({ people = 'human', off = 14, pieces = [], at = [0, 0], ...opts }: Opts = {}) {
  const a = foesArena(testLayout(pieces), opts);
  a.place(...at, 0);
  const [f] = a.spawn('galtbarsark', 0, off, { people, count: 1 }).foes;
  const keepUp = () => {
    a.player.health = a.player.spec.health;
    f.fighter.health = f.fighter.spec.health;
  };
  const gap = () => a.combat.distance(f.fighter, a.player);
  const ends = () => told(a, 'chargeEnd', f.id).map((e): ChargeEnd => e.how);
  const charging = () => f.fighter.charging !== null;
  /** Until it is in the middle of its charge. */
  const rushing = (each: () => void = keepUp) => {
    a.runUntil(12, charging, each);
    expect(charging()).toBe(true);
    a.run(0.15, each);
    expect(charging()).toBe(true);
  };
  return { a, f, keepUp, gap, ends, charging, rushing };
}

describe('galtbärsärk: the opening', () => {
  it.each(PEOPLES)('is a roar, and a charge from the end of it: %s', (people) => {
    const { a, f, keepUp, gap, ends } = meet({ people });
    expect(f.hamn?.id).toBe('boar');
    // Unhurt, it roars as it sees the player, where a bärsärk shouts.
    a.runUntil(3, () => f.state === 'alert', keepUp);
    const seen = a.combat.time;
    a.run(2 * STEP, keepUp);
    expect(f.mood).toBe('rouse');
    expect(a.foeEvents.find((e) => e.type === 'telegraph')).toMatchObject({
      what: 'rouse',
      duration: RAGE.rouse,
    });
    a.runUntil(3, () => f.shape !== null, keepUp);
    expect(a.combat.time - seen).toBeCloseTo(RAGE.turn, 1);
    expect(f.shape).toEqual(f.hamn);
    expect(f.capsule).toEqual(capsuleInShape(shapeById('boar')!, f.person.height));
    expect(f.fighter).toMatchObject({ critical: true, might: 1, swift: 0, charges: 1 });
    // It has stood where it was so far.
    const stood = a.at(f);
    a.runUntil(3, () => f.fighter.charging !== null, keepUp);
    expect(a.combat.time - seen).toBeCloseTo(RAGE.rouse, 1);
    a.run(1 / 120, keepUp);
    const [begins] = told(a, 'charge', f.id);
    expect(begins).toMatchObject({ target: 'player', speed: CHARGE.speed });
    expect(Math.hypot(stood.x - a.at(f).x, stood.y - a.at(f).y)).toBeLessThan(2 * 25 * STEP + 0.01);
    // As fast whatever its people, straight at the player, and it stands where it fights.
    let nearest = Infinity;
    a.runUntil(
      2,
      () => f.fighter.charging === null,
      () => {
        keepUp();
        if (f.fighter.charging) expect(f.speed).toBeCloseTo(25, 1);
        nearest = Math.min(nearest, gap());
      },
    );
    expect(f.speed).toBe(0);
    const arrived = a.at(f);
    a.run(1 / 120, keepUp);
    expect(ends()).toEqual(['arrived']);
    const [over] = told(a, 'chargeEnd', f.id);
    expect(over.time - begins.time).toBeCloseTo((begins.distance - f.n.stand) / 25, 1);
    expect(gap()).toBeCloseTo(f.n.stand, 1);
    a.run(0.4, keepUp);
    expect(Math.hypot(arrived.x - a.at(f).x, arrived.y - a.at(f).y)).toBeLessThan(0.15);
    expect(nearest).toBeGreaterThan(f.n.stand - 0.1);
  });

  it('is the bärsärk’s rage from there: half a minute of it, spent, calm, and not again', () => {
    const { a, f, keepUp } = meet({ off: 12 });
    a.run(60, keepUp);
    const moods = a.foeEvents.flatMap((e) =>
      e.type === 'mood' ? [[e.mood, e.time] as const] : [],
    );
    expect(moods.map(([m]) => m)).toEqual(['rouse', 'rage', 'spent', 'calm']);
    const [rouse, , spent, calm] = moods.map(([, t]) => t);
    expect(spent - rouse).toBeCloseTo(RAGE.turn + RAGE.shape.lasts, 1);
    expect(calm - spent).toBeCloseTo(RAGE.spent.for, 1);
    expect(f.shape).toBeNull();
    expect(f.fighter).toMatchObject({ critical: false, charges: 0, taken: 1, haste: 0 });
    // Hurt as it is, it does not roar again before its five minutes are over; then it does at once.
    a.run(230, () => {
      a.player.health = a.player.spec.health;
      f.fighter.health = 100;
    });
    expect(told(a, 'charge')).toHaveLength(1);
    expect(a.foeEvents.filter((e) => e.type === 'telegraph')).toHaveLength(1);
    a.runUntil(20, () => f.mood === 'rage', keepUp);
    expect(a.combat.time - (rouse + RAGE.turn)).toBeCloseTo(300 + RAGE.rouse - RAGE.turn, 0);
    // The player stands before it: it has a charge again and no use for it.
    a.run(3, keepUp);
    expect(f.fighter.charges).toBe(1);
    expect(told(a, 'charge')).toHaveLength(1);
  }, 30_000);

  it('goes for one who comes back within the five minutes as a person, and shouts', () => {
    const { a, f, keepUp } = meet();
    a.runUntil(5, () => told(a, 'chargeEnd').length > 0, keepUp);
    a.foes.goHome(f.group);
    a.place(0, -40, 0);
    a.runUntil(30, () => f.state === 'rest', keepUp);
    expect(f.shape).toBeNull();
    a.place(0, 0, 0);
    a.runUntil(5, () => f.state === 'chase', keepUp);
    a.run(3, keepUp);
    expect(f.mood).toBe('calm');
    expect(told(a, 'charge')).toHaveLength(1);
    expect(told(a, 'windup', f.id).length).toBeGreaterThan(0);
  });
});

describe('galtbärsärk: the charge', () => {
  /** A player who takes to its heels as soon as it is seen, at 9 m/s. */
  const runner = (people: string, off: number) => {
    const m = meet({ people, off });
    const each = () => {
      m.keepUp();
      if (m.f.state !== 'rest') m.a.runToward(180);
    };
    m.a.runUntil(20, () => told(m.a, 'chargeEnd').length > 0, each);
    m.a.run(1.5, each);
    return m;
  };

  it.each(PEOPLES)('catches one who runs as soon as it is seen, 8 m off: %s', (people) => {
    const { a, f, ends } = runner(people, 8);
    expect(told(a, 'charge', f.id)[0].distance).toBeGreaterThan(20);
    expect(ends()).toEqual(['arrived']);
    // It has its blow in, on the run, which no slower one would have.
    expect(told(a, 'hit', f.id).length).toBeGreaterThan(0);
  });

  it('runs up first to one who is farther off than 23 m', () => {
    const { a, f, ends } = runner('human', 10);
    const raging = a.foeEvents.find((e) => e.type === 'mood' && e.mood === 'rage')!.time;
    const [begins] = told(a, 'charge', f.id);
    expect(begins.time - raging).toBeGreaterThan(1);
    expect(begins.distance).toBeLessThanOrEqual(CHARGE.range[1]);
    expect(begins.distance).toBeGreaterThan(CHARGE.range[1] - 0.2);
    expect(ends()).toEqual(['arrived']);
  });

  it('is not slowed: neither by a cut that lands meanwhile nor by one it has already', () => {
    const time = (before: boolean, meanwhile: boolean) => {
      const { a, f, keepUp, charging } = meet({ styles: 'swing' });
      // The player's hamstring as the rules lay it on, from wherever it stands.
      const cut = () => {
        f.fighter.slowFactor = 0.5;
        f.fighter.slowUntil = a.combat.time + 8;
      };
      a.runUntil(3, () => f.mood === 'rouse', keepUp);
      a.run(1, keepUp);
      if (before) cut();
      a.runUntil(3, charging, keepUp);
      const from = a.combat.time;
      const left = f.fighter.health;
      if (meanwhile) a.combat.hurt(f.id, 30, 'player');
      expect(f.fighter.health).toBe(meanwhile ? left - 30 : left);
      expect(f.fighter.speedFactor(a.combat.time)).toBe(1);
      a.runUntil(3, () => !charging());
      const took = a.combat.time - from;
      // What it had already holds it again as soon as it has arrived.
      expect(f.fighter.speedFactor(a.combat.time)).toBe(before ? 0.5 : 1);
      return took;
    };
    const free = time(false, false);
    expect(time(true, false)).toBeCloseTo(free, 6);
    expect(time(false, true)).toBeCloseTo(free, 6);
  });

  it('gets a cut in its side on the way: the blow is felt, and no slow with it', () => {
    // The player begins the cut as the charge comes within its reach, so that it lands in the charge:
    // the wind-up is as short as a test may have it.
    const quick = {
      ...COMBAT,
      abilities: {
        ...COMBAT.abilities,
        hamstring: { ...COMBAT.abilities.hamstring, windup: 0.02 },
      },
    } as unknown as typeof COMBAT;
    const { a, f, keepUp, charging, gap } = meet({ combat: quick });
    a.combat.select('player', f.id);
    a.player.swingAt = 1e9;
    a.runUntil(5, () => charging() && gap() < COMBAT.melee.reach - 0.1, keepUp);
    expect(a.combat.use('player', 'hamstring')).toBe(true);
    a.runUntil(1, () => !charging(), keepUp);
    expect(told(a, 'immune')).toHaveLength(1);
    expect(told(a, 'slow')).toHaveLength(0);
    expect(f.fighter.speedFactor(a.combat.time)).toBe(1);
  });

  it('is not made at one who stands near, and is there for the same one when it runs', () => {
    const { a, f, keepUp, ends } = meet({ off: 6 });
    a.runUntil(5, () => told(a, 'hit', f.id).length > 0, keepUp);
    a.run(4, keepUp);
    expect(told(a, 'charge')).toHaveLength(0);
    expect(f.fighter.charges).toBe(1);
    // Off with a start: no farther than the 7 m, and the charge is there.
    a.place(0, -14, 180);
    a.runUntil(
      8,
      () => ends().length > 0,
      () => (keepUp(), a.runToward(180)),
    );
    expect(ends()).toEqual(['arrived']);
    expect(told(a, 'charge')[0].distance).toBeGreaterThan(CHARGE.range[0]);
  });

  it.each<[ChargeEnd, string, (m: ReturnType<typeof meet>) => void]>([
    ['target', 'its target falls', ({ a }) => a.combat.hurt('player', 1e4)],
    ['broken', 'it falls', ({ a, f }) => a.combat.hurt(f.id, 1e4, 'player')],
    ['target', 'its group goes home', ({ a, f }) => a.foes.goHome(f.group)],
    ['target', 'its target is gone', ({ a }) => a.combat.remove('player')],
  ])('ends (%s) as %s, and it goes on no faster than it runs', (how, _, what) => {
    const m = meet({ off: 15 });
    const { a, f, ends, rushing } = m;
    rushing();
    const at = a.at(f);
    what(m);
    if (how !== 'target' || !a.combat.fighters.has('player')) {
      a.foes.step(STEP);
      a.events.push(...a.combat.drain());
    } else a.run(2 * STEP);
    expect(ends()).toEqual([how]);
    expect(f.fighter.charging).toBeNull();
    a.foes.step(STEP);
    expect(f.speed).toBeLessThanOrEqual(f.n.speed.chase * RAGE.speed + 0.01);
    expect(f.shape).toBeNull();
    expect(f.mood).toBe('calm');
    expect(f.fighter).toMatchObject({ charges: 0, critical: false });
    for (let k = 0; k < 60; k++) a.foes.step(STEP);
    // Not on through where its target was.
    expect(a.at(f).y).toBeGreaterThan(at.y - 5);
  });

  it('is gone with a reset in the middle of it: a fresh one rests, and charges anew', () => {
    const { a, f, keepUp, rushing } = meet();
    rushing();
    a.foes.reset();
    const [g] = a.foes.all;
    expect(g).not.toBe(f);
    expect([g.state, g.mood, g.speed]).toEqual(['rest', 'calm', 0]);
    expect(g.fighter.charging).toBeNull();
    a.run(4, keepUp);
    const [first, second, ...more] = told(a, 'charge');
    expect(more).toHaveLength(0);
    expect(second.time).toBeGreaterThan(first.time);
    const g2 = told(a, 'chargeEnd');
    expect(g2.map((e) => e.how)).toEqual(['broken', 'arrived']);
  });

  it('gives up after 3 s on one who runs as fast as it does', () => {
    // No player can: this one is the test's.
    const { a, f, keepUp, ends, charging } = meet({ off: 14, run: 24 });
    a.runUntil(5, charging, keepUp);
    const from = a.at(f);
    a.runUntil(
      6,
      () => !charging(),
      () => (keepUp(), a.runToward(180)),
    );
    // It is still within its leash then, or it would go home.
    expect(ends()).toEqual(['time']);
    const far = Math.hypot(a.at(f).x - from.x, a.at(f).y - from.y);
    expect(far).toBeLessThanOrEqual(25 * CHARGE.most + 1);
    a.run(0.1, keepUp);
    expect(f.speed).toBeLessThanOrEqual(f.n.speed.chase * RAGE.speed + 0.01);
  });

  const LEDGE: ProvingPiece = {
    kind: 'ledge',
    x: 0,
    y: 0,
    heading: 0,
    size: 6,
    height: 3,
    rampWidth: 3,
    rampAngle: 0.5236,
  };
  it.each<[string, ProvingPiece[], [number, number], number]>([
    ['on a ledge, at its edge', [LEDGE], [0, 2.6], 14],
    [
      'in a pool it does not swim',
      [{ kind: 'pool', x: 0, y: -3, heading: Math.PI, length: 20, width: 10, depth: 2, beach: 8 }],
      [0, -4],
      9,
    ],
  ])('is not made at one %s, and is not used up', (_, pieces, at, off) => {
    const { a, f, keepUp } = meet({ pieces, at, off });
    a.runUntil(6, () => f.mood === 'rage', keepUp);
    let highest = 0;
    let deepest = 0;
    a.run(6, () => {
      keepUp();
      highest = Math.max(highest, a.feetOver(f));
      deepest = Math.max(deepest, f.controller.last.depth);
    });
    expect(f.mood).toBe('rage');
    expect(told(a, 'charge')).toHaveLength(0);
    expect(f.fighter.charges).toBe(1);
    expect(highest).toBeLessThan(0.4);
    expect(deepest).toBeLessThanOrEqual(f.n.body.wade + 1e-6);
  });

  it.each([0.6, 1, 1.5, 2, 3])('is not begun in the air, off a drop of %s m', (height) => {
    // It rests behind the edge of a ledge that faces the player, who stands on the ground below.
    const ledge: ProvingPiece = { ...LEDGE, y: 14, heading: Math.PI, height };
    let made = 0;
    for (const people of PEOPLES)
      for (const back of [0, 0.45, 0.9]) {
        const { a, f, keepUp, ends } = meet({
          people,
          pieces: [ledge],
          at: [0, -1 - back],
          off: 13.5,
          obstacles: true,
        });
        // From further than it sees, a touch has it know.
        a.foes.observe([
          {
            type: 'hit',
            time: 0,
            id: 'player',
            target: f.id,
            ability: 'auto',
            amount: 0,
            health: 1,
          },
        ]);
        a.run(6, () => {
          keepUp();
          if (told(a, 'charge').length === 0) return;
          expect(f.controller.body.onGround).toBe(true);
        });
        // One that has come too near by the time it lands keeps the charge.
        const n = told(a, 'charge').length;
        expect(ends(), `${people} ${back}`).toEqual(n ? ['arrived'] : []);
        expect(f.fighter.charges).toBe(1 - n);
        made += n;
      }
    if (height <= 1) expect(made).toBeGreaterThan(0);
  });

  it('is not begun where its leash would cut it off, and is kept', () => {
    for (let off = 8; off <= 15; off++) {
      const { a, f, keepUp, ends } = meet({ off });
      let kept = 1;
      a.runUntil(
        30,
        () => f.state === 'return',
        () => {
          keepUp();
          if (f.state !== 'rest') a.runToward(180);
          if (f.fighting && f.mood === 'rage') kept = f.fighter.charges;
        },
      );
      expect(f.state, `${off}`).toBe('return');
      // It has caught the player, or never set out.
      expect(ends(), `${off}`).toEqual(kept ? [] : ['arrived']);
    }
  });

  it('goes round a trunk in its way', () => {
    // Beside the line between them, so that each sees the other, and in the way of its body.
    const trunk = { x: 0.7, y: 7, r: 0.5 };
    const { a, f, keepUp, ends } = meet({
      pieces: [{ kind: 'trunk', x: trunk.x, y: trunk.y, radius: trunk.r, height: 6 }],
      obstacles: true,
    });
    let nearest = Infinity;
    a.runUntil(
      6,
      () => ends().length > 0,
      () => {
        keepUp();
        const p = a.at(f);
        nearest = Math.min(nearest, Math.hypot(p.x - trunk.x, p.y - trunk.y));
      },
    );
    expect(ends()).toEqual(['arrived']);
    expect(nearest).toBeGreaterThan(trunk.r + f.controller.tuning.radius - 0.02);
  });

  it.each(PEOPLES)('wins it no swing and loses it none: %s', (people) => {
    const { a, f, keepUp } = meet({ people });
    a.run(30, keepUp);
    const [over] = told(a, 'chargeEnd', f.id);
    const { interval, windup } = f.fighter.spec.swing!;
    const begun = told(a, 'windup', f.id);
    // The first begins as soon as it is in reach: at the end of its charge, not after a wait.
    expect(Math.abs(begun[0].time - over.time)).toBeLessThan(0.2);
    // Each of them hits, a critical one and as heavy as its weapons make it: the charge adds nothing.
    const [least, most] = f.fighter.spec.swing!.damage;
    const hits = told(a, 'hit', f.id);
    expect(hits.length).toBeGreaterThanOrEqual(begun.length - 1);
    for (const h of hits) {
      expect(h.critical).toBe(true);
      expect(h.amount).toBeGreaterThanOrEqual(Math.round(1.1 * least));
      expect(h.amount).toBeLessThanOrEqual(Math.round(2 * most));
    }
    expect(hits[0].time - begun[0].time).toBeCloseTo(windup, 1);
    for (const [i, e] of begun.slice(1).entries()) {
      expect(e.time - begun[i].time).toBeGreaterThan(interval - 0.05);
      expect(e.time - begun[i].time).toBeLessThan(interval + 0.1);
    }
    expect(told(a, 'miss', f.id)).toHaveLength(0);
  });
});

describe('galtbärsärk: two of them', () => {
  it('charge each for itself, once, and stand beside each other', () => {
    for (let attempt = 1; attempt <= 5; attempt++) {
      const a = foesArena(testLayout(), { attempt });
      a.place(0, 0, 0);
      const two = a.spawn('galtbarsark', 0, 14, { people: 'human', count: 2 }).foes;
      let nearest = Infinity;
      a.run(5, () => {
        a.player.health = a.player.spec.health;
        nearest = Math.min(nearest, a.apart(two[0], two[1]));
      });
      expect(told(a, 'chargeEnd').map((e) => e.how)).toEqual(['arrived', 'arrived']);
      expect(new Set(told(a, 'charge').map((e) => e.id)).size).toBe(2);
      expect(nearest).toBeGreaterThan(two[0].capsule.radius + two[1].capsule.radius);
    }
  });
});

describe('galtbärsärk and bärsärk: how hard each is', () => {
  /** Ten fights with each of eight seeds, for one seed's forty lie minutes apart; `won` of eighty. */
  const fights = (kind: 'barsark' | 'galtbarsark', people: string, styles: StyleMode) => {
    const rs = SEEDS.flatMap((seed) =>
      Array.from({ length: 10 }, (_, k) =>
        scriptedFight(kind, { people, count: 1 }, seed, k + 1, { pursue: true, styles }),
      ),
    );
    return {
      won: rs.filter((r) => r.won).length,
      time: +mean(rs.map((r) => r.time)).toFixed(1),
      left: Math.round(mean(rs.map((r) => r.health))),
      blows: +mean(rs.map((r) => r.blows)).toFixed(1),
    };
  };

  it.each(['atOnce', 'swing'] as const)(
    'costs one who stands and strikes about the same, but for two with the swing: %s',
    (styles) => {
      // With the swing the människa's and the alv's cost the player about 30 of its 200 more (D-1071).
      const dearer = (people: string) =>
        styles === 'swing' && (people === 'human' || people === 'alv');
      const table: Record<string, ReturnType<typeof fights>> = {};
      for (const people of PEOPLES) {
        const bear = (table[`barsark ${people}`] = fights('barsark', people, styles));
        const boar = (table[`galtbarsark ${people}`] = fights('galtbarsark', people, styles));
        const more = bear.left - boar.left;
        if (dearer(people)) {
          expect(more, people).toBeGreaterThan(20);
          expect(more, people).toBeLessThan(45);
        } else expect(Math.abs(more), people).toBeLessThan(25);
        expect(Math.abs(boar.won - bear.won), people).toBeLessThanOrEqual(
          people === 'troll' ? 16 : 0,
        );
        expect(Math.abs(boar.time - bear.time), people).toBeLessThan(2);
      }
      console.table(table);
    },
    120_000,
  );
});

describe('the galtbärsärkar’s spots', () => {
  it('are level, dry ground as far as each roams', () => {
    const g = new ProvingGround();
    for (const s of PROVING_GALTBARSARK) {
      const r = rowOf(s.people!).group.home;
      for (let dx = -r; dx <= r; dx += 2)
        for (let dy = -r; dy <= r; dy += 2) {
          if (Math.hypot(dx, dy) > r) continue;
          expect(Math.abs(g.groundAt(s.x + dx, s.y + dy) ?? NaN), s.label).toBeLessThan(0.3);
          expect(g.waterLevel(g.direction(s.x + dx, s.y + dy)), s.label).toBeNull();
        }
    }
  });
});
