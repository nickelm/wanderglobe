/**
 * The forest floor's saplings and bushes as grown plants (WP-2.159), without a GPU: their budgets, one
 * list of triangles for all shapes of a kind, a stem in the ground, sprays that leave the wood, the
 * sizes the floor places them by, the painted sprays, and which young leafy trees are birches.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseTrees, treeKitUrl } from '../src/render/common/models/treeKit';
import type { GrownTree, TreeMesh } from '../src/render/common/models/treeKit';
import {
  GROWN_PLANTS,
  GROWN_UNDER,
  isBirch,
  plantCorners,
} from '../src/render/world/ground/undergrowth';
import { FLOOR_HEIGHT } from '../src/world/forestFloor';
import type { FloorKind } from '../src/world/forestFloor';
import { LEAF_CUT, LEAF_GRID } from '../src/workers/leafKit';
import { BARE_SPRAY, SPRAY_SHEET, sprayAtlas } from '../src/workers/sprayKit';

/** Triangles: near (to `GROWN_UNDER.from`) and far. */
const BUDGET = [250, 60] as const;
const SHAPES: Record<string, readonly [FloorKind, string[]]> = {
  'sapling-fir': ['floor-sapling-fir', ['slim', 'broad']],
  'sapling-broad': ['floor-sapling-leaf', ['tall', 'bowed']],
  'sapling-birch': ['floor-sapling-leaf', ['tall', 'bowed']],
  bush: ['floor-bush', ['leafy', 'hazel', 'arching']],
};

