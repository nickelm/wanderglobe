/** The casters' curses, armor, wards and travel chant (WP-2.213; P-066, part E). */
import { describe, expect, it } from 'vitest';
import { charmsOf, CLASS_IDS, manaOf, quickCastAt, spellsOf } from '../src/game/classes';
import type { Build, CharmId, Enchantment } from '../src/game/classes';
import { charmOffered, COMBAT } from '../src/game/combat';
import type { CombatEvent, CombatNumbers } from '../src/game/combat';
import { armorFactor, attributesOf, weakened } from '../src/game/rules';
import { DT, foesArena } from './foesArena';

const MAGE: Build = { class: 'mage', level: 30, trains: 'binding' };
const SUMMONER: Build = { class: 'summoner', level: 30, trains: 'binding' };
/** No blow breaks off a cast. */
const CALM: CombatNumbers = {
  ...COMBAT,
  casting: { ...COMBAT.casting, interrupted: { ...COMBAT.casting.interrupted, chance: -1 } },
};

const charm = (of: Build, id: CharmId) => charmsOf(of).find((s) => s.id === id);
/** What a charm does, as the kind that is asked for. */
function does<K extends Enchantment['kind']>(of: Build, id: CharmId, kind: K) {
  const d = charm(of, id)?.does;
  if (d?.kind !== kind) throw new Error(`${id} of ${of.class} ${of.level} is no ${kind}`);
  return d as Extract<Enchantment, { kind: K }>;
}

function duel(of: Build = MAGE, far = 15) {
  const a = foesArena(undefined, { combat: CALM });
  a.place(0, 0, 0);
  const { combat: c, player } = a;
  c.protect('player', { armor: { weight: 'cloth', level: of.level } }, of.level);
  c.learn('player', [...spellsOf(of), ...charmsOf(of)], manaOf(of), quickCastAt(of));
  const plain = c.playerSpec('foe', 'Foe');
  c.add({ ...plain, side: 'hostile', level: of.level, health: 5000 });
  c.add({ ...plain, id: 'friend', name: 'Friend', side: 'player', health: 5000 });
  const put = (id: string, m: number) =>
    c.pose(id, player.feet.clone().addScaled(player.forward, m), Math.PI);
  put('foe', far);
  put('friend', -4);
  a.run(0.5);
  c.select('player', 'foe');
  a.events.length = 0;
  const told = <T extends CombatEvent['type']>(type: T) =>
    a.events.filter((e): e is Extract<CombatEvent, { type: T }> => e.type === type);
  /** The foe strikes the player once; what came of it. */
  const strike = (at = 'player') => {
    a.events.length = 0;
    c.select('foe', at);
    c.get('foe').swingAt = c.time;
    a.runUntil(3, () =>
      a.events.some((e) => (e.type === 'hit' || e.type === 'miss') && e.id === 'foe'),
    );
    c.clear('foe');
    return a.events.find((e) => (e.type === 'hit' || e.type === 'miss') && e.id === 'foe')!;
  };
  return { ...a, foe: c.get('foe'), friend: c.get('friend'), put, told, strike };
}

