/**
 * The rules of attributes and swings (WP-2.172, `src/game/rules/`): each formula against figures
 * worked by hand from P-057, which has them from Dark Age of Camelot's; the tables whole; the two
 * gifts of a rage worth the same; critical hits and the spread as the combat rolls them; what a
 * swing's account says; and every fighter there is, never under the floor and with the weapons that
 * are seen in its hands.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rng, Vec3d } from '@nickelm/wanderglobe/core';
import { PEOPLES, peopleById } from '../src/game/character/peoples';
import {
  Combat,
  COMBAT,
  IN_SHAPE,
  NO_SHAPE,
  playerSwing,
  SHAPE_GIFTS,
  SHAPE_RULE,
  ShapeClock,
} from '../src/game/combat';
import type { CombatEvent } from '../src/game/combat';
import {
  FOE_KIND_IDS,
  foeKind,
  foeOutfit,
  FOES,
  foeSwing,
  foeVariant,
  foeWeapons,
} from '../src/game/foes';
import { heldWeapons, ITEM_TYPES, partCatalog, phonemeNameSource } from '../src/game/items';
import type { Part } from '../src/game/items';
import {
  ATTRIBUTE_IDS,
  attributeFactor,
  attributeFor,
  attributesOf,
  criticalFactor,
  explainSwing,
  hasted,
  isWeapon,
  meanBlow,
  PEOPLE_ATTRIBUTES,
  quicknessFactor,
  RULES,
  speedOf,
  SPREAD,
  swingTime,
  WEAPONS,
  weaponDamage,
  weaponSeconds,
  weaponSwing,
} from '../src/game/rules';
import type { WeaponRule, WeaponTypeId } from '../src/game/rules';
import { JATTEVARG, WOLVES } from '../src/game/wolves';
import { foesArena, testLayout } from './foesArena';

const SEED = 1983;
const TYPES = Object.keys(WEAPONS) as WeaponTypeId[];
const ONE_HANDED: WeaponTypeId[] = ['dagger', 'sword', 'axe', 'mace'];
/** Every way to hold weapons: each alone, and each two of one hand. */
const HANDS: WeaponTypeId[][] = [
  ...TYPES.map((t) => [t]),
  ...ONE_HANDED.flatMap((a) => ONE_HANDED.map((b) => [a, b])),
];
const HOW = { windup: 0.5, arc: Math.PI };
const human = attributesOf('human');

describe('the tables', () => {
  it('have the eight attributes and P-057’s points, 480 for every people', () => {
    expect(ATTRIBUTE_IDS).toHaveLength(8);
    expect(ATTRIBUTE_IDS).not.toContain('wisdom');
    expect(Object.keys(PEOPLE_ATTRIBUTES).sort()).toEqual(PEOPLES.map((p) => p.id).sort());
    const line = (id: string) => ATTRIBUTE_IDS.map((a) => attributesOf(id)[a]);
    expect(line('human')).toEqual([60, 60, 60, 60, 60, 60, 60, 60]);
    expect(line('dvarg')).toEqual([60, 80, 50, 50, 60, 60, 60, 60]);
    expect(line('alv')).toEqual([40, 40, 75, 75, 70, 60, 60, 60]);
    expect(line('troll')).toEqual([100, 70, 35, 35, 60, 60, 60, 60]);
    expect(line('vatte')).toEqual([50, 50, 70, 70, 60, 60, 60, 60]);
    for (const p of PEOPLES)
      expect(
        line(p.id).reduce((s, x) => s + x, 0),
        p.id,
      ).toBe(480);
    // Nobody's people, or one nobody has written a row for: plain.
    expect(attributesOf(null)).toEqual(human);
    expect(attributesOf('unheard-of')).toEqual(human);
  });

  it('have a speed for every weapon there is, and nothing for what is none', () => {
    const weapons = ITEM_TYPES.filter((t) => t.weaponClass);
    expect(weapons.map((t) => t.id).sort()).toEqual([...TYPES].sort());
    for (const t of weapons) {
      const rule: WeaponRule = WEAPONS[t.id as WeaponTypeId];
      expect(t.speed, t.id).toBe(rule.speed);
      expect(rule.speed, t.id).toBeGreaterThanOrEqual(2.4);
      expect(rule.speed, t.id).toBeLessThanOrEqual(5.5);
      const shares = Object.values(rule.by).reduce((s, x) => s + x, 0);
      expect(shares, t.id).toBeCloseTo(1, 9);
      if (t.weaponClass === 'twoHanded') expect(rule.bothHands, t.id).toBe(true);
      if (t.weaponClass === 'oneHanded') expect(rule.bothHands, t.id).toBeUndefined();
    }
    for (const t of ITEM_TYPES.filter((x) => !x.weaponClass)) {
      expect(isWeapon(t.id), t.id).toBe(false);
      expect(t.speed, t.id).toBeUndefined();
    }
    const speed = (t: WeaponTypeId) => WEAPONS[t].speed;
    expect([speed('dagger'), speed('maul')]).toEqual([2.4, 5.5]);
    for (const t of ['sword', 'axe', 'mace'] as const) {
      expect(speed(t)).toBeGreaterThanOrEqual(3.3);
      expect(speed(t)).toBeLessThanOrEqual(3.9);
    }
    for (const t of ['greatsword', 'greataxe'] as const) {
      expect(speed(t)).toBeGreaterThanOrEqual(4.6);
      expect(speed(t)).toBeLessThanOrEqual(5.1);
    }
  });
});

