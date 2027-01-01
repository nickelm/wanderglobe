/**
 * Planted trees (WP-2.294): the crowns' table against the trees' file, the shape a plan's tree takes,
 * and the places where lights hang, on the leaves that are drawn and out of them.
 */
import { describe, expect, it } from 'vitest';
import {
  crownPlaces,
  grownKind,
  massPlaces,
  PLANTED,
  placesOnTree,
  plantedTree,
  turned,
} from '../src/world/placement/crowns';
import type { LeafMass } from '../src/world/placement/crowns';
import { TREE_HEIGHT } from '../src/world/placement/trees';
import CROWNS from '../src/data/treeCrowns.json';
import { CARD_REACH } from '../src/render/common/models/treeKit';
import type { TreeMesh } from '../src/render/common/models/treeKit';
import { readTrees } from '../tools/treeKitFile';

const trees = readTrees('grown');

/** The middles and half sides of a form's cards. */
function cardsOf(m: TreeMesh): { at: number[]; half: number }[] {
  const out = [];
  for (let v = 0; v < m.position.length / 3; v++) {
    if (m.offset[4 * v + 3]! < 64 || m.card[4 * v + 3] !== 127) continue;
    const arm = [0, 1, 2].map((c) => (m.offset[4 * v + c]! / 127) * CARD_REACH);
    const at = arm.map((a, c) => m.position[3 * v + c]! - a);
    out.push({ at, half: Math.hypot(...arm) / Math.SQRT2 });
  }
  return out;
}

describe('the table of crowns', () => {
  it('is the trees’ file’s', () => {
    for (const [id, c] of Object.entries(CROWNS)) {
      const about = trees.get(id)!.about;
      expect({ ...c, under: 0 }, id).toEqual({
        height: about.height,
        spread: about.spread,
        clear: about.clear,
        under: 0,
        masses: JSON.parse(JSON.stringify(about.masses)),
      });
    }
    const grown = [...trees.values()].filter((t) => !t.about.plant && t.about.masses.length);
    expect(Object.keys(CROWNS).length).toBe(grown.length);
  });

  it('has the northern villages’ species and no palm', () => {
    for (const s of ['oak', 'broadleaf', 'birch', 'fir', 'pine', 'poplar'])
      expect(grownKind(`tree:${s}`)).toBe(`tree-${s}`);
    for (const s of ['tree:palm', 'tree:acacia', 'tree:palm-green', 'plant:fern', 'bench'])
      expect(grownKind(s)).toBeNull();
  });
});

describe('a planted tree', () => {
  it('fills the crown the plan gives it and no more, and stands no giant', () => {
    for (const s of ['oak', 'broadleaf', 'birch'] as const)
      for (const scale of [0.3, 0.45, 0.6, 0.84, 1.16])
        for (let seed = 1; seed < 40; seed++) {
          const kind = grownKind(`tree:${s}`)!;
          const t = plantedTree(kind, seed * 7919, scale);
          expect(plantedTree(kind, seed * 7919, scale)).toEqual(t);
          const c = (CROWNS as Record<string, { height: number; spread: number }>)[t.id]!;
          expect(c.height * t.size).toBeLessThanOrEqual(
            PLANTED.tall * TREE_HEIGHT[kind] * scale + 1e-9,
          );
          expect(c.spread * t.size).toBeLessThan(1.5 * PLANTED.crown * scale);
        }
  });

  it('comes in few shapes at a street’s size', () => {
    const ids = new Set(
      Array.from({ length: 200 }, (_, i) => plantedTree('tree-broadleaf', i * 31, 0.45).id),
    );
    expect(ids.size).toBeLessThan(3);
  });
});

describe('the places on a crown', () => {
  it('lie on the drawn leaves, outside', () => {
    for (const id of [
      'oak-grown',
      'broadleaf-young',
      'broadleaf-grown',
      'birch-young',
      'fir-grown',
    ]) {
      const cards = cardsOf(trees.get(id)!.forms[0]);
      const { outside } = placesOnTree(id);
      expect(outside.length, id).toBeGreaterThan(80);
      const off = outside
        .map((p) =>
          Math.min(
            ...cards.map(
              (c) => Math.hypot(c.at[0]! - p.x, c.at[2]! - p.y, c.at[1]! - p.z) - c.half,
            ),
          ),
        )
        .sort((a, b) => a - b);
      // Within a hand of the leaves' reach, nearly all.
      expect(off[Math.floor(0.9 * off.length)], id).toBeLessThan(0.4);
    }
  });

  it('have air under them, below', () => {
    for (const id of ['oak-grown', 'oak-old', 'broadleaf-grown', 'birch-grown']) {
      const cards = cardsOf(trees.get(id)!.forms[0]);
      const { under } = placesOnTree(id);
      expect(under.length, id).toBeGreaterThan(8);
      const open = under.filter((p) => p.free > 2.5);
      expect(open.length, id).toBeGreaterThan(4);
      let free = 0;
      for (const p of open) {
        const inside = cards.filter((c) => {
          const [x, z, y] = [c.at[0]! - p.x, c.at[2]! - p.y, c.at[1]!];
          return y < p.z - 0.9 && y > p.z - 2.5 && Math.hypot(x, z) < c.half * 0.7;
        });
        if (inside.length === 0) free++;
      }
      expect(free / open.length, id).toBeGreaterThan(0.85);
    }
  });

  it('scale and turn with their tree', () => {
    const a = crownPlaces('oak', 5, 1.1);
    expect(a.under.length).toBeGreaterThan(5);
    expect(crownPlaces('oak', 5, 1.1)).toEqual(a);
    expect(crownPlaces('palm', 5, 1).outside).toEqual([]);
    const p = turned(a.outside[0]!, { x: 10, y: 20, z: 3, angle: Math.PI / 2 });
    expect(p.x).toBeCloseTo(10 - a.outside[0]!.y, 9);
    expect(p.y).toBeCloseTo(20 + a.outside[0]!.x, 9);
    expect(p.z).toBeCloseTo(3 + a.outside[0]!.z, 9);
  });

  it('are found on masses alone', () => {
    const masses: LeafMass[] = [0, 1, 2].map((k) => ({
      x: 2 * k,
      y: 0,
      z: 6 + 0.4 * k,
      radius: 1.6,
      half: 1.2,
      kind: 'leafy',
      seed: k,
    }));
    const { outside, under } = massPlaces(masses, 0);
    expect(outside.length).toBeGreaterThan(20);
    expect(under.length).toBeGreaterThan(2);
    for (const p of under) expect(p.free).toBeCloseTo(p.z, 6);
  });
});
