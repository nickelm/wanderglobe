/** What makes a friend stronger (WP-2.219; P-066, part F): the ladders, who has what, and what it does. */
import { describe, expect, it } from 'vitest';
import {
  charmsOf,
  CLASS_IDS,
  concentrationFor,
  concentrationOf,
  healsOf,
  manaOf,
  STRENGTHS,
  strengthsAt,
  strengthsOf,
} from '../src/game/classes';
import type { Build, Gifts, SpellId, StrengthId } from '../src/game/classes';
import { COMBAT, wanting } from '../src/game/combat';
import type { CombatEvent } from '../src/game/combat';
import { foesArena } from './foesArena';

const HELPER: Build = { class: 'priest', level: 30, trains: 'strengthening' };
const FRID: Build = { class: 'priest', level: 30, trains: 'frid' };
const MAGE: Build = { class: 'mage', level: 30, trains: 'strikes' };

/** The versions of the maker's class pages and OpenDAoC: from which level or rank, how much, for what. */
type Rungs = readonly (readonly [from: number, gives: number, costs: number | null])[];
const LADDERS: Partial<
  Record<StrengthId, { of: Build; gift: keyof Gifts; scale: number; rungs: Rungs }>
> = {
  lendArmor: {
    of: HELPER,
    gift: 'armor',
    scale: 5,
    rungs: [
      [1, 11, 1],
      [5, 15, 2],
      [10, 20, 4],
      [16, 26, 6],
      [22, 32, 8],
      [31, 41, 11],
      [42, 52, 15],
    ],
  },
  lendStrength: {
    of: HELPER,
    gift: 'strength',
    scale: 1,
    rungs: [
      [2, 11, 1],
      [4, 13, 2],
      [8, 16, 3],
      [13, 20, 5],
      [18, 24, 6],
      [25, 30, 9],
      [33, 36, 12],
      [43, 44, 16],
    ],
  },
  lendConstitution: {
    of: HELPER,
    gift: 'constitution',
    scale: 1,
    rungs: [
      [3, 12, 1],
      [9, 17, 3],
      [14, 21, 5],
      [20, 26, 7],
      [29, 33, 10],
      [38, 40, 14],
      [47, 47, 17],
    ],
  },
  lendDexterity: {
    of: HELPER,
    gift: 'dexterity',
    scale: 1,
    rungs: [
      [11, 18, 4],
      [15, 22, 5],
      [21, 26, 7],
      [28, 32, 10],
      [37, 39, 13],
      [48, 48, 18],
    ],
  },
  hardArmor: {
    of: HELPER,
    gift: 'armor',
    scale: 5,
    rungs: [
      [6, 20, 4],
      [12, 27, 8],
      [18, 35, 12],
      [25, 43, 17],
      [34, 55, 24],
      [44, 67, 32],
    ],
  },
  haste: {
    of: HELPER,
    gift: 'haste',
    scale: 100,
    rungs: [
      [2, 8, 1],
      [10, 10, 4],
      [20, 12, 7],
      [31, 15, 11],
      [40, 17, 14],
      [50, 20, 19],
    ],
  },
  ownMight: {
    of: HELPER,
    gift: 'strength',
    scale: 1,
    rungs: [
      [8, 24, null],
      [19, 37, null],
      [28, 48, null],
      [34, 55, null],
      [42, 64, null],
      [49, 73, null],
    ],
  },
  ownEdge: {
    of: HELPER,
    gift: 'edge',
    scale: 1,
    rungs: [
      [1, 1, 1],
      [4, 1.6, 2],
      [7, 2.3, 3],
      [11, 3.1, 4],
      [16, 4.2, 6],
      [22, 5.4, 8],
      [30, 7.1, 11],
      [39, 9, 14],
      [49, 11.1, 18],
    ],
  },
  thorns: {
    of: HELPER,
    gift: 'thorns',
    scale: 1,
    rungs: [
      [6, 2.2, null],
      [13, 3.5, null],
      [21, 5.2, null],
      [29, 6.9, null],
      [43, 9.8, null],
      [48, 10.9, null],
    ],
  },
  groupHaste: {
    of: FRID,
    gift: 'haste',
    scale: 100,
    rungs: [
      [18, 24, 17],
      [26, 28, 24],
      [32, 31, 30],
      [44, 37, 42],
    ],
  },
  keenEdge: {
    of: MAGE,
    gift: 'edge',
    scale: 1,
    rungs: [
      [5, 1.8, 4],
      [11, 3.1, 7],
      [18, 4.6, 11],
      [24, 5.8, 15],
      [31, 7.3, 19],
      [39, 9, 25],
      [49, 11.1, 32],
    ],
  },
};