describe('the swing', () => {
  it('is the weapon’s speed by quickness and haste', () => {
    // 4.0 × (1 − 10 / 500) = 3.92.
    expect(swingTime(4, 60)).toBeCloseTo(3.92, 9);
    expect(swingTime(4, 50)).toBe(4);
    // 5.5 × (1 + 15 / 500): a troll is slower than its maul.
    expect(swingTime(5.5, 35)).toBeCloseTo(5.665, 9);
    // 4.0 × (1 − 150 / 500) × (1 − 0.25) = 2.1.
    expect(swingTime(4, 200, 0.25)).toBeCloseTo(2.1, 9);
    // P-057's table, for a människa, calm and with a wolf's third of haste.
    const third = SHAPE_GIFTS.wolf.swift!;
    expect([2.4, 3.6, 5].map((s) => +swingTime(s, 60).toFixed(2))).toEqual([2.35, 3.53, 4.9]);
    expect([2.4, 3.6, 5].map((s) => +swingTime(s, 60, third).toFixed(2))).toEqual([
      1.57, 2.35, 3.27,
    ]);
  });

  it('counts a quickness over 250 as 250', () => {
    expect(quicknessFactor(250)).toBeCloseTo(0.6, 9);
    expect(quicknessFactor(251)).toBe(quicknessFactor(250));
    expect(swingTime(5, 400)).toBeCloseTo(3, 9);
  });

  it('is never under 1.5 s, and adds hastes before it asks', () => {
    expect(RULES.swing.least).toBe(1.5);
    // 2.4 × 0.6 = 1.44.
    expect(swingTime(2.4, 250)).toBe(1.5);
    expect(swingTime(3.6, 60, 0.9)).toBe(1.5);
    expect(hasted(3, 0.25 + 0.15)).toBeCloseTo(1.8, 9);
    expect(hasted(3, 0.7)).toBe(1.5);
    // Slowed by a third: at 0.75 of its rate.
    expect(hasted(3, FOES.rage.spent.haste)).toBeCloseTo(3 / 0.75, 9);
  });

  it('waits the mean of two weapons', () => {
    expect(speedOf(['sword', 'dagger'])).toBeCloseTo(3, 9);
    expect(speedOf(['axe', 'axe'])).toBeCloseTo(3.8, 9);
    expect(
      weaponSwing({ weapons: ['sword', 'dagger'], attributes: human, perSecond: 8 }, HOW).interval,
    ).toBeCloseTo(3 * 0.98, 9);
  });

  it('goes by the very weapon, the quickness, and what is worn, 10% at the most', () => {
    const swing = (speed?: number, gear?: number) =>
      weaponSwing(
        {
          weapons: ['spear'],
          ...(speed && { speeds: [speed] }),
          gear,
          attributes: human,
          perSecond: 8,
        },
        HOW,
      );
    expect(swing().interval).toBeCloseTo(4.7 * 0.98, 9);
    expect(swing(5.4).interval).toBeCloseTo(5.4 * 0.98, 9);
    expect(swing(5.4, 0.04).interval).toBeCloseTo(5.4 * 0.98 * 0.96, 9);
    expect(swing(5.4, 0.3).interval).toBeCloseTo(5.4 * 0.98 * 0.9, 9);
    // The slower one's blow is the heavier, and the gear makes no blow the lighter.
    expect(swing(5.4).damage[0]).toBeGreaterThan(swing(3.9).damage[0] * 1.3);
    expect(swing(5.4, 0.1).damage).toEqual(swing(5.4).damage);
    const told = explainSwing(swing(5.4, 0.1), { haste: 0.2, might: 1, critical: false });
    expect(told.weapons).toEqual([{ type: 'spear', speed: 5.4 }]);
    expect(told.speed + told.quickness!.adds + told.gear.adds + told.haste.adds).toBeCloseTo(
      told.every,
      9,
    );
  });

  it('makes weapons of a kind between the ends of the original’s', () => {
    for (const [id, { speed, speeds }] of Object.entries(WEAPONS)) {
      expect(speed, id).toBeGreaterThanOrEqual(speeds[0]);
      expect(speed, id).toBeLessThanOrEqual(speeds[1]);
    }
  });
});

