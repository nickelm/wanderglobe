/** The classes as data (WP-2.195; P-066, part A): the sheets, the lines, the levels and the builds. */
import { describe, expect, it } from 'vitest';
import {
  BASE_IDS,
  BASES,
  build,
  buildPerSecond,
  CLASS_IDS,
  CLASSES,
  classFactor,
  growthAt,
  healthAt,
  LEVELS,
  LINE_IDS,
  LINES,
  lineCost,
  patternProblems,
  pointsAt,
  rankCost,
  shareAt,
  STYLE_LINES,
  STYLE_RANKS,
  WEAPON_LINE,
  weaponPerSecond,
} from '../src/game/classes';
import type { ClassId, LineId, StyleLine } from '../src/game/classes';
import { COMBAT, classSwing, Combat, playerSwing, shapeGift } from '../src/game/combat';
import { FOES, foeBuild } from '../src/game/foes/numbers';
import { attributesOf, PEOPLE_ATTRIBUTES, WEAPONS } from '../src/game/rules';
import type { WeaponTypeId } from '../src/game/rules';
import { foesArena } from './foesArena';

const PEOPLES = Object.keys(PEOPLE_ATTRIBUTES);

describe('the levels', () => {
  it('grow three attributes by 45, 23 and 15, from the sixth level on', () => {
    expect(growthAt(5)).toEqual([0, 0, 0]);
    expect(growthAt(6)).toEqual([1, 1, 1]);
    expect(growthAt(7)).toEqual([2, 1, 1]);
    expect(growthAt(50)).toEqual([45, 23, 15]);
    for (let l = 2; l <= LEVELS.most; l++)
      growthAt(l).forEach((n, i) => expect(n - growthAt(l - 1)[i]).toBeGreaterThanOrEqual(0));
  });

  it('give the original’s weapon and health', () => {
    expect(weaponPerSecond(50)).toBeCloseTo(16.2, 9);
    expect(build({ class: 'tank', level: 50 }).health).toBe(1144);
  });

  it('give the health its players’ calculator gives, by class, level and constitution', () => {
    // The level, the class's value, its own constitution, whether a heavy tank, health:
    // daoctools.net/calculators/starting-stats, read on 2026-12-26.
    const read: [number, number, number, boolean, number][] = [
      [50, 22, 83, true, 1144],
      [45, 22, 80, true, 976],
      [40, 22, 78, true, 822],
      [10, 22, 63, true, 206],
      [1, 22, 60, true, 38],
      [50, 22, 68, true, 1076],
      [5, 22, 45, true, 103],
      [50, 22, 93, true, 1192],
      [50, 22, 75, false, 1005],
      [50, 18, 83, false, 855],
      [50, 19, 105, false, 985],
      [50, 14, 60, false, 608],
      [50, 14, 45, false, 552],
      [20, 14, 45, false, 232],
    ];
    for (const [l, value, con, heavy, health] of read)
      expect(healthAt(l, value, con, { heavy }), `${l} ${value} ${con}`).toBe(health);
    // Items and spells: each point whole.
    expect(healthAt(50, 22, 83, { heavy: true, added: 200 })).toBe(2112);
    expect(healthAt(50, 14, 45, { added: 100 })).toBe(832);
  });

  it('come to 2,500 for a tank and 1,500 for a mage with all that items and spells may give', () => {
    // The caps at 50: 75 of an attribute and 200 health from items, 62 and 93 of an
    // attribute from the two kinds of spells (D-1239).
    const full = { added: 75 + 62 + 93, items: 200 };
    expect(healthAt(50, 22, 83, { heavy: true, ...full })).toBe(2457);
    expect(healthAt(50, 14, 60, full)).toBe(1452);
    // And a troll's strength to 375, before what it was born with beyond its people's.
    const { strength } = build({ class: 'tank', level: 50, people: 'troll' }).attributes;
    expect(strength + full.added).toBe(375);
  });

  it('cost a rank its own number, and a figure of 1 fills one line at the last level', () => {
    let sum = 0;
    for (let r = 2; r <= 50; r++) sum += rankCost(r);
    expect(lineCost(50)).toBe(sum);
    expect([lineCost(0), lineCost(1), lineCost(2)]).toEqual([0, 0, 2]);
    expect(pointsAt(50, 1)).toBe(lineCost(50));
    expect(pointsAt(50, 2)).toBe(2 * lineCost(50));
    expect(pointsAt(1, 2)).toBe(0);
  });
});

