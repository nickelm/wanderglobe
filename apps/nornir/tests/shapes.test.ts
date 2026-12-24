import { describe, expect, it } from 'vitest';
import { PEOPLES, peopleById } from '../src/game/character/peoples';
import {
  bodyById,
  gearInShape,
  inShape,
  shapeBody,
  shapeById,
  shapeNamed,
  SHAPES,
} from '../src/game/character/shapes';
import type { Equipment, Item } from '../src/game/items';

const item = (type: string) => ({ type, parts: [] }) as unknown as Item;

describe('the shapes', () => {
  it('are no people: none has a people’s id, and none is in their table', () => {
    for (const s of SHAPES) {
      expect(peopleById(s.id)).toBeFalsy();
      expect(PEOPLES.some((p) => p.id === s.id)).toBe(false);
      expect(shapeById(s.id)).toBe(s);
      expect(bodyById(s.id)).toBe(shapeBody(s));
    }
    expect(bodyById('human')).toBe(peopleById('human'));
    expect(bodyById('nobody')).toBeFalsy();
  });

  it('stand over a man and have their eyes under their crowns', () => {
    const bear = shapeById('bear')!;
    expect(bear.name).toBe('björnhamn');
    expect(bear.height).toBeGreaterThanOrEqual(2.2);
    expect(bear.height).toBeLessThanOrEqual(2.4);
    for (const s of SHAPES) {
      expect(s.eyeHeight).toBeGreaterThan(0.7 * s.height);
      expect(s.eyeHeight).toBeLessThan(s.height);
      expect(s.capsule.height).toBeGreaterThanOrEqual(s.eyeHeight);
    }
  });

  it('take the coat that is asked for, and their first for one they do not have', () => {
    const bear = shapeById('bear')!;
    expect(new Set(bear.furs.map((f) => f.id))).toEqual(
      new Set(['brown', 'black', 'gray', 'pale']),
    );
    bear.furs.forEach((f, i) => expect(inShape(bear, f.id).skin.index).toBe(i));
    expect(inShape(bear).skin.index).toBe(0);
    expect(inShape(bear, 'plaid').skin.index).toBe(0);
    for (const f of bear.furs)
      for (const c of [f.coat, f.pale, f.bare, f.horn]) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('are named by an address, with a coat after a dot', () => {
    expect(shapeNamed('bear')).toMatchObject({ id: 'bear' });
    expect(shapeNamed('bear.black')).toEqual({ id: 'bear', fur: 'black' });
    for (const no of ['', 'human', 'stag', '.black']) expect(shapeNamed(no), no).toBeNull();
  });

  it('leave what is in the hands to be seen and nothing else, drawn or not', () => {
    const e: Equipment = {
      v: 1,
      items: {
        mainHand: item('axe'),
        offHand: item('axe'),
        chest: item('coat'),
        cloak: item('cloak'),
      },
      drawn: true,
    };
    const seen = gearInShape(shapeById('bear')!, e);
    expect(Object.keys(seen.items).sort()).toEqual(['mainHand', 'offHand']);
    expect(seen.items.mainHand).toBe(e.items.mainHand);
    expect(seen.drawn).toBe(true);
    // The character's own gear is as it was.
    expect(Object.keys(e.items)).toHaveLength(4);
  });
});
