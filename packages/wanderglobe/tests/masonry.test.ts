/** The broken masonry of a host's sites (WP-3.18): its cells, its mesh and what a body meets of it. */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { buildMasonry, Corners } from '../src/render/world/sites/masonryMesh';
import type { Solid } from '../src/world/obstacles';
import { MASONRY, slabsOf } from '../src/world/sites/masonry';
import type { SiteStone } from '../src/world/sites/site';
import { frameOf, stoneSolids } from '../src/world/sites/stones';
import { at, R } from './madeWorld';

const stone = (o: Partial<SiteStone>): SiteStone => {
  const d = at(0, 0);
  return {
    ...{ dir: [d.x, d.y, d.z], heading: 0.7, size: [8, 1, 3], lean: 0, shape: 'wall' },
    ...{ what: 'wall', ...o },
  };
};
/** Some of each shape, on different places so that their dice differ. */
const many = (o: Partial<SiteStone>, n = 12): SiteStone[] =>
  Array.from({ length: n }, (_, k) => {
    const d = at(40 * k, 25 * k);
    return stone({ dir: [d.x, d.y, d.z], heading: 0.5 * k, ...o });
  });
const SHAPES: Partial<SiteStone>[] = [
  {},
  { size: [6, 1.8, 1.2] },
  { size: [7, 0.8, 2.6], even: true },
  { shape: 'gable', size: [13, 1.4, 19] },
  { shape: 'gable', size: [7, 0.9, 6] },
  { shape: 'tower', size: [7, 7, 20] },
];

/** The mesh in the stone's own meters: along it, over the ground, across it. */
function meshOf(s: SiteStone): { p: number[]; kind: number }[] {
  const out = new Corners();
  const origin = new Vec3d(...s.dir).scale(R + 100);
  buildMasonry(out, s, 100, R, origin, () => 0);
  const f = frameOf(s, 100, R);
  return Array.from({ length: out.count }, (_, v) => {
    const d = new Vec3d(...(out.position.slice(v * 3, v * 3 + 3) as [number, number, number]));
    d.add(origin).sub(f.at);
    return { p: [d.dot(f.x), d.dot(f.y), d.dot(f.z)], kind: out.kind[v]! };
  });
}
function solidsOf(s: SiteStone): Solid[] {
  const got: Solid[] = [];
  stoneSolids([s], () => 100, R, (b) => got.push(b)); // prettier-ignore
  return got;
}
/** Whether a point of the stone's own frame lies in a solid grown by `room` m. */
function met(s: SiteStone, solids: Solid[], p: number[], room: number): boolean {
  const f = frameOf(s, 100, R);
  const q = f.at.clone().addScaled(f.x, p[0]!).addScaled(f.y, p[1]!).addScaled(f.z, p[2]!); // prettier-ignore
  const high = q.length() - R;
  const d = q.clone().normalize();
  return solids.some((b) => {
    const e = d.clone().sub(b.at);
    return (
      Math.abs(e.dot(b.ax)) * R < b.halfLength + room &&
      Math.abs(e.dot(b.side)) * R < b.halfWidth + room &&
      high < b.top + room &&
      high > b.base - room
    );
  });
}