describe('the blow', () => {
  it('is the damage a second by the speed, the speed’s own part and both hands’', () => {
    // 10 × 4 × (0.94 + 0.12) = 42.4.
    expect(weaponDamage(10, 4)).toBeCloseTo(42.4, 9);
    // 10 × 5 × (0.94 + 0.15) × 1.1 = 59.95; with 40 points of training × 1.3 = 70.85.
    expect(RULES.blow.training).toBe(0);
    expect(weaponDamage(10, 5, true)).toBeCloseTo(59.95, 9);
    expect(weaponDamage(10, 5, true, 40)).toBeCloseTo(70.85, 9);
    // A slow weapon does more a second than a fast one of the same figure.
    expect(weaponDamage(10, 5.5) / 5.5).toBeGreaterThan(weaponDamage(10, 2.4) / 2.4);
  });

  it('goes by an attribute, against one of 60', () => {
    expect(attributeFactor(60)).toBe(1);
    // (1 + 0.5) / 1.3 and (1 + 0.2) / 1.3.
    expect(attributeFactor(100)).toBeCloseTo(1.153846, 6);
    expect(attributeFactor(40)).toBeCloseTo(0.923077, 6);
    const alv = attributesOf('alv');
    expect(attributeFor(['sword'], alv)).toBe(40);
    expect(attributeFor(['greataxe'], alv)).toBe(40);
    expect(attributeFor(['bow'], alv)).toBe(75);
    expect(attributeFor(['staff'], alv)).toBe(75);
    // A troll's maul: 8.3 × 5.5 × 1.105 × 1.1 × 1.153846 = 64.03.
    const troll = { weapons: ['maul'] as const, attributes: attributesOf('troll'), perSecond: 8.3 };
    expect(meanBlow(troll)).toBeCloseTo(64.03, 1);
    // Haste is not in it: neither formula of a blow has it for an argument, and two weapons strike
    // as one of their mean speed: 8 × 3 × (0.94 + 0.09) = 24.72.
    expect(meanBlow({ weapons: ['dagger', 'sword'], attributes: human, perSecond: 8 })).toBeCloseTo(
      24.72,
      9,
    );
  });

  it('lies within a fifth of its mean for one fully trained: 1 to 1.5 about 1.25', () => {
    expect(SPREAD).toBeCloseTo(1 / 5, 12);
    expect((1 - SPREAD) * 1.25).toBeCloseTo(1, 9);
    expect((1 + SPREAD) * 1.25).toBeCloseTo(1.5, 9);
    const made = { weapons: ['axe'] as const, attributes: human, perSecond: 8 };
    const { damage } = weaponSwing(made, HOW);
    expect(damage[0]).toBeCloseTo((meanBlow(made) * 4) / 5, 9);
    expect(damage[1]).toBeCloseTo((meanBlow(made) * 6) / 5, 9);
  });

  it('is of a critical hit 1.1 to 2 times itself, 1.55 on average', () => {
    expect([0, 0.5, 1].map((x) => +criticalFactor(x).toFixed(9))).toEqual([1.1, 1.55, 2]);
  });
});

