/** The Healer's heals (WP-2.218; P-066, part F): the ladders, who is healed, how much, and what it angers. */
import { describe, expect, it } from 'vitest';
import { build, HEALS, healRange, healsOf, manaOf, placed } from '../src/game/classes';
import type { Build, HealId } from '../src/game/classes';
import { COMBAT } from '../src/game/combat';
import type { CombatEvent } from '../src/game/combat';
import { DT, foesArena } from './foesArena';

const HEALER: Build = { class: 'priest', level: 30 };
/** The versions the maker's class page gives of each: from which level or rank, points, mana. */
const RUNGS: Partial<Record<HealId, Record<'base' | 'line', [number, number, number][]>>> = {
  smallHeal: {
    base: [
      [1, 6, 1],
      [5, 16, 3],
      [8, 23, 4],
      [11, 31, 5],
      [14, 38, 6],
      [18, 48, 8],
      [23, 60, 9],
      [29, 75, 11],
      [37, 95, 14],
      [47, 119, 17],
    ],
    line: [],
  },
  heal: {
    base: [
      [4, 26, 4],
      [6, 36, 5],
      [9, 50, 7],
      [12, 65, 9],
      [16, 85, 11],
      [21, 109, 14],
      [27, 138, 18],
      [31, 158, 20],
      [36, 183, 23],
      [46, 231, 29],
    ],
    line: [
      [5, 55, 5],
      [8, 82, 7],
      [11, 109, 9],
      [14, 136, 11],
      [18, 172, 13],
      [25, 235, 19],
      [33, 307, 24],
      [42, 387, 30],
    ],
  },
  greatHeal: {
    base: [],
    line: [
      [10, 145, 23],
      [13, 184, 29],
      [17, 236, 35],
      [23, 314, 48],
      [31, 419, 64],
      [41, 549, 81],
      [50, 667, 99],
    ],
  },
  groupHeal: {
    base: [
      [15, 33, 9],
      [25, 53, 13],
      [35, 73, 16],
      [45, 93, 19],
    ],
    line: [
      [16, 103, 34],
      [26, 163, 50],
      [36, 223, 64],
      [46, 283, 75],
    ],
  },
  spreadHeal: {
    base: [],
    line: [
      [30, 187, 68],
      [39, 241, 80],
      [48, 295, 91],
    ],
  },
};

describe('the ladder of heals', () => {
  it('goes through the many versions of the original', () => {
    for (const [id, both] of Object.entries(RUNGS))
      for (const kind of ['base', 'line'] as const)
        for (const [at, points, mana] of both[kind]) {
          const { points: p, mana: m } = HEALS[id as HealId][kind]!;
          const name = `${id} ${kind} ${at}`;
          expect(Math.abs(p[0] + p[1] * at - points), name).toBeLessThan(1.7);
          expect(Math.abs(m[0] + m[1] * at - mana), name).toBeLessThan(2);
        }
  });

  it('gives a quarter to one and a quarter of it, by the training', () => {
    expect(healRange(1, 20)).toEqual([0.25, 1.25]);
    expect(healRange(50, 50)[0]).toBeCloseTo(1.23, 9);
    expect(healRange(50, 10)).toEqual([1.25, 1.25]);
  });

  it('comes to the Healer alone, a place each, and piety gives the mana', () => {
    const ids = (level: number) => healsOf({ ...HEALER, level }).map((s) => s.id);
    expect(ids(1)).toEqual(['smallHeal']);
    expect(ids(4)).toEqual(['smallHeal', 'heal']);
    expect(ids(12)).toEqual(['smallHeal', 'heal', 'greatHeal', 'instantHeal', 'raise']);
    expect(ids(30)).toHaveLength(8);
    const bar = placed(healsOf({ ...HEALER, level: 12 })).map((s) => s?.id);
    expect(bar[3]).toBeUndefined();
    expect(bar[5]).toBe('instantHeal');
    expect(healsOf({ class: 'tank', level: 50 })).toEqual([]);
    expect(manaOf(HEALER)).toBe(150 + build(HEALER).attributes.piety - 50);
  });
});