describe('the sheets', () => {
  it('are seven over four bases, each line of a base trained by one of its classes', () => {
    expect(CLASS_IDS).toHaveLength(7);
    expect(new Set(CLASS_IDS.map((c) => CLASSES[c].base))).toEqual(new Set(BASE_IDS));
    for (const b of BASE_IDS)
      for (const l of BASES[b].lines)
        expect(
          CLASS_IDS.some((c) => CLASSES[c].base === b && CLASSES[c].lines.includes(l)),
          `${b} ${l}`,
        ).toBe(true);
    const used = new Set(CLASS_IDS.flatMap((c) => CLASSES[c].lines));
    expect([...used].sort()).toEqual([...LINE_IDS].sort());
  });

  it.each(CLASS_IDS)('hold together: %s', (id) => {
    const s = CLASSES[id];
    expect(s.id).toBe(id);
    expect(new Set(s.lines).size).toBe(s.lines.length);
    expect(new Set(s.grows).size).toBe(3);
    expect(new Set(s.abilities.map((a) => a.id)).size).toBe(s.abilities.length);
    for (const a of s.abilities) {
      expect(a.at.length, a.id).toBeGreaterThan(0);
      expect([...a.at], a.id).toEqual([...new Set(a.at)].sort((x, y) => x - y));
      for (const l of a.at) expect(l >= 1 && l <= LEVELS.most, a.id).toBe(true);
      if (a.line) expect(s.lines, a.id).toContain(a.line);
    }
    expect(s.armor[0][0]).toBe(1);
    // Its points reach what the sheet promises.
    const cost = Object.entries(s.reaches).reduce((sum, [line, rank]) => {
      expect(s.lines).toContain(line as LineId);
      return sum + lineCost(rank);
    }, 0);
    expect(cost).toBeLessThanOrEqual(pointsAt(LEVELS.most, s.points));
  });

  it('strike as the original’s table has it', () => {
    const with_ = (c: ClassId, w: WeaponTypeId) =>
      CLASSES[c].damage.with[w] ?? CLASSES[c].damage.other;
    expect([with_('tank', 'axe'), with_('lightTank', 'axe')]).toEqual([23, 22]);
    expect([with_('archer', 'bow'), with_('archer', 'sword')]).toEqual([22, 19]);
    expect([with_('assassin', 'sword'), with_('mage', 'staff'), with_('mage', 'sword')]).toEqual([
      18, 14, 5,
    ]);
    // Nobody strikes harder than the huskarl.
    for (const c of CLASS_IDS)
      for (const w of Object.keys(WEAPONS) as WeaponTypeId[])
        expect(classFactor(c, w)).toBeLessThanOrEqual(classFactor('tank', 'sword'));
  });

  it('have a line for every weapon but the staff', () => {
    for (const w of Object.keys(WEAPONS) as WeaponTypeId[])
      if (w === 'staff') expect(WEAPON_LINE[w]).toBeNull();
      else expect(LINES[WEAPON_LINE[w]!].kind).toBe('styles');
  });
});

describe('the style lines', () => {
  it('are learned at the original’s ranks', () => {
    expect(STYLE_RANKS).toEqual([1, 2, 4, 6, 8, 10, 12, 15, 18, 21, 25, 29, 34, 39, 44, 50]);
  });

  it.each(Object.entries(STYLE_LINES) as [LineId, StyleLine][])('follow it: %s', (id, line) => {
    expect(LINES[id].kind).toBe('styles');
    expect(patternProblems(line)).toEqual([]);
  });

  it('differ from each other, each by where its places stand', () => {
    const all = Object.values(STYLE_LINES).map((l) => JSON.stringify(l.places));
    expect(new Set(all).size).toBe(all.length);
  });

  it('are told where they depart', () => {
    const { places } = STYLE_LINES.sword;
    const but = (i: number, p: StyleLine['places'][number]) =>
      patternProblems({ character: '', places: places.map((q, k) => (k === i ? p : q)) });
    expect(but(0, { opens: 'side' }).join()).toMatch(/first cannot/);
    expect(but(1, { opens: 5 }).join()).toMatch(/not learned before/);
    expect(but(12, { opens: 'any', does: 'taunt' }).join()).toMatch(/2 of taunt/);
    expect(patternProblems({ character: '', places: places.slice(1) }).join()).toMatch(/15 styles/);
  });
});