describe('the player’s swing', () => {
  it('is a plain person’s sword at 66 every 2.4 s, in blows of 97 every 3.53 s', () => {
    const s = playerSwing();
    expect(s).toEqual(playerSwing(['sword'], 'human'));
    expect(s.interval).toBeCloseTo(3.528, 9);
    const blow = (s.damage[0] + s.damage[1]) / 2;
    expect(blow).toBeCloseTo(96.96, 1);
    expect(blow / s.interval).toBeCloseTo(66 / 2.4, 1);
    expect(s).toMatchObject({ windup: COMBAT.weapon.windup, arc: COMBAT.melee.arc });
  });

  it('is of the weapon that is carried and the people that carries it', () => {
    expect(playerSwing(['maul'], 'troll').interval).toBeCloseTo(5.665, 9);
    expect(playerSwing(['dagger'], 'alv').interval).toBeCloseTo(2.4 * 0.95, 9);
    const mean = (w: WeaponTypeId, people: string) => meanBlow(playerSwing([w], people).made!);
    expect(mean('sword', 'troll') / mean('sword', 'human')).toBeCloseTo(1.5 / 1.3, 9);
    expect(mean('bow', 'troll')).toBeLessThan(mean('bow', 'alv'));
  });

  it('gives Strike as much as it had, whatever the weapon', () => {
    const { seconds } = COMBAT.abilities.strike;
    for (const w of TYPES)
      expect(weaponSeconds(playerSwing([w], 'human'), seconds), w).toBeCloseTo(1.6 * 66, -0.5);
    // Of one without a weapon it is what it does in that time.
    expect(weaponSeconds({ interval: 2, damage: [9, 11], ...HOW }, 4)).toBe(20);
  });
});

describe('bear and wolf', () => {
  const raging = (shape: 'bear' | 'wolf') => {
    const { might, swift } = { ...NO_SHAPE, ...SHAPE_GIFTS[shape] };
    return { haste: swift, might, ...IN_SHAPE };
  };

  it('are worth the same over a rage with every weapon whose calm swing is 2.25 s or more', () => {
    let floored = 0;
    for (const { id } of PEOPLES)
      for (const weapons of HANDS) {
        const swing = weaponSwing({ weapons, attributes: attributesOf(id), perSecond: 8 }, HOW);
        const [bear, wolf] = [raging('bear'), raging('wolf')].map((on) => explainSwing(swing, on));
        const what = `${id} ${weapons.join('+')}`;
        expect(swing.interval, what).toBeGreaterThanOrEqual(2.25);
        expect(wolf.floor, what).toBe(false);
        expect(wolf.perSecond / bear.perSecond, what).toBeCloseTo(1, 9);
        expect(bear.every / wolf.every, what).toBeCloseTo(1.5, 9);
        floored++;
      }
    expect(floored).toBe(6 * (10 + 16));
    // Exactly from there on: faster, and the floor takes from the wolf.
    const at = (interval: number) => {
      const s = { interval, damage: [10, 10] as const, ...HOW };
      return explainSwing(s, raging('wolf')).perSecond / explainSwing(s, raging('bear')).perSecond;
    };
    expect(at(2.25)).toBeCloseTo(1, 9);
    expect(at(2.2)).toBeLessThan(0.98);
    expect(at(1.5)).toBeCloseTo(1 / 1.5, 9);
  });
});

/** One that swings at another that stands, for `seconds`, with what lies on it. */
function strikes(attempt: number, shape: string | null, seconds: number, strike = false) {
  const c = new Combat({ seed: SEED, attempt });
  const p = c.add(c.playerSpec());
  c.add({
    id: 'foe',
    name: 'Foe',
    side: 'hostile',
    health: 1e6,
    radius: 0.35,
    height: 1.8,
    regen: 0,
  });
  c.pose('player', new Vec3d(0, 0, 1e6), 0);
  c.pose('foe', new Vec3d(0, 1.4, 1e6), Math.PI);
  c.select('player', 'foe');
  if (shape) new ShapeClock(SHAPE_RULE, p).take(0, shape);
  const events: CombatEvent[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    p.vigor = 100;
    if (strike && c.check('player', 'strike') === null) c.use('player', 'strike');
    c.step(1 / 60);
    events.push(...c.drain());
  }
  const hits = events.filter(
    (e): e is Extract<CombatEvent, { type: 'hit' }> => e.type === 'hit' && e.id === 'player',
  );
  const of = (a: string) => hits.filter((h) => h.ability === a).map((h) => h.amount);
  return { hits, auto: of('auto'), strike: of('strike'), account: c.explain('player') };
}
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

