/**
 * The hjortbärsärk (WP-2.171, D-1133): the bärsärk's overlay with the stag's shape and its gift, a
 * faster pace (D-1132). What the gift is for any fighter, and what a slow leaves of it; that one who
 * runs rouses it, and one who stands does not before a bärsärk would be; whom it catches; and how
 * hard a fight it is beside the bärsärk of its people, under both rules of when the player's styles
 * strike.
 */
import { describe, expect, it } from 'vitest';
import { CHARACTER_TUNING } from '../src/game/character/controller';
import { Combat, COMBAT, SHAPE_GIFTS, SHAPE_RULE, ShapeClock } from '../src/game/combat';
import type { StyleMode } from '../src/game/combat';
import { foeKind, FOES, foeVariant } from '../src/game/foes';
import type { FoeNumbers } from '../src/game/foes';
import { foesArena, scriptedFight, testLayout } from './foesArena';

const RAGE = FOES.rage;
const FLEET = SHAPE_GIFTS.stag.fleet!;
const PEOPLES = foeKind('hjortbarsark').peoples!;
const rowOf = (people: string): FoeNumbers =>
  FOES.variants[foeVariant('hjortbarsark', people, 'human')];
const SEEDS = [1983, 7, 4242, 11, 99, 5, 42, 777];
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** The player in the north of a long field, facing it, and one hjortbärsärk `off` m farther north. */
const NORTH = 95;
function meet(people = 'human', off = 12) {
  const a = foesArena(testLayout());
  a.place(0, NORTH, 0);
  const [f] = a.spawn('hjortbarsark', 0, NORTH + off, { people, count: 1 }).foes;
  const keepUp = () => {
    a.player.health = a.player.spec.health;
    f.fighter.health = f.fighter.spec.health;
  };
  /** Who runs away south as soon as it is seen. */
  const runs = () => {
    keepUp();
    if (f.state !== 'rest') a.runToward(180);
  };
  const ran = () => NORTH - a.at().y;
  const hits = () => a.events.filter((e) => e.type === 'hit' && e.id === f.id).length;
  return { a, f, keepUp, runs, ran, hits };
}

describe('the stag’s gift', () => {
  it('is 1.3 times whatever its speed is, a slow’s share of it too, and gone with the shape', () => {
    const c = new Combat({ seed: 1, attempt: 1 });
    const f = c.add(c.playerSpec());
    const clock = new ShapeClock(SHAPE_RULE, f);
    expect(f.speedFactor(0)).toBe(1);
    clock.take(0, 'stag');
    expect(FLEET).toBe(1.3);
    expect(f).toMatchObject({ critical: true, might: 1, swift: 0, charges: 0, fleet: 1.3 });
    expect([f.speedFactor(0), f.slowed(0)]).toEqual([1.3, false]);
    f.slowFactor = 0.5;
    f.slowUntil = 8;
    expect([f.speedFactor(1), f.slowed(1)]).toEqual([0.65, true]);
    expect([f.speedFactor(8), f.slowed(8)]).toEqual([1.3, false]);
    clock.leave();
    expect(f.speedFactor(8)).toBe(1);
    clock.take(300, 'stag');
    c.revive('player');
    expect(f.fleet).toBe(1);
  });

  it.each(PEOPLES)('is seen in the chase of a raging one: %s', (people) => {
    const { a, f, runs } = meet(people);
    let top = 0;
    a.runUntil(
      30,
      () => f.state === 'return',
      () => {
        runs();
        if (f.mood === 'rage') top = Math.max(top, f.speed);
        else expect(f.speed).toBeLessThanOrEqual(f.n.speed.chase * RAGE.speed * FLEET + 0.01);
      },
    );
    expect(top).toBeCloseTo(f.n.speed.chase * RAGE.speed * FLEET, 1);
    expect(top).toBeGreaterThan(CHARACTER_TUNING.run);
    // Nobody gets away from it as it was before its rage.
    expect(f.fighter.fleet).toBe(1);
  });
});

