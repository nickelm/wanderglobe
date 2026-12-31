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
    expect(SHAPES.map((s) => [s.id, s.name, s.beast])).toEqual([
      ['bear', 'björnhamn', 'björn'],
      ['wolf', 'varghamn', 'varg'],
      ['boar', 'galthamn', 'galt'],
      ['stag', 'hjorthamn', 'hjort'],
    ]);
    for (const s of SHAPES) {
      expect('height' in s).toBe(false);
      expect(s.eyeHeight).toBeGreaterThan(0.7 * s.made);
      expect(s.eyeHeight).toBeLessThan(s.made);
      expect(s.capsule.height).toBeGreaterThanOrEqual(s.eyeHeight);
    }
  });

  it.each(SHAPES)('stand as tall as whoever takes them, from a kobold to a troll: $id', (s) => {
    const { made, capsule } = s;
    let least = Infinity;
    let most = 0;
    for (const p of PEOPLES)
      for (const height of [p.height.min, p.height.mean, p.height.max]) {
        const plain = defaultAppearance(p);
        const bearer = { ...plain, height, proportions: { ...plain.proportions, build: 0.6 } };
        const a = inShape(s, 'black', bearer);
        expect(a.people).toBe(s.id);
        expect(a.height).toBe(height);
        expect(a.proportions).toEqual(bearer.proportions);
        // The body it is in takes that height and that build as they are.
        const body = bodyById(a.people)!;
        expect(clampAppearance(a, body)).toMatchObject({ height, proportions: a.proportions });
        // Its girth and its eyes go with it: the beast's proportions at every size.
        const size = height / made;
        const c = capsuleInShape(s, height);
        expect(c.height).toBeCloseTo(height, 9);
        expect(c.radius).toBeCloseTo(capsule.radius * size, 9);
        expect(eyesInShape(s, height)).toBeCloseTo(s.eyeHeight * size, 9);
        least = Math.min(least, height);
        most = Math.max(most, height);
      }
    expect([least, most]).toEqual([0.95, 3.2]);
    // With nobody in it, it is the beast as its meshes were made.
    expect(inShape(s).height).toBe(made);
  });

  it('take the coat that is asked for, and their first for one they do not have', () => {
    const coats = (id: string) => shapeById(id)!.furs.map((f) => f.id);
    expect(coats('bear')).toEqual(['brown', 'black', 'gray', 'pale']);
    expect(coats('wolf')).toEqual(['gray', 'black', 'brown', 'pale']);
    expect(coats('boar')).toEqual(['black', 'rust', 'gray', 'pale']);
    expect(coats('stag')).toEqual(['red', 'brown', 'gray', 'pale']);
    for (const s of SHAPES) {
      s.furs.forEach((f, i) => expect(inShape(s, f.id).skin.index).toBe(i));
      expect(inShape(s).skin.index).toBe(0);
      expect(inShape(s, 'plaid').skin.index).toBe(0);
      for (const f of s.furs)
        for (const c of [f.coat, f.pale, f.bare, f.horn]) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('are named by an address, with a coat after a dot', () => {
    expect(shapeNamed('bear')).toMatchObject({ id: 'bear' });
    expect(shapeNamed('bear.black')).toEqual({ id: 'bear', fur: 'black' });
    expect(shapeNamed('wolf.pale')).toEqual({ id: 'wolf', fur: 'pale' });
    expect(shapeNamed('boar.rust')).toEqual({ id: 'boar', fur: 'rust' });
    expect(shapeNamed('stag.red')).toEqual({ id: 'stag', fur: 'red' });
    for (const no of ['', 'human', 'moose', '.black']) expect(shapeNamed(no), no).toBeNull();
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
    for (const s of SHAPES) {
      const seen = gearInShape(s, e);
      expect(Object.keys(seen.items).sort()).toEqual(['mainHand', 'offHand']);
      expect(seen.items.mainHand).toBe(e.items.mainHand);
      expect(seen.drawn).toBe(true);
    }
    // The character's own gear is as it was.
    expect(Object.keys(e.items)).toHaveLength(4);
  });
});