describe('the charms of the two casters', () => {
  const ids = (of: Build) => charmsOf(of).map((s) => s.id);

  it('are theirs alone, by level or by the line they train', () => {
    for (const id of CLASS_IDS)
      if (id !== 'mage' && id !== 'summoner')
        // The Hunter's burst of running is no spell (`shots.test.ts`).
        expect(ids({ class: id, level: 50 })).toEqual(
          // Nor is the Healer's chant for the road only a Runemaster's (`strengths.test.ts`).
          id === 'archer' ? ['burst'] : id === 'priest' ? ['travel'] : [],
        );
    expect(ids({ class: 'mage', level: 1 })).toEqual(['weakness']);
    expect(ids({ class: 'mage', level: 50, trains: 'bolts' })).toEqual([
      'weakness',
      'clumsiness',
      'shardArmor',
      'travel',
    ]);
    expect(ids(MAGE)).toContain('ward');
    expect(ids(SUMMONER)).toEqual(['weakness', 'clumsiness', 'sloth', 'shardArmor', 'ward']);
    expect(ids({ ...SUMMONER, trains: 'strikes' })).not.toContain('sloth');
    expect(ids({ ...SUMMONER, level: 18 })).not.toContain('ward');
  });

  it('lie where the original’s many versions do', () => {
    const near = (x: number, y: number, by: number) =>
      expect(Math.abs(x - y)).toBeLessThanOrEqual(by);
    const at = (level: number): Build => ({ class: 'mage', level });
    const strength = [
      [1, 10, 1],
      [5, 14, 3],
      [11, 18, 6],
      [17, 23, 9],
      [25, 30, 13],
      [33, 36, 17],
      [45, 46, 23],
    ];
    for (const [level, points] of strength)
      near(does(at(level), 'weakness', 'curse').points, points, 1);
    const dexterity = [
      [4, 13],
      [6, 14],
      [9, 17],
      [13, 20],
      [18, 24],
      [25, 30],
      [36, 38],
      [46, 46],
    ];
    for (const [level, points] of dexterity)
      near(does(at(level), 'clumsiness', 'curse').points, points, 1);
    // Five points a level, of which armor counts a fifth.
    for (const [level, points] of [
      [14, 75],
      [18, 95],
      [24, 124],
      [32, 162],
      [42, 211],
      [50, 250],
    ])
      near(does(at(level), 'shardArmor', 'armor').factor, points / 5, 1);
    expect([29, 30, 41, 50].map((l) => does(at(l), 'shardArmor', 'armor').absorbs)).toEqual([
      0, 0.05, 0.1, 0.1,
    ]);
    for (const [level, speed] of [
      [5, 1.26],
      [15, 1.33],
      [25, 1.41],
      [35, 1.48],
      [45, 1.56],
      [50, 1.56],
    ])
      near(does(at(level), 'travel', 'travel').speed, speed, 0.01);
    const swings = [
      [7, 14, 42],
      [9, 15, 45],
      [12, 17, 51],
      [16, 19, 58],
      [23, 23, 70],
      [30, 28, 82],
      [38, 32, 96],
      [48, 38, 114],
    ];
    for (const [rank, share, lasts] of swings) {
      const sloth = does({ ...SUMMONER, level: rank }, 'sloth', 'sloth');
      near(100 * sloth.share, share, 1);
      near(sloth.lasts, lasts, 1);
    }
  });

  it('take a share of a blow by the attribute it goes by', () => {
    const swing = { interval: 3, damage: [10, 10] as const, windup: 0.5, arc: 1 };
    const made = (strength: number, dexterity: number) => ({
      ...swing,
      made: {
        weapons: ['greatsword' as const],
        attributes: { ...attributesOf(null), strength, dexterity },
        perSecond: 10,
      },
    });
    // (1 + 150/200) of (1 + 200/200), and no more of a dexterity it does not go by.
    expect(weakened(made(200, 60), { strength: 50 })).toBeCloseTo(1.75 / 2);
    expect(weakened(made(200, 60), { dexterity: 50 })).toBe(1);
    expect(weakened(swing, { strength: 40 })).toBeCloseTo(1.1 / 1.3);
    // No attribute goes under nothing.
    expect(weakened(swing, { strength: 500 })).toBeCloseTo(1 / 1.3);
  });
});

