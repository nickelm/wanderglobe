/**
 * Evading, parrying, blocking, missing and armor (WP-2.196; P-066, part B): the original's formulas,
 * the ranks a class brings to them, and what the fight makes of them.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import {
  CLASS_IDS,
  CLASSES,
  armorWorn,
  evasionAt,
  guardOf,
  lineCost,
  pointsAt,
  ranksAt,
} from '../src/game/classes';
import {
  Combat,
  isAvoided,
  NO_SHAPE,
  playerSwing,
  SHAPE_RULE,
  ShapeClock,
} from '../src/game/combat';
import type { CombatEvent } from '../src/game/combat';
import {
  ARMOR,
  armorFactor,
  blockChance,
  DEFENSE,
  evadeChance,
  parryChance,
} from '../src/game/rules';
import type { Guard, WeaponTypeId } from '../src/game/rules';

const made = (...weapons: WeaponTypeId[]) => ({ weapons }) as never;
const R = 1e6;
const DT = 1 / 60;

describe('the chances', () => {
  it('to evade are 5% a rank and 1% for 40 points of dexterity and quickness over 100, 50% at the most', () => {
    expect(evadeChance({ evade: 3, dexterity: 50, quickness: 50 })).toBeCloseTo(0.15);
    expect(evadeChance({ evade: 3, dexterity: 90, quickness: 90 })).toBeCloseTo(0.17);
    expect(evadeChance({ evade: 7, dexterity: 400, quickness: 400 })).toBe(0.5);
    expect(evadeChance({ dexterity: 400, quickness: 400 })).toBe(0);
  });

  it('to parry and to block are 5%, half a rank and 1% for 20 points of dexterity over 50', () => {
    expect(parryChance({ parry: 50, dexterity: 50 })).toBeCloseTo(0.3);
    expect(parryChance({ parry: 50, dexterity: 90 })).toBeCloseTo(0.32);
    expect(parryChance({ parry: 50, dexterity: 1000 })).toBe(0.5);
    expect(parryChance({ dexterity: 90 })).toBe(0);
    const block = { rank: 42, attackers: 3 };
    expect(blockChance({ block, dexterity: 70 })).toBeCloseTo(0.27);
    expect(blockChance({ block, dexterity: 2000 })).toBe(0.6);
    expect(blockChance({ dexterity: 70 })).toBe(0);
  });

  it('halve for a parry against both hands, share out among attackers, and a quarter fails against two weapons', () => {
    const g: Guard = { evade: 2, parry: 50, block: { rank: 50, attackers: 1 }, dexterity: 50 };
    expect(parryChance(g, made('greatsword'))).toBeCloseTo(0.15);
    expect(parryChance(g, made('axe', 'axe'))).toBeCloseTo(0.3);
    expect(parryChance(g, made('axe'), 3)).toBeCloseTo(0.1);
    expect(evadeChance(g, made('axe', 'axe'))).toBeCloseTo(0.075);
    expect(blockChance(g, made('axe', 'axe'))).toBeCloseTo(0.225);
    expect(blockChance(g, made('greatsword'))).toBeCloseTo(0.3);
  });
});

describe('armor', () => {
  it('absorbs nothing in cloth, 10% in leather, 27% in mail and 34% in plate', () => {
    expect(Object.values(ARMOR).map((a) => a.absorbs)).toEqual([0, 0.1, 0.27, 0.34]);
    // Of a blow that leather of the same level meets as it is, the heavier take the original's share.
    const at = (weight: keyof typeof ARMOR) => armorFactor({ weight, level: 30 }, 30);
    expect(at('leather')).toBe(1);
    expect(at('mail')).toBeCloseTo(0.73 / 0.9);
    expect(at('plate')).toBeCloseTo(0.66 / 0.9);
    expect(at('cloth')).toBeCloseTo(80 / 50 / 0.9);
    expect(armorFactor(undefined, 30)).toBe(1);
  });

  it('is the harder to hurt through the higher its level, and no blow is more than three times its modifier', () => {
    const of = (level: number) => armorFactor({ weight: 'leather', level }, 30);
    expect(of(20)).toBeCloseTo(80 / 60);
    expect(of(40)).toBeCloseTo(80 / 100);
    const rows = [1, 10, 20, 30, 40, 50].map(of);
    expect(rows).toEqual([...rows].sort((a, b) => b - a));
    expect(armorFactor({ weight: 'cloth', level: 1 }, 50)).toBeLessThan(2);
  });
});

describe('what a class brings', () => {
  it('has its ranks out of its points: what the lines leave goes to parrying', () => {
    expect(ranksAt({ class: 'tank', level: 50 })).toEqual({ spear: 50, shield: 42, parry: 26 });
    expect(ranksAt({ class: 'lightTank', level: 50 }).parry).toBe(1);
    for (const id of CLASS_IDS)
      for (let level = 1; level <= 50; level++) {
        const spent = Object.values(ranksAt({ class: id, level })).reduce(
          (s, r) => s + lineCost(r),
          0,
        );
        expect(spent, `${id} ${level}`).toBeLessThanOrEqual(pointsAt(level, CLASSES[id].points));
      }
  });

  it('evades by the ranks on its sheet, parries with a weapon in hand and blocks with a shield', () => {
    const ranks = (id: 'lightTank' | 'assassin' | 'tank') =>
      [6, 7, 20, 50].map((level) => evasionAt({ class: id, level }));
    expect(ranks('lightTank')).toEqual([0, 1, 3, 3]);
    expect(ranks('assassin')).toEqual([1, 1, 4, 7]);
    expect(ranks('tank')).toEqual([0, 0, 0, 0]);
    const tank = { class: 'tank', level: 50 } as const;
    const g = guardOf(tank, { weapons: ['sword'], shield: true, armor: 'plate' });
    expect(g).toMatchObject({
      parry: 26,
      block: { rank: 42, attackers: 3 },
      armor: { weight: 'plate', level: 50 },
    });
    expect(guardOf(tank, { weapons: [], shield: false })).not.toHaveProperty('parry');
    expect(guardOf(tank, { weapons: ['bow'], shield: false })).not.toHaveProperty('block');
    expect(
      guardOf({ class: 'mage', level: 50 }, { weapons: ['staff'], shield: false }).parry,
    ).toBeUndefined();
  });

  it('evades from every side as a light tank alone, from its first rank on', () => {
    const around = (id: (typeof CLASS_IDS)[number], level: number) =>
      guardOf({ class: id, level }, { weapons: [], shield: false }).evadesAround ?? false;
    expect(CLASS_IDS.filter((id) => around(id, 50))).toEqual(['lightTank']);
    expect([around('lightTank', 6), around('lightTank', 7)]).toEqual([false, true]);
  });

  it('counts plain clothes as the heaviest armor it may wear, and none as heavier', () => {
    expect(armorWorn({ class: 'tank', level: 30 }, 'cloth')).toBe('plate');
    expect(armorWorn({ class: 'tank', level: 30 }, 'leather')).toBe('leather');
    expect(armorWorn({ class: 'lightTank', level: 30 }, 'mail')).toBe('leather');
    expect(armorWorn({ class: 'mage', level: 50 })).toBe('cloth');
  });
});

/** Striker `a` before (or behind) target `b`, which stands and never strikes back. */
function ring(
  guard: Guard | undefined,
  opts: {
    strikers?: number;
    behind?: boolean;
    weapon?: WeaponTypeId;
    attempt?: number;
    chances?: boolean;
  } = {},
) {
  const c = new Combat({ seed: 1983, attempt: opts.attempt ?? 1, chances: opts.chances });
  const body = { radius: 0.35, height: 1.8, regen: 0 };
  const pose = (id: string, x: number, z: number, heading: number) =>
    c.pose(id, new Vec3d(x, z, Math.sqrt(R * R - x * x - z * z)), heading);
  c.add({ id: 'b', name: 'B', side: 'hostile', health: 1e9, ...body, guard });
  pose('b', 0, 0, opts.behind ? Math.PI : 0);
  const swing = playerSwing([opts.weapon ?? 'sword']);
  for (let i = 0; i < (opts.strikers ?? 1); i++) {
    c.add({ id: `a${i}`, name: 'A', side: 'player', health: 1e6, ...body, swing });
    pose(`a${i}`, (i - ((opts.strikers ?? 1) - 1) / 2) * 0.8, 1.6, Math.PI);
    c.select(`a${i}`, 'b');
  }
  const events: CombatEvent[] = [];
  const run = (seconds: number) => {
    for (let k = 0; k < seconds / DT; k++) {
      c.step(DT);
      events.push(...c.drain());
    }
  };
  const share = (reason: string) => {
    const blows = events.filter(
      (e) => e.type === 'hit' || (e.type === 'miss' && isAvoided(e.reason)),
    );
    return {
      share: blows.filter((e) => e.type === 'miss' && e.reason === reason).length / blows.length,
      blows: blows.length,
    };
  };
  return { c, run, events, share };
}

