/**
 * The forest floor's saplings, bushes and ferns and the open land's bushes as grown plants (WP-2.159,
 * WP-2.160a), without a GPU: their budgets, one list of triangles for all shapes of a kind, a stem in
 * the ground, sprays that leave the wood, fronds that are one strip, the sizes the layers place them by,
 * the painted sprays and fronds, and which young leafy trees are birches.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseTrees, treeKitUrl } from '../src/render/common/models/treeKit';
import type { GrownTree, TreeMesh } from '../src/render/common/models/treeKit';
import {
  GROWN_PLANTS,
  GROWN_UNDER,
  grownKinds,
  isBirch,
  plantCorners,
} from '../src/render/world/ground/undergrowth';
import { FLOOR_KIT, GROUND_KIT } from '../src/render/world/ground/coverKit';
import { BUSH_LOOK } from '../src/render/world/ground/coverPaint';
import { FLOOR_HEIGHT } from '../src/world/forestFloor';
import { COVER_HEIGHT } from '../src/world/groundCover';
import { LEAF_CUT, LEAF_GRID } from '../src/workers/leafKit';
import { BARE_OPEN, FRONDS, OPEN_SHEET, openAtlas } from '../src/workers/openKit';
import { BARE_SPRAY, SPRAY_SHEET, sprayAtlas } from '../src/workers/sprayKit';

/** Triangles: near (to `GROWN_UNDER.from`), far, and from `GROWN_UNDER.last`. */
const BUDGET = [250, 60, 32] as const;
/** Each kind's height as the specs have it where it is drawn (m), and its shapes. */
const SHAPES: Record<string, readonly [number, string[]]> = {
  'sapling-fir': [FLOOR_HEIGHT['floor-sapling-fir'], ['slim', 'broad']],
  'sapling-broad': [FLOOR_HEIGHT['floor-sapling-leaf'], ['tall', 'bowed']],
  'sapling-birch': [FLOOR_HEIGHT['floor-sapling-leaf'], ['tall', 'bowed']],
  bush: [FLOOR_HEIGHT['floor-bush'], ['leafy', 'hazel', 'arching']],
  shrub: [COVER_HEIGHT['cover-bush'] * BUSH_LOOK.scale, ['round', 'spreading', 'tall']],
  'shrub-dry': [COVER_HEIGHT['cover-bush-dry'] * BUSH_LOOK.scale, ['round', 'spreading']],
  // A tall fern stands for the largest alone; the loose one lies lower than the spec did.
  fern: [FLOOR_HEIGHT['floor-fern'], ['shuttle', 'loose', 'tall']],
};

const b = readFileSync(fileURLToPath(treeKitUrl()));
const all = parseTrees(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
const plants = [...all.values()].filter((t) => t.about.plant);

type P = readonly [number, number, number];
const at = (m: TreeMesh, i: number): P => [0, 1, 2].map((c) => m.position[i * 3 + c]!) as never;
const isCard = (m: TreeMesh, i: number) => m.offset[i * 4 + 3]! > 0;
const isStrip = (m: TreeMesh, i: number) => isCard(m, i) && Math.abs(m.card[i * 4 + 3]!) < 38;
const formsOf = (t: GrownTree) => (t.last ? [...t.forms, t.last] : t.forms);
const mounds = (t: GrownTree) => t.about.kind.startsWith('shrub');
const isFern = (t: GrownTree) => t.about.kind === 'fern';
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
    for (const [k, first] of formsOf(shapes[0]!).entries()) {
      for (const t of shapes) {
        expect(formsOf(t)[k]!.index).toEqual(first.index);
        expect(formsOf(t)[k]!.position.length).toBe(first.position.length);
      }
      // And they are shapes, not one shape over again.
      expect(new Set(shapes.map((t) => formsOf(t)[k]!.position.join())).size).toBe(shapes.length);
    }
  });

  it('has a farthest form of what open land shows', () => {
    for (const t of plants) expect(t.last !== undefined, t.id).toBe(isFern(t) || mounds(t));
  });

  it('stands for the floor’s young trees, bushes and ferns, and the open land’s', () => {
    expect([...grownKinds(FLOOR_KIT.kinds)].sort()).toEqual([
      'floor-bush',
      'floor-fern',
      'floor-sapling-fir',
      'floor-sapling-leaf',
    ]);
    expect([...grownKinds(GROUND_KIT.kinds)].sort()).toEqual([
      'cover-bush',
      'cover-bush-dry',
      'cover-fern',
      'cover-fern-tall',
    ]);
  });
});