describe('a curse', () => {
  it('is laid at once, on the move and in the midst of a cast, and again after 5 s', () => {
    const a = duel();
    a.combat.cast('player', 'shardStrike');
    a.run(1);
    const { mana } = a.player;
    expect(a.combat.cast('player', 'weakness')).toBe(true);
    expect(mana - a.player.mana).toBe(charm(MAGE, 'weakness')!.mana);
    expect(a.player.casting?.spell.id).toBe('shardStrike');
    expect(a.combat.checkSpell('player', 'weakness')?.reason).toBe('cooldown');
    a.player.movedAt = a.combat.time;
    expect(a.combat.cast('player', 'clumsiness')).toBe(true);
    expect(a.foe.charmed.less(a.combat.time)).toEqual({ strength: 34, dexterity: 34 });
    a.run(61);
    expect(a.foe.charmed.less(a.combat.time)).toBeNull();
  });

  it('begins a fight, angers the foe, and needs one in reach', () => {
    const a = duel();
    a.put('foe', 31.5);
    expect(a.combat.checkSpell('player', 'weakness')?.reason).toBe('range');
    a.put('foe', 20);
    a.combat.cast('player', 'weakness');
    a.run(DT);
    expect([a.player.inCombat, a.foe.inCombat]).toEqual([true, true]);
    expect(a.combat.angriest('foe')).toBe('player');
  });

  it('of weakness makes its blows the lighter', () => {
    const mean = (cursed: boolean) => {
      const a = duel(MAGE, 1.5);
      let sum = 0;
      for (let i = 0; i < 40; i++) {
        if (cursed) a.foe.charmed.curses.strength = { points: 34, until: Infinity };
        const e = a.strike();
        a.player.health = a.player.full;
        if (e.type === 'hit') sum += e.amount;
      }
      return sum;
    };
    expect(mean(true)).toBeLessThan(0.97 * mean(false));
  });

  it('of sloth makes its swing the longer, and a weaker one does not take its place', () => {
    const a = duel(SUMMONER);
    a.combat.cast('player', 'sloth');
    expect(a.combat.hasteOf(a.foe)).toBeCloseTo(-0.274);
    a.foe.sluggish = 0.35;
    a.run(6);
    a.combat.cast('player', 'sloth');
    expect(a.combat.hasteOf(a.foe)).toBeCloseTo(-0.35);
  });

  it('wakes a resting foe', () => {
    const a = foesArena();
    a.place(0, 0, 0);
    a.combat.learn('player', charmsOf(MAGE), manaOf(MAGE));
    a.spawn('draug', 0, 25);
    a.run(0.3);
    const [foe] = a.foes.all;
    a.pc.heading = Math.atan2(a.at(foe).x - a.at().x, a.at(foe).y - a.at().y);
    a.run(0.1);
    a.combat.select('player', foe.id);
    expect(foe.fighting).toBe(false);
    expect(a.combat.cast('player', 'weakness')).toBe(true);
    a.run(0.5);
    expect(foe.state).not.toBe('dormant');
  });
});