describe('the combat’s rolls', () => {
  it('spread a blow evenly over its fifth, and Strike as wide', () => {
    const { auto, strike, hits, account } = strikes(1, null, 4000, true);
    expect(account.blow).toEqual([78, 116]);
    expect([Math.min(...auto), Math.max(...auto)]).toEqual([78, 116]);
    expect(mean(auto)).toBeCloseTo(97, -0.5);
    expect(mean(strike)).toBeCloseTo(105.4, -0.5);
    expect(Math.min(...strike)).toBeGreaterThanOrEqual(84);
    expect(Math.max(...strike)).toBeLessThanOrEqual(127);
    expect(hits.some((h) => 'critical' in h)).toBe(false);
  });

  it('add a tenth to the whole of a blow to a critical hit, and replay it', () => {
    for (const shape of ['bear', 'wolf']) {
      const might = shape === 'bear' ? 1.5 : 1;
      const { auto, strike, hits, account } = strikes(1, shape, 4000, true);
      expect(hits.every((h) => h.critical === true)).toBe(true);
      const [lo, hi] = playerSwing().damage;
      expect(account.critical).toEqual([lo * 1.1 * might, hi * 2 * might].map(Math.round));
      expect(Math.min(...auto)).toBeGreaterThanOrEqual(account.critical![0]);
      expect(Math.max(...auto)).toBeLessThanOrEqual(account.critical![1]);
      // The whole of the range is there, evenly.
      expect(Math.min(...auto)).toBeLessThan(1.2 * lo * might);
      expect(Math.max(...auto)).toBeGreaterThan(1.9 * hi * might);
      expect(mean(auto) / (96.96 * might)).toBeCloseTo(1.55, 1);
      // The bear's strength is its weapon's: an ability has the critical hit's part and no more.
      expect(mean(strike) / 105.4).toBeCloseTo(1.55, 1);
      expect(hits).toEqual(strikes(1, shape, 4000, true).hits);
    }
    const some = (attempt: number) => strikes(attempt, 'bear', 60).auto;
    expect(some(2)).not.toEqual(some(1));
  });

  it('draw for a critical hit alone: a fight without one rolls as it did', () => {
    // The first blow's spread is the first draw either way.
    const [plain] = strikes(3, null, 1).auto;
    const first = rng(SEED, 'nornir-combat').fork('3');
    const [lo, hi] = playerSwing().damage;
    const blow = lo + first.nextFloat() * (hi - lo);
    expect(plain).toBe(Math.round(blow));
    const [torn] = strikes(3, 'wolf', 1).auto;
    expect(torn).toBe(Math.round(blow * criticalFactor(first.nextFloat())));
  });
});

describe('a swing’s account', () => {
  it('has the weapon’s part, the quickness’, the haste’s, and the floor', () => {
    const c = new Combat({ seed: SEED, attempt: 1 });
    const p = c.add(c.playerSpec());
    c.wield('player', playerSwing(['sword', 'dagger'], 'alv'));
    p.haste = 0.25;
    p.swift = 0.15;
    const a = c.explain('player');
    expect(a.weapons).toEqual([
      { type: 'sword', speed: 3.6 },
      { type: 'dagger', speed: 2.4 },
    ]);
    expect(a.speed).toBeCloseTo(3, 9);
    expect(a.quickness!.points).toBe(75);
    expect(a.quickness!.adds).toBeCloseTo(-0.15, 9);
    expect(a.haste.share).toBeCloseTo(0.4, 9);
    expect(a.haste.adds).toBeCloseTo(-1.14, 9);
    expect(a.every).toBeCloseTo(3 - 0.15 - 1.14, 9);
    expect(a.floor).toBe(false);
    expect(a.attribute).toBe(40);
    expect(a.critical).toBeNull();
    p.haste = 0.5;
    expect(c.explain('player')).toMatchObject({ floor: true, every: 1.5 });
    // Teeth are no weapon, and nobody's quickness is in them.
    const bite = explainSwing({ interval: 2.4, damage: [18, 24], ...HOW });
    expect(bite).toMatchObject({ weapons: [], speed: 2.4, quickness: null, attribute: null });
    expect(bite).toMatchObject({ every: 2.4, blow: [18, 24], floor: false });
    expect(bite.perSecond).toBeCloseTo(8.75, 9);
  });
});

const manifest = JSON.parse(
  readFileSync(join(import.meta.dirname, '../assets/characters/manifest.json'), 'utf8'),
) as { parts: Part[] };

