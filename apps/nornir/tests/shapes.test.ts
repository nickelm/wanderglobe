import { describe, expect, it } from 'vitest';
import { PEOPLES, peopleById } from '../src/game/character/peoples';
import { clampAppearance, defaultAppearance } from '../src/game/character/appearance';
import {
  bodyById,
  capsuleInShape,
  eyesInShape,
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

  it('have their eyes under their crowns, and no height of their own', () => {
    const bear = shapeById('bear')!;
    expect(bear.name).toBe('björnhamn');
    expect('height' in bear).toBe(false);
    for (const s of SHAPES) {
      expect(s.eyeHeight).toBeGreaterThan(0.7 * s.made);
      expect(s.eyeHeight).toBeLessThan(s.made);
      expect(s.capsule.height).toBeGreaterThanOrEqual(s.eyeHeight);
    }
  });

  it('stand as tall as whoever takes them, with that one’s build, from a vätte to a troll', () => {
    const bear = shapeById('bear')!;
    const { made, capsule } = bear;
    let least = Infinity;
    let most = 0;
    for (const p of PEOPLES)
      for (const height of [p.height.min, p.height.mean, p.height.max]) {
        const plain = defaultAppearance(p);
        const bearer = { ...plain, height, proportions: { ...plain.proportions, build: 0.6 } };
        const a = inShape(bear, 'black', bearer);
        expect(a.people).toBe('bear');
        expect(a.height).toBe(height);
        expect(a.proportions).toEqual(bearer.proportions);
        // The body it is in takes that height and that build as they are.
        const body = bodyById(a.people)!;
        expect(clampAppearance(a, body)).toMatchObject({ height, proportions: a.proportions });
        // Its girth and its eyes go with it: a bear's proportions at every size.
        const size = height / made;
        const c = capsuleInShape(bear, height);
        expect(c.height).toBeCloseTo(height, 9);
        expect(c.radius).toBeCloseTo(capsule.radius * size, 9);
        expect(eyesInShape(bear, height)).toBeCloseTo(bear.eyeHeight * size, 9);
        least = Math.min(least, height);
        most = Math.max(most, height);
      }
    expect([least, most]).toEqual([0.95, 3.2]);
    // With nobody in it, it is the beast as its meshes were made.
    expect(inShape(bear).height).toBe(made);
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