describe('hjortbärsärk: roused', () => {
  it.each(PEOPLES)('by one who runs from it, and by no wound: %s', (people) => {
    const { a, f, runs } = meet(people);
    expect(f.hamn?.id).toBe('stag');
    a.runUntil(20, () => f.mood === 'rouse', runs);
    expect(f.mood).toBe('rouse');
    // Before the ten seconds that rouse a bärsärk in any fight.
    expect(a.foes.time - f.foughtSince).toBeLessThan(RAGE.after - 1);
    a.run(RAGE.rouse + 0.1, runs);
    expect(f.shape).toEqual(f.hamn);
    expect(f.mood).toBe('rage');
  });

  it('by one who stands and fights only as a bärsärk is: hurt, or after ten seconds', () => {
    const { a, f, keepUp } = meet();
    a.runUntil(20, () => f.mood === 'rouse', keepUp);
    expect(a.foes.time - f.foughtSince).toBeCloseTo(RAGE.after, 0);
    const b = meet();
    b.a.runUntil(5, () => b.hits() > 0, b.keepUp);
    b.f.fighter.health = 0.5 * b.f.fighter.spec.health;
    b.a.runUntil(2, () => b.f.mood === 'rouse');
    expect(b.f.mood).toBe('rouse');
  });

  it('by no step to the side or back in the fight', () => {
    const { a, f, keepUp, hits } = meet();
    a.runUntil(5, () => hits() > 0, keepUp);
    for (let k = 0; k < 4; k++) {
      a.run(0.25, () => (keepUp(), a.runToward(k % 2 ? 0 : 180)));
      a.stand();
      a.run(0.75, keepUp);
    }
    expect(f.mood).toBe('calm');
  });
});

describe('hjortbärsärk: whom it catches', () => {
  const chased = (people: string, off: number, cut = false) => {
    const m = meet(people, off);
    const { a, f, runs, ran, hits } = m;
    a.runUntil(
      40,
      () => f.state === 'return' || hits() > 0,
      () => {
        runs();
        if (cut && f.mood === 'rage' && f.fighter.slowUntil < 0) {
          f.fighter.slowFactor = COMBAT.abilities.hamstring.slow;
          f.fighter.slowUntil = a.combat.time + COMBAT.abilities.hamstring.duration;
        }
      },
    );
    return { caught: hits() > 0, ran: ran() };
  };

  it.each(['human', 'alv', 'vatte'])(
    'one who runs as soon as it is seen, 8 m off: %s',
    (people) => {
      const { caught, ran } = chased(people, 8);
      expect(caught).toBe(true);
      // Not at once: the roar gives a runner its start.
      expect(ran).toBeGreaterThan(90);
      expect(ran).toBeLessThan(rowOf(people).leash);
    },
  );

  it('not with the legs of a dvärg or a troll, nor one that cuts a hamstring', () => {
    expect(chased('dvarg', 8).caught).toBe(false);
    expect(chased('troll', 8).caught).toBe(false);
    expect(chased('human', 8, true).caught).toBe(false);
  });
});

describe('hjortbärsärk: how hard it is', () => {
  const left = (kind: 'barsark' | 'hjortbarsark', people: string, styles: StyleMode) =>
    mean(
      SEEDS.flatMap((s) =>
        [1, 2, 3].map((k) => scriptedFight(kind, { people, count: 1 }, s, k, { styles }).health),
      ),
    );

  it.each(PEOPLES.flatMap((p) => (['atOnce', 'swing'] as const).map((m) => [p, m] as const)))(
    'costs one who stands and strikes about what its people’s bärsärk does: %s, %s',
    (people, styles) => {
      expect(
        Math.abs(left('hjortbarsark', people, styles) - left('barsark', people, styles)),
      ).toBeLessThan(25);
    },
    30_000,
  );
});