const at = (of: Build, id: StrengthId) => strengthsAt(of, 200).find((s) => s.id === id);

function group(of: Build = HELPER) {
  const a = foesArena();
  a.place(0, 0, 0);
  const { combat: c, player } = a;
  const learn = (b: Build) =>
    c.learn(
      'player',
      [...healsOf(b), ...charmsOf(b), ...strengthsOf(b)],
      manaOf(b),
      false,
      concentrationFor(b),
    );
  c.protect('player', { armor: { weight: 'cloth', level: of.level } }, of.level);
  learn(of);
  const plain = c.playerSpec('foe', 'Foe');
  const swing = { interval: 3, damage: [100, 100] as [number, number], windup: 0.3, arc: 2 };
  c.add({ ...plain, side: 'hostile', level: of.level, health: 5000, swing });
  c.add({
    ...plain,
    id: 'friend',
    name: 'Friend',
    side: 'player',
    level: of.level,
    health: 1000,
    swing,
  });
  const put = (id: string, m: number) =>
    c.pose(id, player.feet.clone().addScaled(player.forward, m), m > 0 ? Math.PI : 0);
  put('foe', 15);
  put('friend', -4);
  a.run(0.5);
  const cast = (id: SpellId, friend: string | null = null) => {
    const ok = c.cast('player', id, friend);
    a.runUntil(8, () => c.get('player').casting === null);
    return ok;
  };
  const refused = () =>
    a.events.findLast((e): e is Extract<CombatEvent, { type: 'refused' }> => e.type === 'refused')
      ?.reason;
  const gifts = (id = 'friend') => c.get(id).charmed.strengths.gifts;
  return {
    ...a,
    c,
    me: c.get('player'),
    friend: c.get('friend'),
    foe: c.get('foe'),
    put,
    cast,
    learn,
    refused,
    gifts,
  };
}