describe('a blow in the fight', () => {
  it('misses 13 in a hundred, and lands always on what has no guard', () => {
    const r = ring({});
    r.run(6000);
    expect(r.share('missed').blows).toBeGreaterThan(1500);
    expect(Math.abs(r.share('missed').share - DEFENSE.miss)).toBeLessThan(0.03);
    const dummy = ring(undefined);
    dummy.run(200);
    expect(dummy.events.some((e) => e.type === 'miss')).toBe(false);
  });

  it('is evaded, parried and blocked in that order, each from what the one before let through', () => {
    const g: Guard = { evade: 6, parry: 50, block: { rank: 50, attackers: 1 } };
    const r = ring(g);
    r.run(6000);
    const [e, p, b] = [0.3, 0.3, 0.3];
    expect(Math.abs(r.share('evaded').share - e)).toBeLessThan(0.04);
    expect(Math.abs(r.share('parried').share - (1 - e) * p)).toBeLessThan(0.04);
    expect(Math.abs(r.share('blocked').share - (1 - e) * (1 - p) * b)).toBeLessThan(0.04);
  });

  it('from behind, and on one in a shape, only misses', () => {
    const g: Guard = { evade: 10, parry: 50, block: { rank: 50, attackers: 1 } };
    const reasons = (r: ReturnType<typeof ring>) =>
      new Set(r.events.flatMap((e) => (e.type === 'miss' ? [e.reason] : [])));
    const behind = ring(g, { behind: true });
    behind.run(300);
    expect(reasons(behind)).toEqual(new Set(['missed']));
    // A light tank evades from every side, and does no more than that behind it; not in its shape.
    const around = ring({ ...g, evadesAround: true }, { behind: true });
    around.run(300);
    expect(reasons(around)).toEqual(new Set(['evaded', 'missed']));
    const shaped = ring({ ...g, evadesAround: true });
    new ShapeClock(SHAPE_RULE, shaped.c.get('b')).take(0, 'bear');
    shaped.run(300);
    expect(reasons(shaped)).toEqual(new Set(['missed']));
    expect(NO_SHAPE.unguarded).toBe(false);
    // The huskarl keeps his guard in his.
    const stag = ring(g);
    new ShapeClock(SHAPE_RULE, stag.c.get('b')).take(0, 'stag');
    stag.run(300);
    expect(reasons(stag).has('blocked')).toBe(true);
  });

  it('meets a shield no more often in a round than its size', () => {
    const blocked = (attackers: number) => {
      const r = ring({ block: { rank: 110, attackers } }, { strikers: 3 });
      r.run(1200);
      return r.share('blocked').share;
    };
    const [one, three] = [blocked(1), blocked(3)];
    expect(three).toBeGreaterThan(0.55);
    expect(one).toBeLessThan(0.45 * three);
    expect(one).toBeGreaterThan(0.2 * three);
  });

  it('is told without damage, and the same seed avoids the same blows', () => {
    const tell = () => {
      const r = ring({ evade: 5, parry: 30 });
      r.run(60);
      return r;
    };
    const [a, b] = [tell(), tell()];
    expect(a.events).toEqual(b.events);
    const hurt = a.events.reduce((s, e) => s + (e.type === 'hit' ? e.amount : 0), 0);
    expect(1e9 - a.c.get('b').health).toBeCloseTo(hurt, 3);
    expect(a.events.some((e) => e.type === 'miss')).toBe(true);
  });

  it('leaves the damage of the blows that land as it would have been without the chances', () => {
    const amounts = (chances: boolean) => {
      const r = ring({}, { chances });
      r.run(3);
      return r.events.flatMap((e) => (e.type === 'hit' ? [e.amount] : []));
    };
    expect(amounts(true)[0]).toBe(amounts(false)[0]);
  });
});