describe.each(plants.map((t) => [t.id, t] as [string, GrownTree]))('%s', (_, plant) => {
  it('keeps its budgets', () => {
    formsOf(plant).forEach((m, k) => expect(m.index.length / 3).toBeLessThanOrEqual(BUDGET[k]!));
  });

  it('reaches under the ground, and its leaves stay above it', () => {
    for (const m of isFern(plant) ? [] : plant.forms) {
      const ys = (card: boolean) =>
        Array.from({ length: m.position.length / 3 }, (_, i) => i)
          .filter((i) => isCard(m, i) === card)
          .map((i) => at(m, i)[1]);
      expect(Math.min(...ys(false))).toBeLessThan(-0.04);
      // The lowest leaves of a mound go into the grass.
      expect(Math.min(...ys(true))).toBeGreaterThan(mounds(plant) ? -0.32 : -0.12);
    }
  });

  it('is about as tall as the floor has it', () => {
    const [today] = SHAPES[plant.about.kind]!;
    expect(plant.about.height / today).toBeGreaterThan(isFern(plant) ? 0.6 : 0.8);
    expect(plant.about.height / today).toBeLessThan(1.3);
  });

  it.runIf(isFern(plant))('is fronds, each one strip from the root to its tip', () => {
    for (const m of formsOf(plant)) {
      const n = m.position.length / 3;
      for (let i = 0; i < n; i += 2) {
        expect(isStrip(m, i) && isStrip(m, i + 1)).toBe(true);
        // Left and right of one midrib.
        for (let c = 0; c < 3; c++)
          expect(Math.abs(m.offset[i * 4 + c]! + m.offset[(i + 1) * 4 + c]!)).toBeLessThan(2);
      }
      // Its fronds all begin at the root, and none goes far under the ground.
      const rib = (i: number) => [0, 1, 2].map((c) => (at(m, i)[c]! + at(m, i + 1)[c]!) / 2);
      for (let i = 0; i < n; i += 2) {
        if (m.uv[i * 2 + 1]! % (1 / 3) < 1e-3) expect(Math.hypot(...rib(i))).toBeLessThan(0.07);
        expect(rib(i)[1]).toBeGreaterThan(-0.15);
      }
    }
  });

  it.runIf(!isFern(plant) && !mounds(plant))('hangs every near spray on the wood', () => {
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

describe('the painted fronds and the open land’s sprays', () => {
  const tile = 128;
  const atlas = openAtlas(tile);

  it('are the same every time, airy, and the bare one a twig', () => {
    openAtlas(tile).mips.forEach((m, i) => expect(m).toEqual(atlas.mips[i]));
    OPEN_SHEET.forEach((kind, k) => {
      expect(atlas.covers[k], kind).toBeGreaterThan(k === BARE_OPEN ? 0.03 : 0.2);
      expect(atlas.covers[k], kind).toBeLessThan(k === BARE_OPEN ? 0.15 : 0.6);
    });
  });

  it('hold each frond’s midrib from its foot to near its tip', () => {
    const top = atlas.mips[0]!;
    for (let k = 0; k < FRONDS; k++)
      for (let y = 2; y < tile * 0.93; y++)
        expect(top[(y * atlas.size + k * tile + tile / 2) * 4 + 3]).toBeGreaterThan(LEAF_CUT * 255);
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