const b = readFileSync(fileURLToPath(treeKitUrl()));
const all = parseTrees(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
const plants = [...all.values()].filter((t) => t.about.plant);

type P = readonly [number, number, number];
const at = (m: TreeMesh, i: number): P => [0, 1, 2].map((c) => m.position[i * 3 + c]!) as never;
const isCard = (m: TreeMesh, i: number) => m.offset[i * 4 + 3]! > 0;
const off = (a: P, q: P) => Math.hypot(a[0] - q[0], a[1] - q[1], a[2] - q[2]);

/** How far a point lies from the edges of the wood (m). */
function toWood(m: TreeMesh, p: P): number {
  let best = Infinity;
  for (let i = 0; i < m.index.length; i++) {
    const [u, v] = [m.index[i]!, m.index[i % 3 === 2 ? i - 2 : i + 1]!];
    if (isCard(m, u)) break;
    const [q, r] = [at(m, u), at(m, v)];
    const d = [r[0] - q[0], r[1] - q[1], r[2] - q[2]] as const;
    const l = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
    const s = (p[0] - q[0]) * d[0] + (p[1] - q[1]) * d[1] + (p[2] - q[2]) * d[2];
    const k = Math.min(1, Math.max(0, s / (l || 1)));
    best = Math.min(best, off(p, [q[0] + d[0] * k, q[1] + d[1] * k, q[2] + d[2] * k]));
  }
  return best;
}

describe('the undergrowth of the tree kit', () => {
  it('has every kind in every shape', () => {
    const want = Object.entries(SHAPES).flatMap(([k, [, shapes]]) =>
      shapes.map((s) => `${k}-${s}`),
    );
    expect(plants.map((t) => t.id).sort()).toEqual(want.sort());
    expect(Object.keys(GROWN_PLANTS).sort()).toEqual(Object.keys(SHAPES).sort());
  });

  it.each(Object.keys(SHAPES))('draws all shapes of a %s by one list of triangles', (kind) => {
    const shapes = plants.filter((t) => t.about.kind === kind);
    for (const k of [0, 1]) {
      const first = shapes[0]!.forms[k]!;
      for (const t of shapes) {
        expect(t.forms[k]!.index).toEqual(first.index);
        expect(t.forms[k]!.position.length).toBe(first.position.length);
      }
      // And they are shapes, not one shape over again.
      expect(new Set(shapes.map((t) => t.forms[k]!.position.join())).size).toBe(shapes.length);
    }
  });
});

describe.each(plants.map((t) => [t.id, t] as [string, GrownTree]))('%s', (_, plant) => {
  it('keeps its budgets', () => {
    plant.forms.forEach((m, k) => expect(m.index.length / 3).toBeLessThanOrEqual(BUDGET[k]!));
  });

  it('reaches under the ground, and its leaves stay above it', () => {
    for (const m of plant.forms) {
      const ys = (card: boolean) =>
        Array.from({ length: m.position.length / 3 }, (_, i) => i)
          .filter((i) => isCard(m, i) === card)
          .map((i) => at(m, i)[1]);
      expect(Math.min(...ys(false))).toBeLessThan(-0.04);
      expect(Math.min(...ys(true))).toBeGreaterThan(-0.12);
    }
  });

  it('is about as tall as the floor has it', () => {
    const today = FLOOR_HEIGHT[SHAPES[plant.about.kind]![0]];
    expect(plant.about.height / today).toBeGreaterThan(0.8);
    expect(plant.about.height / today).toBeLessThan(1.3);
  });

  it('hangs every near spray on the wood, by its foot', () => {
    const [m] = plant.forms;
    for (let i = 0; i < m.position.length / 3; i++) {
      if (!isCard(m, i)) continue;
      const arm = [0, 1, 2].map((c) => (m.offset[i * 4 + c]! / 127) * plant.about.reach!);
      const p = at(m, i);
      expect(toWood(m, [p[0] - arm[0]!, p[1] - arm[1]!, p[2] - arm[2]!])).toBeLessThan(0.06);
    }
  });

  it('is laid out as the shader reads it', () => {
    const [m] = plant.forms;
    const out = plantCorners([{ mesh: m, reach: plant.about.reach! }]);
    const n = m.position.length / 3;
    expect(out.length).toBe(n * 28);
    for (let i = 0; i < n; i++) {
      const q = i * 28;
      expect([...out.slice(q, q + 3)]).toEqual([...at(m, i)]);
      expect(out[q + 15]).toBe(isCard(m, i) ? 1 : 0);
      if (!isCard(m, i)) continue;
      // The axis across a card lies in the card: at right angles to its normal.
      const dot = [0, 1, 2].reduce((s, c) => s + out[q + 24 + c]! * out[q + 8 + c]!, 0);
      expect(Math.abs(dot)).toBeLessThan(0.03);
      expect(Math.hypot(out[q + 24]!, out[q + 25]!, out[q + 26]!)).toBeCloseTo(1, 4);
    }
  });
});

describe('the painted sprays', () => {
  const tile = 128;
  const atlas = sprayAtlas(tile);

  it('are the same every time, and leave their tiles’ edges clear', () => {
    sprayAtlas(tile).mips.forEach((m, i) => expect(m).toEqual(atlas.mips[i]));
    const top = atlas.mips[0]!;
    // The foot of a spray stands on the lower edge: only the sides and the top are clear.
    for (let k = 0; k < LEAF_GRID; k++)
      for (let i = 0; i < atlas.size; i++) {
        for (const x of [k * tile, (k + 1) * tile - 1])
          expect(top[(i * atlas.size + x) * 4 + 3]).toBeLessThan(LEAF_CUT * 255);
        const y = (k + 1) * tile - 1;
        expect(top[(y * atlas.size + i) * 4 + 3]).toBeLessThan(LEAF_CUT * 255);
      }
  });

  it('are airy, and the bare one a twig', () => {
    SPRAY_SHEET.forEach((kind, k) => {
      expect(atlas.covers[k], kind).toBeGreaterThan(k === BARE_SPRAY ? 0.03 : 0.15);
      expect(atlas.covers[k], kind).toBeLessThan(k === BARE_SPRAY ? 0.15 : 0.5);
    });
  });
});

describe('a young leafy tree', () => {
  it('is a birch the more often, the colder it is', () => {
    const share = (meanT: number) => {
      let n = 0;
      for (let i = 0; i < 4000; i++) if (isBirch((i / 4000) * 2 * Math.PI, meanT)) n++;
      return n / 4000;
    };
    expect(share(-3)).toBeCloseTo(GROWN_UNDER.birch[0], 1);
    expect(share(18)).toBeCloseTo(GROWN_UNDER.birch[1], 1);
    expect(share(7)).toBeLessThan(share(3));
  });
});