describe('every fighter there is', () => {
  const shipped = partCatalog(manifest.parts);
  const names = phonemeNameSource(SEED, 'rules');

  it('swings what is seen in its hands', () => {
    let seen = 0;
    for (const id of FOE_KIND_IDS)
      for (const pid of foeKind(id).peoples ?? (foeKind(id).body === 'humanoid' ? ['human'] : [])) {
        const people = peopleById(pid)!;
        for (let k = 0; k < 60; k++) {
          const stream = rng(SEED, 'nornir-rules-test').fork(`${id}/${pid}/${k}`);
          const weapons = foeWeapons(foeKind(id), people, stream);
          const outfit = foeOutfit(foeKind(id), people, stream, SEED, shipped, names);
          expect(heldWeapons(outfit), `${id} ${pid} ${k}`).toEqual(weapons);
          expect(foeWeapons(foeKind(id), people, stream)).toEqual(weapons);
          expect(weapons.length).toBeGreaterThan(0);
          if (id === 'ulvhedin') expect(weapons).not.toContain('axe');
          if (id === 'galtbarsark') expect(weapons).toEqual(['mace', 'mace']);
          if (id === 'huskarl') expect(weapons).toHaveLength(1);
          seen++;
        }
      }
    // Those on two legs in the kinds' order, the last three the lairs': vildtroll, vildvätte, gast.
    expect(seen).toBe(60 * (5 + 5 + 5 + 5 + 1 + 6 + 1 + 1 + 6));
  });

  it('is never under 1.5 s, in any mood', () => {
    const third = SHAPE_GIFTS.wolf.swift!;
    for (const id of [
      'rovare',
      'barsark',
      'ulvhedin',
      'galtbarsark',
      'huskarl',
      'draug',
      'bjara',
    ] as const) {
      const kind = foeKind(id);
      for (const pid of kind.peoples ?? ['human']) {
        const people = peopleById(pid)!;
        const n = FOES.variants[foeVariant(id, kind.peoples ? pid : null, 'human')];
        for (let k = 0; k < 40; k++) {
          const stream = rng(SEED, 'nornir-rules-test').fork(`${k}`);
          const weapons = id === 'bjara' ? [] : foeWeapons(kind, people, stream);
          const swing = foeSwing(n, people, weapons);
          for (const haste of [0, third, FOES.rage.spent.haste, third + FOES.rage.spent.haste])
            expect(hasted(swing.interval, haste), `${id} ${pid}`).toBeGreaterThanOrEqual(1.5);
          // Whoever has weapons is not even near it: no gift is lost to the floor.
          if (weapons.length > 0)
            expect(swing.interval, `${id} ${pid}`).toBeGreaterThanOrEqual(2.25);
          expect(swing.windup).toBeLessThan(hasted(swing.interval, third));
        }
      }
    }
    expect(WOLVES.bite.interval).toBeGreaterThanOrEqual(1.5);
    expect(JATTEVARG.bite.interval).toBeGreaterThanOrEqual(1.5);
    expect(COMBAT.dummy.swing.interval).toBeGreaterThanOrEqual(1.5);
    for (const { id } of PEOPLES)
      for (const w of HANDS)
        expect(explainSwing(playerSwing(w, id)).every, `${id} ${w.join()}`).toBeGreaterThan(1.5);
  });

  it('has the swing of its own weapons, the same in every attempt with the same seed', () => {
    const swings = (seed: number, attempt: number) => {
      const a = foesArena(testLayout(), { seed, attempt });
      a.place(0, 0, 0);
      const { foes } = a.spawn('rovare', 0, 40, { people: 'human', count: 3 });
      return foes.map((f) => {
        const { made, interval } = f.fighter.spec.swing!;
        const outfit = foeOutfit(f.kind, f.people!, f.rolls.fork('outfit'), seed, shipped, names);
        expect(heldWeapons(outfit)).toEqual(made!.weapons);
        expect(interval).toBeCloseTo(swingTime(speedOf(made!.weapons), 60), 9);
        return interval;
      });
    };
    expect(swings(SEED, 1)).toEqual(swings(SEED, 1));
    const all = Array.from({ length: 8 }, (_, k) => swings(k + 1, 1)).flat();
    expect(new Set(all).size).toBeGreaterThan(2);
  });
});