/** A Healer with a huskarl for a friend at 3 m, and a dummy that nobody fights far off. */
function ward(hurt = { me: 0, friend: 0 }) {
  const a = foesArena();
  const c = a.combat;
  a.place(0, 0, 0);
  c.endow('player', build(HEALER).health);
  c.learn('player', healsOf(HEALER), manaOf(HEALER));
  a.spawn('huskarl', 0, 3, { count: 1, level: 30, friendOf: 'player' } as never);
  const friend = c.get(a.foes.all[0].id);
  const me = a.player;
  me.health = Math.round(me.full * (1 - hurt.me));
  friend.health = Math.round(friend.full * (1 - hurt.friend));
  a.run(0.3);
  a.events.length = 0;
  const healed = () =>
    a.events.filter((e): e is Extract<CombatEvent, { type: 'heal' }> => e.type === 'heal');
  const run = (s: number) => {
    for (let t = 0; t < s; t += DT) a.run(DT);
  };
  return { a, c, me, friend, healed, run };
}

describe('a heal', () => {
  it('goes to the friend named, or to its caster without one', () => {
    const { c, me, friend, healed, run } = ward({ me: 0.5, friend: 0.97 });
    const mana = me.mana;
    expect(c.cast('player', 'greatHeal', friend.id)).toBe(true);
    run(3);
    expect(healed().map((e) => e.target)).toEqual([friend.id]);
    const [lo, hi] = me.spec.spells!.find((s) => s.id === 'greatHeal')!.heals!.points!;
    expect(healed()[0].amount).toBeGreaterThanOrEqual(Math.floor(lo));
    expect(healed()[0].amount).toBeLessThanOrEqual(hi);
    expect(me.mana).toBeLessThan(mana);
    c.cast('player', 'smallHeal');
    run(3);
    expect(healed()[1].target).toBe('player');
  });

  it('is never more than is missing, and gives back half its mana where nothing is', () => {
    const { c, me, friend, healed, run } = ward({ me: 0, friend: 0.4 });
    c.cast('player', 'greatHeal', friend.id);
    run(3);
    expect(friend.health).toBe(friend.full);
    expect(healed()).toHaveLength(1);
    me.mana = 100;
    const { mana } = me.spec.spells!.find((s) => s.id === 'greatHeal')!;
    c.cast('player', 'greatHeal', friend.id);
    run(2.2);
    expect(healed()).toHaveLength(1);
    expect(me.mana).toBeGreaterThanOrEqual(100 - Math.ceil(mana / 2));
  });

  it('is refused for a foe, for the fallen and for one too far', () => {
    const { a, c, friend } = ward();
    const why = (id: string) => c.checkSpell('player', 'heal', id)?.reason;
    expect(why('nobody')).toBe('noFriend');
    a.place(0, -60, 0);
    a.run(0.2);
    expect(why(friend.id)).toBe('friendFar');
    c.hurt(friend.id, 1e6);
    expect(why(friend.id)).toBe('targetDead');
  });

  it('at once costs nothing, comes by the healer’s own health, and waits', () => {
    const { c, me, friend } = ward({ me: 0.9, friend: 0.9 });
    const { mana } = me;
    expect(c.cast('player', 'instantHeal', friend.id)).toBe(true);
    expect(me.mana).toBe(mana);
    expect(friend.health - Math.round(friend.full * 0.1)).toBeCloseTo(me.full * 0.55, -1);
    expect(c.checkSpell('player', 'instantHeal', friend.id)?.reason).toBe('cooldown');
  });

  it('at once for whom nothing ails is not spent', () => {
    const { c } = ward();
    c.cast('player', 'instantGroupHeal');
    expect(c.checkSpell('player', 'instantGroupHeal')).toBeNull();
  });

  it('for the group reaches both; spread, it lifts the most hurt first', () => {
    const one = ward({ me: 0.4, friend: 0.4 });
    one.c.cast('player', 'groupHeal');
    one.run(3);
    expect(new Set(one.healed().map((e) => e.target)).size).toBe(2);
    const two = ward({ me: 0.1, friend: 0.8 });
    two.c.cast('player', 'spreadHeal');
    two.run(4);
    const got = new Map(two.healed().map((e) => [e.target, e.amount]));
    const [, hi] = two.me.spec.spells!.find((s) => s.id === 'spreadHeal')!.heals!.points!;
    expect(got.get(two.friend.id)!).toBeGreaterThan(hi * 0.9);
    expect(got.get(two.friend.id)!).toBeLessThanOrEqual(2 * hi);
    expect(got.get('player') ?? 0).toBeLessThan(got.get(two.friend.id)! / 2);
  });

  it('angers whoever is angry at the healed one, by half of it', () => {
    const { a, c, me, friend, healed, run } = ward({ me: 0, friend: 0.6 });
    a.spawn('rovare', 0, 25, { count: 1, level: 30 } as never);
    const foe = c.get(a.foes.all.find((f) => f.id !== friend.id)!.id);
    // It would protect the player and take a share of what the heal draws (WP-2.220).
    friend.cares.protect = null;
    foe.anger.set(friend.id, 500);
    c.cast('player', 'instantHeal', friend.id);
    expect(foe.anger.get('player')).toBeCloseTo(COMBAT.anger.heal * Math.floor(me.full * 0.55), -1);
    run(0.1);
    expect(healed()).toHaveLength(1);
    expect(me.inCombat).toBe(true);
  });
});

