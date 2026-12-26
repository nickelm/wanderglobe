import { describe, expect, it } from 'vitest';
import { enlarge, HELD_LARGE, largeFor } from '../src/app/character/large';
import type { HeldKind } from '../src/app/character/large';

const grown = (kind: HeldKind, p: [number, number, number], own = 1) => {
  enlarge(largeFor(kind, own), p);
  return p;
};

describe('how large what is held is drawn (D-1219)', () => {
  it('leaves the grip and the pommel as they are, for the fingers and the belly', () => {
    for (const kind of ['oneHanded', 'twoHanded', 'staff'] as const) {
      expect(grown(kind, [0.02, 0.03, 0.02])).toEqual([0.02, 0.03, 0.02]);
      expect(grown(kind, [0.02, -0.4, 0])).toEqual([0.02, -0.4, 0]);
    }
  });

  it('gives the blade, the head and the limbs of a bow their full size', () => {
    expect(grown('oneHanded', [0, 0.79, 0])[1]).toBeCloseTo(0.79 * HELD_LARGE.oneHanded);
    expect(grown('twoHanded', [0, 0.7, 0.25])[2]).toBeCloseTo(0.25 * HELD_LARGE.twoHanded);
    expect(grown('bow', [0, -0.8, 0])[1]).toBeCloseTo(-0.8 * HELD_LARGE.bow);
  });

  it('never folds a haft: what is further out stays further out', () => {
    let last = -Infinity;
    for (let y = -0.9; y < 1.2; y += 0.005) {
      const at = grown('oneHanded', [0, y, 0])[1];
      expect(at).toBeGreaterThan(last);
      last = at;
    }
  });

  it('makes a shield broader and no thicker, and a troll’s blade half as much larger', () => {
    expect(grown('shield', [0.3, 0.3, 0.1])[2]).toBe(0.1);
    expect(largeFor('oneHanded', 1.6).size - 1).toBeCloseTo((HELD_LARGE.oneHanded - 1) / 2);
    expect(largeFor('twoHanded', 1.6).size).toBe(HELD_LARGE.twoHanded);
  });
});