describe('a fighter', () => {
  it('is what its class, level and people make it, player and foe alike', () => {
    for (const people of PEOPLES) {
      const of = { class: 'lightTank', level: 30, people } as const;
      const foe =
        FOES.variants[people === 'human' ? 'barsark' : (`barsark.${people}` as 'barsark')];
      if (people !== 'vatte') expect(foe.health, people).toBe(build(of).health);
      expect(classSwing(['axe'], of).made?.perSecond).toBe(
        foeBuild('lightTank', 30, people).blow.perSecond,
      );
    }
    // At one level, peoples differ by attributes alone: what a weapon does before them is one.
    expect(new Set(PEOPLES.map((p) => foeBuild('tank', 30, p).blow.perSecond)).size).toBe(1);
  });

  it('grows harder to fell and strikes harder at every step, in every class and people', () => {
    for (const c of CLASS_IDS)
      for (const people of PEOPLES)
        for (let level = 2; level <= LEVELS.most; level++) {
          const [now, before] = [level, level - 1].map((l) => ({ class: c, level: l, people }));
          expect(build(now).health).toBeGreaterThanOrEqual(build(before).health);
          expect(buildPerSecond(now, ['sword'])).toBeGreaterThan(buildPerSecond(before, ['sword']));
        }
    expect(() => build({ class: 'tank', level: 0 })).toThrow(RangeError);
    expect(() => build({ class: 'tank', level: 51 })).toThrow(RangeError);
    expect(build({ class: 'tank', level: 1, people: 'troll' }).attributes).toEqual(
      attributesOf('troll'),
    );
  });

  it('is at 30 a bärsärk as strong as the player was before there were classes', () => {
    const of = { class: 'lightTank', level: 30, people: 'human' } as const;
    const [now, was] = [classSwing(['sword'], of), playerSwing(['sword'], 'human')];
    expect(now.damage[0] / was.damage[0]).toBeCloseTo(1, 2);
    expect(now.interval).toBe(was.interval);
    expect(build(of).health / COMBAT.player.health).toBeCloseTo(1, 1);
  });

  it('keeps its share of health as its class changes, and the dead stay dead', () => {
    const c = new Combat({ seed: 1, attempt: 1 });
    const f = c.add(c.playerSpec());
    f.health = 300;
    c.endow('player', 300);
    expect([f.health, f.spec.health]).toEqual([150, 300]);
    f.health = 0;
    c.endow('player', 200);
    expect(f.health).toBe(0);
  });

  it('may be spawned at a level of its own, and a huskarl under 15 has no stag', () => {
    const a = foesArena();
    a.place(0, 0, 0);
    const [old] = a.spawn('rovare', 60, 60, { people: 'alv', count: 1, level: 45 }).foes;
    expect(old.fighter.spec.health).toBe(
      build({ class: 'lightTank', level: 45, people: 'alv' }).health,
    );
    expect(old.fighter.spec.swing!.made!.perSecond).toBe(
      foeBuild('lightTank', 45, 'alv').blow.perSecond,
    );
    const [young] = a.spawn('huskarl', 0, 12, { people: 'human', count: 1, level: 10 }).foes;
    a.run(15, () => {
      a.player.health = a.player.spec.health;
      young.fighter.health = 0.2 * young.fighter.spec.health;
    });
    expect(young.fighting).toBe(true);
    expect([young.shape, young.mood]).toEqual([null, 'calm']);
  });

  it('is of any level its place says, whatever its kind and people (D-1238)', () => {
    const a = foesArena();
    a.place(0, -200, 0);
    for (const [kind, people] of [
      ['rovare', 'troll'],
      ['huskarl', 'vatte'],
      ['draug', undefined],
      ['bjara', undefined],
    ] as const) {
      const of = (level?: number) => a.spawn(kind, 0, 60, { people, count: 1, level }).foes[0];
      const [young, plain, set, old] = [of(4), of(), of(30), of(50)].map((f) => f.fighter.spec);
      expect([young.level, plain.level, old.level], kind).toEqual([4, 30, 50]);
      expect([set.health, set.swing!.damage], kind).toEqual([plain.health, plain.swing!.damage]);
      expect(young.health, kind).toBeLessThan(plain.health / 3);
      expect(old.health, kind).toBeGreaterThan(1.5 * plain.health);
      expect(young.swing!.damage[1], kind).toBeLessThan(plain.swing!.damage[0]);
    }
    const [wolf] = a.wolves.spawn(a.ground.direction(0, 60), 2, { level: 4 }).wolves;
    expect(wolf.fighter.spec).toMatchObject({ level: 4, health: 30 });
    expect(shareAt(30)).toEqual({ health: 1, blow: 1 });
    expect(() => a.spawn('draug', 0, 60, { level: 0 })).toThrow(RangeError);
  });

  it('has styles that grow with the weapon', () => {
    const adds = (level: number) => classSwing(['sword'], { class: 'tank', level }).made!.styles!;
    expect(adds(30)).toBe(1);
    expect(adds(50)).toBeCloseTo(weaponPerSecond(50) / weaponPerSecond(30), 9);
  });

  it('has a stag that grows with its level', () => {
    const hale = (level?: number) => shapeGift('stag', level).hale;
    expect([14, 15, 25, 35, 45, 50].map(hale)).toEqual([1, 1.2, 1.3, 1.4, 1.5, 1.5]);
    expect(hale()).toBe(1.2);
    expect(shapeGift('bear', 100)).toBe(shapeGift('bear'));
  });
});