describe('raising', () => {
  it('stands a fallen friend up with its shares, for half the healer’s mana, and it fights on', () => {
    const { a, c, me, friend, run } = ward();
    const why = () => c.checkSpell('player', 'raise', friend.id)?.reason;
    expect(why()).toBe('noneFallen');
    expect(c.checkSpell('player', 'raise')?.reason).toBe('noneFallen');
    c.hurt(friend.id, 1e6);
    run(10);
    const foe = a.foes.find(friend.id)!;
    expect(foe.state).toBe('dead');
    expect(why()).toBeUndefined();
    const had = me.mana;
    c.cast('player', 'raise', friend.id);
    run(4.2);
    expect(friend.dead).toBe(false);
    expect(friend.health / friend.full).toBeCloseTo(0.5, 2);
    expect(foe.state).toBe('rest');
    expect(had - me.mana).toBeGreaterThan(0.45 * me.spec.mana!);
    expect(a.events.find((e) => e.type === 'revive')).toMatchObject({
      by: 'player',
      spell: 'raise',
    });
  });

  it('leaves one sick for 60 s, for 30 when raised whole, and not at all below level 6', () => {
    const { c, friend, run } = ward();
    const raise = (health: number) => {
      c.hurt(friend.id, 1e6);
      c.revive(friend.id, { by: 'player', spell: 'raise', health, mana: 0 });
      return friend.sickUntil - c.time;
    };
    expect(raise(0.5)).toBe(60);
    expect(c.worth(friend)).toBeCloseTo(0.7, 9);
    expect(raise(1)).toBe(30);
    run(30.1);
    expect(c.worth(friend)).toBe(1);
    raise(0.5);
    c.revive(friend.id);
    expect(c.worth(friend)).toBe(1);
    (friend.spec as { level: number }).level = 5;
    raise(0.5);
    expect(c.worth(friend)).toBe(1);
  });

  it('gives more by the rank, and comes at level 10', () => {
    const at = (level: number) =>
      healsOf({ ...HEALER, level }).find((s) => s.id === 'raise')?.raises;
    expect(at(9)).toBeUndefined();
    expect(at(10)).toEqual({ health: 0.1, mana: 0 });
    expect(at(15)).toEqual({ health: 0.3, mana: 0.1 });
    expect(at(50)).toEqual({ health: 1, mana: 0.5 });
  });
});