describe('the strengthening spells', () => {
  it('follow every version of the original, by one spell that grows', () => {
    for (const [id, { gift, scale, rungs }] of Object.entries(LADDERS))
      for (const [from, gives, costs] of rungs) {
        const s = STRENGTHS[id as StrengthId].of(from, 200);
        const got = scale * s.does.gives[gift]!;
        // Within a twentieth, or one of its points where they are whole.
        const slack = Math.max(0.05 * gives, scale === 1 && gives < 12 ? 0.15 : 1.01);
        expect(Math.abs(got - gives), `${id} at ${from}: ${got} for ${gives}`).toBeLessThanOrEqual(
          slack,
        );
        if (costs === null) expect(s.mana).toBe(20);
        else
          expect(
            Math.abs((s.does.holds ?? s.mana) - costs),
            `${id} at ${from} costs`,
          ).toBeLessThanOrEqual(1);
      }
  });

  it('begin at the first version of each, and are the healers’ and a Runemaster’s', () => {
    for (const [id, { of, rungs }] of Object.entries(LADDERS)) {
      const from = rungs[0]![0];
      if (from > 5) expect(at({ ...of, level: from - 1 }, id as StrengthId), id).toBeUndefined();
    }
    for (const id of CLASS_IDS)
      expect(strengthsOf({ class: id, level: 50, trains: 'strikes' }).length > 0).toBe(
        id === 'priest' || id === 'shaman' || id === 'mage',
      );
    // One who trains to heal has the base ones, and none to hold is no list caster.
    expect(strengthsOf({ class: 'priest', level: 50, trains: 'healing' })).toHaveLength(4);
    expect(concentrationFor(MAGE)).toBe(0);
  });

  it('are held by a concentration that grows with level and piety', () => {
    expect(concentrationOf(50, 100)).toBe(290);
    expect(concentrationOf(1, 50)).toBe(4);
    expect(concentrationFor({ ...HELPER, level: 50 })).toBeGreaterThan(220);
    const g = group();
    g.me.spec.concentration = 12;
    g.cast('lendArmor', 'friend');
    expect(g.c.holding('player')).toBe(at(HELPER, 'lendArmor')!.does.holds);
    expect(g.c.checkSpell('player', 'haste', 'friend')).toEqual({ reason: 'concentration' });
    // The same on the same one is no more to hold.
    g.me.spec.concentration = g.c.holding('player');
    expect(g.c.checkSpell('player', 'lendArmor', 'friend')).toBeNull();
  });

  it('go to a friend or oneself, never to a foe, and cost no mana to hold', () => {
    const g = group();
    g.c.select('player', 'foe');
    g.spawn('huskarl', 0, 6, { count: 1, level: 30, friendOf: 'player' } as never);
    const ally = g.foes.all[0]!;
    g.run(0.3);
    g.cast('lendStrength', ally.id);
    // A friend that rests takes it for no attack.
    expect(g.c.get(ally.id).target).not.toBe('player');
    expect(g.gifts(ally.id).strength).toBe(34);
    g.cast('lendStrength', 'friend');
    expect(g.gifts().strength).toBe(34);
    expect(g.me.mana).toBe(manaOf(HELPER));
    g.cast('lendStrength');
    expect(g.gifts('player').strength).toBe(34);
    expect(g.gifts('foe')).toEqual({});
    expect(g.c.checkSpell('player', 'lendStrength', 'foe')).not.toBeNull();
    expect(g.me.inCombat || g.friend.inCombat).toBe(false);
  });

  it('give strength, health, armor and a shorter swing', () => {
    const g = group();
    const [health, every] = [g.friend.full, g.c.hasteOf(g.friend)];
    for (const id of ['lendConstitution', 'haste', 'lendArmor', 'hardArmor'] as const)
      g.cast(id, 'friend');
    const { constitution, armor } = g.gifts();
    expect(g.friend.full).toBe(Math.floor(health * (1 + constitution! / 210)));
    g.friend.health = g.friend.full;
    expect(g.c.hasteOf(g.friend) - every).toBeCloseTo(0.1495, 4);
    const own = (id: StrengthId) => at(HELPER, id)!.does.gives.armor!;
    expect(armor).toBeCloseTo(own('lendArmor') + own('hardArmor'));
    expect(g.friend.charmed.over(g.c.time)).toEqual({ factor: armor, absorbs: 0 });
    // Strength is what a curse takes from.
    g.cast('lendStrength', 'friend');
    g.friend.charmed.curses.strength = { points: 34, until: Infinity };
    expect(g.friend.charmed.less(g.c.time)).toBeNull();
    // And health goes back with what gave it.
    g.learn({ class: 'priest', level: 1 });
    expect(g.friend.health).toBe(health);
  });

  it('end with their caster, are not felt far from it, and come back', () => {
    const g = group();
    g.cast('lendStrength', 'friend');
    g.put('friend', -120);
    g.run(0.2);
    expect(g.gifts().strength).toBeUndefined();
    expect(g.c.holding('player')).toBeGreaterThan(0);
    g.put('friend', -4);
    g.run(0.2);
    expect(g.gifts().strength).toBe(34);
    g.learn({ class: 'priest', level: 1 });
    expect(g.gifts()).toEqual({});
    g.learn(HELPER);
    g.cast('lendStrength', 'friend');
    g.me.dead = true;
    g.run(0.2);
    expect(g.gifts()).toEqual({});
  });

  it('haste a whole group for 20 s, the greater of two hastes', () => {
    const g = group(FRID);
    g.friend.charmed.strengths.lay(
      strengthsOf(HELPER).find((s) => s.id === 'haste')!,
      'player',
      g.c.time,
    );
    const mana = g.me.mana;
    g.cast('groupHaste');
    expect(g.me.mana).toBeLessThan(mana);
    expect(g.gifts('player').haste).toBeCloseTo(0.3);
    expect(g.gifts().haste).toBeCloseTo(0.3);
    g.run(20.5);
    expect(g.gifts('player').haste).toBeUndefined();
  });

  it('add to what a blow does by the second of its swing, and to what a striker takes', () => {
    const g = group();
    const lay = (to: typeof g.friend, id: StrengthId, of = HELPER) =>
      to.charmed.strengths.lay(
        strengthsOf(of).find((s) => s.id === id)!,
        'player',
        g.c.time,
      );
    lay(g.friend, 'keenEdge', MAGE);
    lay(g.foe, 'thorns');
    g.put('friend', 13);
    g.put('foe', 11.5);
    g.c.pose('friend', g.friend.feet.clone(), Math.PI);
    g.c.pose('foe', g.foe.feet.clone(), 0);
    g.events.length = 0;
    g.c.select('friend', 'foe');
    g.runUntil(
      40,
      () => g.events.filter((e) => e.type === 'hit' && e.spell === 'thorns').length >= 5,
    );
    const hits = (spell?: SpellId) =>
      g.events.filter(
        (e): e is Extract<CombatEvent, { type: 'hit' }> => e.type === 'hit' && e.spell === spell,
      );
    const [edge, thorns] = [hits('keenEdge'), hits('thorns')];
    expect(edge.length).toBe(thorns.length);
    for (const [all, id, of, who] of [
      [edge, 'keenEdge', MAGE, 'foe'],
      [thorns, 'thorns', HELPER, 'friend'],
    ] as const)
      for (const h of all) {
        const mean = 3 * (at(of, id)!.does.gives.edge ?? at(of, id)!.does.gives.thorns!);
        expect(h.target).toBe(who);
        expect(h.amount).toBeGreaterThanOrEqual(Math.floor(0.75 * mean));
        expect(h.amount).toBeLessThanOrEqual(Math.ceil(1.25 * mean));
        expect(h.critical ?? false).toBe(false);
      }
  });

  it('and a Spiritmaster gives a friend its own health, twice what it loses', () => {
    const of: Build = { class: 'summoner', level: 46, trains: 'binding' };
    expect(healsOf({ ...of, level: 10 })).toEqual([]);
    for (const [rank, percent, mana] of [
      [11, 5, 6],
      [17, 7, 8],
      [21, 9, 10],
      [27, 11, 13],
      [32, 13, 16],
      [37, 15, 19],
      [46, 19, 24],
    ] as const) {
      const s = healsOf({ ...of, level: rank })[0]!;
      expect(Math.abs(50 * s.heals!.share! - percent)).toBeLessThan(0.51);
      expect(Math.abs(s.mana - mana)).toBeLessThanOrEqual(1);
    }
    const g = group(of);
    g.friend.health = 100;
    const lost = Math.floor((healsOf(of)[0]!.heals!.share! * g.me.full) / 2);
    expect(g.cast('giveHealth')).toBe(false);
    g.cast('giveHealth', 'friend');
    expect(g.me.health).toBe(g.me.full - lost);
    expect(g.friend.health - 100).toBeGreaterThanOrEqual(2 * lost);
    // It keeps its last point.
    g.me.health = 11;
    g.me.lastFight = g.friend.lastFight = g.c.time;
    const had = g.friend.health;
    g.cast('giveHealth', 'friend');
    expect(g.me.health).toBeGreaterThanOrEqual(1);
    expect(g.friend.health - had).toBeLessThan(40);
  });

  it('or raises a fallen one, where it trains its companion', () => {
    const of: Build = { class: 'summoner', level: 23, trains: 'companion' };
    expect(healsOf({ ...of, level: 22 })).toEqual([]);
    const g = group(of);
    g.friend.dead = true;
    expect(g.cast('raise', 'friend')).toBe(true);
    expect(g.me.mana).toBe(manaOf(of) - Math.round(manaOf(of) / 2));
    expect(g.friend.dead).toBe(false);
    expect(g.friend.health).toBe(100);
  });

  it('count a second edge by half', () => {
    const g = group();
    const [own, mage] = [HELPER, MAGE].map((of) =>
      strengthsOf(of).find((s) => s.does?.kind === 'strengthen' && s.does.gives.edge)!,
    );
    g.me.charmed.strengths.lay(own!, 'player', 0);
    g.me.charmed.strengths.lay(mage!, 'friend', 0);
    expect(g.gifts('player').edge).toBeCloseTo(1.5 * 7.1);
  });

  it('are offered one after another, friends first, until none is wanting', () => {
    const g = group();
    const given: string[] = [];
    for (let i = 0; i < 40; i++) {
      const next = wanting(g.me, [g.friend], g.c.time);
      if (!next) break;
      given.push(`${next.spell.id} ${next.friend ?? 'self'}`);
      expect(g.cast(next.spell.id, next.friend), g.refused()).toBe(true);
    }
    expect(given[0]).toBe('haste friend');
    expect(given).toHaveLength(6 + 9);
    expect(new Set(given).size).toBe(15);
    expect(g.c.holding('player')).toBeLessThanOrEqual(concentrationFor(HELPER));
    expect(COMBAT.casting.friends).toBeGreaterThan(4);
  });
});