describe('armor and wards', () => {
  it('make cloth worth leather at the last level, and more where it is hardened', () => {
    const { factor } = does({ class: 'mage', level: 50 }, 'shardArmor', 'armor');
    const bare = armorFactor({ weight: 'cloth', level: 50 }, 50);
    expect(armorFactor({ weight: 'cloth', level: 50 }, 50, { factor, absorbs: 0.1 })).toBeCloseTo(
      1,
    );
    expect(bare).toBeGreaterThan(1.8);
  });

  it('are cast on oneself, without a target, and lie there for 20 min', () => {
    const a = duel(MAGE, 1.5);
    a.combat.clear('player');
    expect(a.combat.cast('player', 'shardArmor')).toBe(true);
    a.run(4);
    expect(a.told('castEnd').map((e) => e.how)).toEqual(['done']);
    expect(a.player.charmed.over(a.combat.time)).toBeDefined();
    expect(a.player.inCombat).toBe(false);
    expect(a.player.charmed.over(a.combat.time + 1201)).toBeUndefined();
  });

  it('turn one blow and are gone', () => {
    const a = duel(SUMMONER, 1.5);
    a.combat.cast('player', 'ward');
    a.run(5);
    const { health } = a.player;
    const first = a.strike();
    expect(first.type === 'miss' && first.reason).toBe('turned');
    expect(a.player.health).toBe(health);
    expect(a.strike().type).toBe('hit');
    // The Spiritmaster's is for itself alone.
    expect(a.friend.charmed.ward).toBe(-Infinity);
  });

  it('let a spell through', () => {
    const a = duel();
    a.foe.charmed.ward = Infinity;
    a.combat.cast('player', 'shardStrike');
    a.run(3);
    expect(a.foe.health).toBeLessThan(5000);
    expect(a.foe.charmed.ward).toBe(Infinity);
  });

  it('go to a friend from rank 16, and are a chant from 26 while the mana lasts', () => {
    const b = duel({ ...MAGE, level: 20 });
    b.combat.cast('player', 'ward');
    b.run(5);
    expect(b.friend.charmed.ward).toBeGreaterThan(b.combat.time);
    expect(b.player.charmed.chant).toBeNull();

    const a = duel(MAGE, 1.5);
    a.combat.cast('player', 'ward');
    a.run(5);
    expect([a.strike().type, a.strike().type]).toEqual(['miss', 'hit']);
    a.run(10);
    a.put('friend', 0.3);
    expect(a.strike('friend').type).toBe('miss');
    expect(a.strike().type).toBe('miss');
    a.player.mana = 0;
    (a.player.spec as { mana?: number }).mana = 1;
    a.run(11);
    expect(a.player.charmed.chant).toBeNull();
    expect(a.told('enchant').at(-1)?.on).toBe(false);
  });

  it('are gone with their caster’s fall', () => {
    const a = duel(MAGE);
    a.combat.cast('player', 'shardArmor');
    a.combat.cast('player', 'ward');
    a.run(9);
    expect(a.player.charmed.chant).not.toBeNull();
    a.combat.hurt('player', 1e6);
    expect(a.player.charmed.chant).toBeNull();
    expect(a.player.charmed.over(a.combat.time)).toBeUndefined();
    expect(a.player.charmed.ward).toBe(-Infinity);
  });
});

describe('the travel chant', () => {
  it('makes its singer and a friend near faster until they fight, and ends when asked again', () => {
    const a = duel();
    const speed = does(MAGE, 'travel', 'travel').speed;
    const of = () => [a.player, a.friend, a.foe].map((f) => f.speedFactor(a.combat.time));
    a.combat.cast('player', 'travel');
    a.run(4);
    expect(of()).toEqual([speed, speed, 1]);
    a.run(30);
    expect(of()).toEqual([speed, speed, 1]);
    expect(a.combat.cast('player', 'travel')).toBe(true);
    expect(a.player.speedFactor(a.combat.time)).toBe(1);
    a.combat.cast('player', 'travel');
    a.run(4);
    a.combat.cast('player', 'weakness');
    a.run(2 * DT);
    expect(a.player.speedFactor(a.combat.time)).toBe(1);
    expect(a.player.charmed.chant).toBeNull();
    expect(a.combat.checkSpell('player', 'travel')?.reason).toBe('fighting');
  });
});

describe('what a place of the bar offers', () => {
  it('is the charm that is not there yet, then the one that ends first', () => {
    const a = duel(SUMMONER);
    const offer = (slot: 'curse' | 'ward' | 'travel') =>
      charmOffered(a.player, a.foe, slot, a.combat.time)?.id;
    const seen = [offer('curse')];
    for (let i = 0; i < 3; i++) {
      a.combat.cast('player', offer('curse')!);
      a.run(0.1);
      seen.push(offer('curse'));
    }
    expect(seen).toEqual(['weakness', 'clumsiness', 'sloth', 'weakness']);
    expect(offer('ward')).toBe('shardArmor');
    a.combat.cast('player', 'shardArmor');
    a.run(4);
    expect(offer('ward')).toBe('ward');
    expect(offer('travel')).toBeUndefined();
    // With the armor on and the chant sung, it is the chant that the button ends.
    const b = duel(MAGE);
    b.combat.cast('player', 'shardArmor');
    b.run(4);
    b.combat.cast('player', 'ward');
    b.run(5);
    expect(charmOffered(b.player, null, 'ward', b.combat.time)?.id).toBe('ward');
  });
});
