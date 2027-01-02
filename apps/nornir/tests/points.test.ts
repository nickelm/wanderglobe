/** The points of the beginning (D-1704), the peoples of each class (D-1705) and the worlds' names (D-1706). */
import { describe, expect, it } from 'vitest';
import { CreatorState, suggested } from '../src/app/character/creatorState';
import { defaultPlayer } from '../src/game/character/player';
import { PEOPLES } from '../src/game/character/peoples';
import {
  allCallings,
  BASE_IDS,
  build,
  callingsOf,
  CLASS_IDS,
  CLASS_PEOPLES,
  CLASSES,
  classesOf,
  LEVELS,
  mayBe,
  peoplesFor,
} from '../src/game/classes';
import type { ClassId } from '../src/game/classes';
import { give, pointsLeft, priceOf, readGiven } from '../src/game/rules';
import type { Given } from '../src/game/rules';
import { worldName } from '../src/naming/worldName';

describe('the free points', () => {
  it('cost one each up to ten, two up to fifteen and three beyond', () => {
    expect([1, 10, 11, 15, 16, 18].map(priceOf)).toEqual([1, 10, 12, 20, 23, 29]);
    expect(pointsLeft({})).toBe(30);
    expect(pointsLeft({ strength: 10, constitution: 10, dexterity: 10 })).toBe(0);
  });

  it('are given one by one until there is not enough for the next', () => {
    let g: Given = {};
    for (let i = 0; i < 50; i++) g = give(g, 'strength', 1);
    expect(g).toEqual({ strength: 18 });
    // One is left, which is too little here and enough elsewhere.
    expect(give(g, 'piety', 1)).toEqual({ strength: 18, piety: 1 });
    for (let i = 0; i < 50; i++) g = give(g, 'strength', -1);
    expect(g).toEqual({});
  });

  it('are read only as they can have been given', () => {
    expect(readGiven({ strength: 10, piety: 0 })).toEqual({ strength: 10 });
    for (const bad of [
      null,
      [],
      { luck: 1 },
      { strength: -1 },
      { strength: 1.5 },
      { strength: 19 },
    ])
      expect(readGiven(bad)).toBeNull();
  });

  it('stand in the attributes at every level, and bring the health and blows they bring', () => {
    for (const level of [1, 5, 50]) {
      const of = { class: 'tank', level, people: 'dvarg' } as const;
      const plain = build(of);
      const given = build({ ...of, given: suggested('tank') });
      expect(given.attributes.strength).toBe(plain.attributes.strength + 10);
      expect(given.attributes.piety).toBe(plain.attributes.piety);
      expect(given.health).toBeGreaterThan(plain.health);
    }
  });
});

describe('the peoples of the classes', () => {
  const ids = PEOPLES.map((p) => p.id);

  it('are peoples there are, each class has some and each people too', () => {
    for (const id of CLASS_IDS) {
      expect(CLASS_PEOPLES[id].length).toBeGreaterThan(0);
      for (const p of CLASS_PEOPLES[id]) expect(ids).toContain(p);
    }
    for (const p of ids.filter((p) => p !== 'firbolg'))
      expect(allCallings(p).length).toBeGreaterThan(1);
    // Its classes are Hibernia's, which are not there yet.
    expect(allCallings('firbolg')).toEqual([]);
  });

  it('are the original’s: no troll casts, no kobold heals, no dvarg stabs in the back', () => {
    expect(callingsOf('troll', 'caster')).toEqual([]);
    expect(mayBe('vatte', 'priest')).toBe(false);
    expect(mayBe('dvarg', 'assassin')).toBe(false);
    expect(mayBe('human', 'shaman')).toBe(false);
  });

  it('never leave anybody of a base without a class at the level of the choice', () => {
    for (const base of BASE_IDS)
      for (const p of peoplesFor(classesOf(base)[0]!, 1))
        expect(callingsOf(p, base).length).toBeGreaterThan(0);
  });
});

describe('the creator', () => {
  const maker = (of: ClassId, level = 1, fresh = true, given?: Given) =>
    new CreatorState(defaultPlayer(), 'test', undefined, undefined, of, fresh, { level, given });
  const peoples = (c: CreatorState) => c.peoples.map((p) => p.id);

  it('offers the peoples of the class, and follows the class with its own choice left alone', () => {
    const c = maker('tank');
    expect(c.given).toEqual(suggested('tank'));
    expect(peoples(c)).not.toContain('alv');
    c.setClass('mage');
    expect(c.given).toEqual(suggested('mage'));
    expect(peoples(c)).not.toContain('troll');
    c.give('quickness', -1);
    c.setClass('priest');
    expect(c.given).toEqual({ intelligence: 10, dexterity: 10, quickness: 9 });
  });

  it('makes a troll another where the class is not for trolls, in one step', () => {
    const c = maker('tank');
    c.setPeople('troll');
    c.setClass('mage');
    expect(c.people.id).toBe('human');
    c.undo();
    expect([c.people.id, c.class]).toEqual(['troll', 'tank']);
  });

  it('at the level of the choice gives who is of a people a class of its own', () => {
    const c = maker('priest', LEVELS.classAt, false);
    c.setPeople('troll');
    expect(c.class).toBe('shaman');
    c.setPeople('dvarg');
    expect(c.class).toBe('priest');
    expect(CLASSES[c.class!].base).toBe('healer');
  });

  it('keeps to the class later, and gives no points that were not asked for', () => {
    const c = maker('priest', 12, false);
    expect(peoples(c)).toEqual(['human', 'dvarg', 'alv']);
    expect(c.given).toBeNull();
    c.give('piety', 1);
    expect(c.given).toBeNull();
  });
});

describe('a world’s name', () => {
  it('is the same for a seed, as a word or a number, and mostly another for another', () => {
    expect(worldName('1983')).toBe(worldName(1983));
    const all = Array.from({ length: 500 }, (_, i) => worldName(i));
    expect(new Set(all).size).toBeGreaterThan(420);
    for (const n of all) expect(n).toMatch(/^[A-Z][a-z]{4,8}$/);
  });
});