describe('broken masonry', () => {
  it('is no larger than its stone, and has no triangle without a size', () => {
    for (const o of SHAPES)
      for (const s of many(o)) {
        const mesh = meshOf(s).filter((c) => c.kind < 2);
        const [long, thick, high] = s.size;
        for (const { p } of mesh) {
          expect(p.every(Number.isFinite)).toBe(true);
          expect(Math.abs(p[0]!)).toBeLessThan(long / 2 + 0.6);
          expect(p[1]!).toBeLessThan(high + 0.6);
          // A gable's buttresses stand before it.
          expect(p[2]!).toBeGreaterThan(-thick / 2 - (s.shape === 'gable' ? 2.2 : 0.4));
          expect(p[2]!).toBeLessThan(thick / 2 + 0.4);
        }
        expect(Math.max(...mesh.map((c) => c.p[1]!))).toBeGreaterThan(0.6 * high);
      }
  });

  it('has faces without a gap: every inner edge belongs to two triangles', () => {
    for (const o of SHAPES)
      for (const s of many(o, 5)) {
        const slab = slabsOf(s)[0]!;
        const mesh = meshOf(s);
        // The near face, up to its first corner of another kind.
        const face: number[][] = [];
        for (let v = 0; v + 2 < mesh.length && mesh[v]!.kind === 0; v += 3) face.push([0, 1, 2].map((c) => v + c)); // prettier-ignore
        const name = (v: number) => mesh[v]!.p.map((x) => x.toFixed(3)).join();
        const edges = new Map<string, number>();
        const near = face.filter((t) =>
          t.every((v) => mesh[v]!.p[2]! < (slab.thick - s.size[1]) / 2),
        );
        for (const t of near)
          for (let c = 0; c < 3; c++) {
            const e = [name(t[c]!), name(t[(c + 1) % 3]!)].sort().join('|');
            edges.set(e, (edges.get(e) ?? 0) + 1);
          }
        const lone = [...edges].filter(([, n]) => n === 1).length;
        // As many as the outline has: one a side of a cell that faces a fallen one, and the foot's.
        const { cols, stands } = slab;
        const rows = slab.rows.length - 1;
        const has = (i: number, j: number) =>
          i >= 0 && i < cols && j >= 0 && j < rows && stands[j * cols + i] === 1;
        let outline = 0;
        for (let i = 0; i < cols; i++)
          for (let j = 0; j < rows; j++)
            if (has(i, j))
              for (const [a, b] of [
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1],
              ])
                if (!has(i + a!, j + b!)) outline++;
        expect(lone).toBe(outline);
        expect(Math.max(...edges.values())).toBe(2);
      }
  });

  it('stops a body where it is drawn, to half a meter', () => {
    for (const o of SHAPES)
      for (const s of many(o)) {
        const solids = solidsOf(s);
        const drawn = meshOf(s).filter((c) => c.kind < 2 && c.p[1]! > 0.4);
        const missed = drawn.filter((c) => !met(s, solids, c.p, 0.5));
        expect(missed.length / drawn.length).toBeLessThan(0.02);
      }
  });

  it('lets a body through a door and an arrow through a window', () => {
    for (const s of many({ shape: 'gable', size: [13, 1.4, 19] })) {
      const solids = solidsOf(s);
      for (const y of [0.5, 1.2, 1.9]) expect(met(s, solids, [0, y, 0], 0.4)).toBe(false);
      expect(met(s, solids, [0, 0.45 * 19, 0], 0.4)).toBe(false);
      expect(met(s, solids, [4, 1.5, 0], 0)).toBe(true);
    }
  });

  it("leaves the corner between a tower's two walls open", () => {
    for (const s of many({ shape: 'tower', size: [8, 6, 12] })) {
      const solids = solidsOf(s);
      expect(met(s, solids, [2, 1, 1.2], 0.3)).toBe(false);
      expect(met(s, solids, [-3.8, 1, 0], 0)).toBe(true);
      expect(met(s, solids, [0, 1, -2.8], 0)).toBe(true);
    }
  });

  it('keeps a body on the kerb of a pool and lets it down inside', () => {
    const s = stone({ shape: 'basin', size: [6.4, 6.4, 1.4] });
    const solids = solidsOf(s);
    for (let k = 0; k < 24; k++) {
      const a = (k * Math.PI) / 12;
      const p = (r: number, y: number) => [r * Math.cos(a), y, r * Math.sin(a)];
      expect(met(s, solids, p(2.95, 1.2), 0.05), `${k}`).toBe(true);
      expect(met(s, solids, p(2.2, MASONRY.bed + 0.3), 0.2)).toBe(false);
      expect(met(s, solids, p(2.2, MASONRY.bed - 0.1), 0)).toBe(true);
    }
  });

  it('leaves no stone at an arch that only one other holds', () => {
    let arches = 0;
    for (const s of many({ shape: 'gable', size: [12, 1.4, 14] }, 30))
      for (const b of slabsOf(s)) {
        if (!b.dressed) continue;
        const n = b.rows.length - 1;
        const at = (i: number, j: number): number =>
          i < 0 || i >= b.cols || j >= n ? 0 : b.stands[j * b.cols + i]!;
        for (let j = 2; j < n; j++)
          for (let i = 0; i < b.cols; i++) {
            if (!at(i, j) || !b.dressed((i + 0.5) * b.dx, (b.rows[j]! + b.rows[j + 1]!) / 2))
              continue;
            arches++;
            expect(at(i - 1, j) + at(i + 1, j) + at(i, j - 1) + at(i, j + 1)).toBeGreaterThan(1);
          }
      }
    expect(arches).toBeGreaterThan(100);
  });

  it('gives full cover where a wall kept its height', () => {
    for (const s of many({ size: [8, 0.8, 2.3], even: true })) {
      const solids = solidsOf(s);
      // Its ends may have lost a stone.
      for (let x = -3; x <= 3; x += 0.25)
        for (const y of [0.3, 1, 1.8]) expect(met(s, solids, [x, y, 0], 0), `${x} ${y}`).toBe(true);
    }
  });

  it('comes out the same each time, and differs from place to place', () => {
    const [a, b] = many({}, 2);
    expect(slabsOf(a!)).toEqual(slabsOf({ ...a! }));
    expect(slabsOf({ ...b!, heading: a!.heading })[0]!.stands).not.toEqual(slabsOf(a!)[0]!.stands);
  });

  it('costs a wall a few hundred triangles', () => {
    const cost = (o: Partial<SiteStone>) => Math.max(...many(o).map((s) => meshOf(s).length / 3));
    expect(cost({})).toBeLessThan(420);
    expect(cost({ shape: 'gable', size: [13, 1.4, 19] })).toBeLessThan(2600);
  });
});
