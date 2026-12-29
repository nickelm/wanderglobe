import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import { neighborTile, parentTile, tileForDirection } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import {
  CORNERS,
  cutJunctionErrors,
  EDGE_STEPS,
  LodCut,
  MORPH_RATE,
  morphSources,
  nodeId,
  vertexMorph,
} from '../src/render/common/terrain/lodCut';
import type { CutLeaf } from '../src/render/common/terrain/lodCut';
import { DEFAULT_LOD, TILE_SEGMENTS } from '../src/render/common/terrain/quadtree';
import type { LodOptions, LodView } from '../src/render/common/terrain/quadtree';

const R = 500_000;
const S = TILE_SEGMENTS;

/** A synthetic surface whose levels differ, so the morph moves things: height (m) at d on level L. */
function height(d: Readonly<Vec3d>, level: number): number {
  const base = 900 * Math.sin(9 * d.x + 4 * d.y) * Math.cos(7 * d.z) + 300 * Math.sin(60 * d.y);
  return base + 25 * Math.min(level, 9) * Math.sin(800 * d.x + 600 * d.z + level);
}

function dirOf(t: TileKey, i: number, j: number, out = new Vec3d()): Vec3d {
  const n = S * 2 ** t.level;
  return cubeFaceUvToDirection(t.face, (t.x * S + i) / n, (t.y * S + j) / n, out);
}

/** Vertex (i, j) of a drawn leaf, in float64, by the morph rule of lodCut.ts. */
function position(leaf: CutLeaf, i: number, j: number): Vec3d {
  const t = leaf.tile;
  const d = dirOf(t, i, j);
  const own = d.clone().scale(R + height(d, t.level));
  const parentAt = ([a, b]: readonly [number, number]) => {
    const e = dirOf(t, a, b);
    return e.scale(R + height(e, Math.max(0, t.level - 1)));
  };
  const [sa, sb] = morphSources(t, i, j);
  const parent = t.level === 0 ? own.clone() : parentAt(sa).add(parentAt(sb)).scale(0.5);
  const mu = vertexMorph(leaf, i, j);
  return parent.add(own.sub(parent).scale(mu));
}

function viewAt(eye: Vec3d, forward: Vec3d): LodView {
  const up = eye.clone().normalize();
  return {
    eye,
    forward: forward.clone().normalize(),
    up,
    fovY: Math.PI / 3,
    aspect: 16 / 9,
    viewportHeight: 720,
    radius: R,
    exaggeration: 1,
    maxHeight: 1500,
  };
}

const keyOf = (d: Readonly<Vec3d>) =>
  `${Math.round(d.x * 2e8)},${Math.round(d.y * 2e8)},${Math.round(d.z * 2e8)}`;

const BOUNDARY: [number, number][] = [];
for (let k = 0; k <= S; k++) {
  BOUNDARY.push([k, 0], [k, S]);
  if (k > 0 && k < S) BOUNDARY.push([0, k], [S, k]);
}

/** The edge a boundary vertex lies on (a corner counts as on both; the first is returned). */
const edgeOf = (i: number, j: number) => (j === 0 ? 0 : j === S ? 1 : i === 0 ? 2 : 3);

/**
 * Checks a cut's leaves: the balance, each edge's flag against the leaves themselves, and every
 * point that two leaves both have as a vertex in the same place from both, with the boundary
 * vertices that face a coarser leaf on that leaf's vertices. Returns the number of points checked.
 */
function checkClosed(leaves: CutLeaf[]): number {
  const ids = new Set(leaves.map((l) => nodeId(l.tile)));
  const at = new Map<string, Vec3d>();
  let checked = 0;
  for (const leaf of leaves) {
    const t = leaf.tile;
    // The balance and the coarser flags, from the leaves alone.
    for (const [dx, dy] of [...EDGE_STEPS, ...CORNERS.map((c) => c.step)]) {
      // No leaf two or more levels coarser around it (the finer side of any imbalance sees it).
      const m = neighborTile(t, dx, dy);
      const p = parentTile(m);
      for (let a = p ? parentTile(p) : null; a; a = parentTile(a))
        expect(ids.has(nodeId(a)), `balance at ${t.face}/${t.level}/${t.x}/${t.y}`).toBe(false);
    }
    EDGE_STEPS.forEach(([dx, dy], e) => {
      const m = neighborTile(t, dx, dy);
      const p = parentTile(m);
      expect(leaf.coarser[e]).toBe(!ids.has(nodeId(m)) && p !== null && ids.has(nodeId(p)));
    });
    for (const [i, j] of BOUNDARY) {
      const pos = position(leaf, i, j);
      const odd = (i & 1) === 1 || (j & 1) === 1;
      const e = edgeOf(i, j);
      if (odd && leaf.coarser[e]) {
        // On the coarser leaf's vertex: its snap end's place.
        const [[si, sj]] = morphSources(t, i, j);
        expect(pos.distanceTo(position(leaf, si, sj))).toBeLessThan(1e-6);
        continue;
      }
      const key = keyOf(dirOf(t, i, j));
      const other = at.get(key);
      if (other) {
        checked++;
        expect(
          pos.distanceTo(other),
          `${t.face}/${t.level}/${t.x}/${t.y} (${i}, ${j})`,
        ).toBeLessThan(1e-6);
      } else at.set(key, pos);
    }
  }
  return checked;
}

const opts: LodOptions = { ...DEFAULT_LOD, maxLevel: 9 };

describe('the CDLOD cut', () => {
  it('stays closed, balanced and free of T-junctions over a flight across a face seam', () => {
    const cut = new LodCut();
    // Face 4's edge with face 0 at u = 1: fly across it at 600 m, looking ahead.
    const start = cubeFaceUvToDirection(4, 0.985, 0.5);
    const ahead = cubeFaceUvToDirection(0, 0.02, 0.5);
    let checked = 0;
    let levels = 0;
    for (let f = 0; f < 90; f++) {
      const t = f / 89;
      const d = start
        .clone()
        .scale(1 - t)
        .add(ahead.clone().scale(t))
        .normalize();
      const eye = d.clone().scale(R + height(d, 9) + 600);
      const forward = ahead.clone().sub(start).normalize();
      // Tilt the view down a little so the ground fills it.
      forward.addScaled(d, -0.3).normalize();
      const r = cut.update(viewAt(eye, forward), opts, () => true, f < 20 ? 0 : 1 / 30);
      expect(r.draw.length).toBeGreaterThan(0);
      if (f % 10 === 9) {
        checked += checkClosed(cut.leaves());
        checked += checkClosed(cut.leaves(true));
        expect(cutJunctionErrors(cut.leaves(), r.draw)).toBe(0);
        expect(cutJunctionErrors(cut.leaves(true), r.drawPrevious)).toBe(0);
      }
      levels = Math.max(levels, ...r.draw.map((l) => l.tile.level));
    }
    expect(levels).toBe(opts.maxLevel);
    // The check fails on a leaf whose edge disagrees with its neighbor.
    const broken = cut.leaves().map((l) => ({ ...l, edges: [...l.edges] as typeof l.edges }));
    broken[0]!.edges[0] = 0.123;
    expect(cutJunctionErrors(cut.leaves(), broken)).toBeGreaterThan(0);
    expect(checked).toBeGreaterThan(10_000);
  });

  it('names the leaves that wait, until the finest is there', () => {
    const cut = new LodCut();
    const d = cubeFaceUvToDirection(4, 0.41, 0.37);
    const v = viewAt(d.clone().scale(R + height(d, 9) + 2), new Vec3d(0, 1, 0));
    const under = (tiles: readonly TileKey[]) =>
      tiles.some((t) => nodeId(t) === nodeId(tileForDirection(d, t.level)));
    // Coarse tiles alone: the leaf under the eye says it waits for its children.
    const coarse = cut.update(v, opts, (t) => t.level <= 5, 0);
    expect(under(coarse.waiting)).toBe(true);
    const fine = cut.update(v, opts, () => true, 0);
    expect(fine.waiting).toEqual([]);
    expect(cut.node(tileForDirection(d, 9))).toMatchObject({ split: false });
  });

  it('never moves the surface by more than the morph rate allows', () => {
    const cut = new LodCut();
    const all: LodOptions = { ...opts, cull: false, maxLevel: 8 };
    const dt = 1 / 30;
    const centre = cubeFaceUvToDirection(2, 0.31, 0.62);
    const east = cubeFaceUvToDirection(2, 0.36, 0.62).sub(centre).normalize();
    // Rays in a patch around the path's start.
    const rays: Vec3d[] = [];
    for (let a = 0; a < 16; a++)
      for (let b = 0; b < 16; b++)
        rays.push(cubeFaceUvToDirection(2, 0.3 + a * 0.0015, 0.61 + b * 0.0015));
    let before: ReturnType<typeof hitRadius>[] | null = null;
    let splits = 0;
    let merges = 0;
    let compared = 0;
    for (let f = 0; f < 70; f++) {
      // Down from 8 km to 300 m and along, then up again: splits, then merges.
      const alt = f < 45 ? 8000 * Math.exp(-f / 12) + 300 : 300 + 400 * (f - 45);
      const d = centre
        .clone()
        .addScaled(east, f * 0.0004)
        .normalize();
      const eye = d.clone().scale(R + height(d, 9) + alt);
      const r = cut.update(viewAt(eye, east), all, () => true, f === 0 ? 0 : dt);
      splits += r.splits;
      merges += r.merges;
      const leaves = new Map(cut.leaves().map((l) => [nodeId(l.tile), l]));
      const hits = rays.map((ray) => hitRadius(leaves, ray));
      if (before) {
        rays.forEach((_, k) => {
          const a = before![k];
          const b = hits[k];
          if (!a || !b) return;
          compared++;
          expect(Math.abs(b.r - a.r), `ray ${k} frame ${f}`).toBeLessThan(
            (MORPH_RATE * dt * Math.max(a.span, b.span)) / Math.max(0.2, Math.min(a.cos, b.cos)) +
              1e-6,
          );
        });
      }
      before = hits;
    }
    expect(compared).toBeGreaterThan(5000);
    expect(splits).toBeGreaterThan(10);
    expect(merges).toBeGreaterThan(0);
  });

  it('splits next to leaves many levels coarser (WP-2.15a)', () => {
    // An eye 300 m over the corner of a coarse tile, looking away from it: the leaves behind stay
    // coarse out of view, and every one of them between has to split first.
    for (const [u, v] of [
      [10 / 16, 11 / 16],
      [9 / 16, 6 / 16],
      [12 / 16, 5 / 8],
    ] as const)
      for (const turn of [0, 1, 2, 3]) {
        const angle = (turn * Math.PI) / 2 + 0.4;
        const at = cubeFaceUvToDirection(1, u + 2e-5 * Math.cos(angle), v + 2e-5 * Math.sin(angle));
        const to = cubeFaceUvToDirection(1, u + 2e-3 * Math.cos(angle), v + 2e-3 * Math.sin(angle));
        const eye = at.clone().scale(R + 300);
        const forward = to.sub(at).normalize().addScaled(at, -0.6);
        const cut = new LodCut();
        const r = cut.update(
          viewAt(eye, forward),
          { ...DEFAULT_LOD },
          () => true,
          0,
          () => null,
          (t) => (t.level >= 9 ? 60 : null),
        );
        expect(r.settling, `${u},${v} turn ${turn}`).toBe(0);
        expect(Math.max(...r.draw.map((l) => l.tile.level))).toBeGreaterThanOrEqual(11);
      }
  });

  it('splits a leaf only once its morph and its neighbors are complete', () => {
    const cut = new LodCut();
    const d = cubeFaceUvToDirection(1, 0.4, 0.4);
    const eye = d.clone().scale(R + height(d, 9) + 20_000);
    const forward = cubeFaceUvToDirection(1, 0.45, 0.4).sub(d).normalize();
    // A still view settles; a moving clock keeps every split behind its morph.
    for (let f = 0; f < 40; f++) cut.update(viewAt(eye, forward), opts, () => true, 0);
    const settled = cut.leaves();
    expect(settled.every((l) => l.morph >= 0 && l.morph <= 1)).toBe(true);
    // Nothing is ready below: nothing splits, and the deepest level stays.
    const deepest = Math.max(...settled.map((l) => l.tile.level));
    const lower = d.clone().scale(R + height(d, 9) + 50);
    const r = cut.update(viewAt(lower, forward), opts, (t) => cut.node(t) !== null, 1 / 30);
    expect(r.splits).toBe(0);
    expect(r.wanted.length).toBeGreaterThan(0);
    expect(Math.max(...cut.leaves().map((l) => l.tile.level))).toBe(deepest);
    // With the children ready, the cut goes on down, a level per completed morph.
    let first = -1;
    for (let f = 0; f < 60; f++) {
      const s = cut.update(viewAt(lower, forward), opts, () => true, 1 / 30);
      if (s.splits > 0 && first < 0) first = f;
    }
    expect(first).toBeGreaterThanOrEqual(0);
    checkClosed(cut.leaves());
    // The cut went deeper than it could before.
    expect(Math.max(...cut.leaves().map((l) => l.tile.level))).toBeGreaterThan(deepest);
  });
});

/** The surface along a ray from the planet's center: its radius, the hit triangle's facing. */
function hitRadius(
  leaves: Map<number, CutLeaf>,
  ray: Vec3d,
): { r: number; cos: number; span: number } | null {
  let leaf: CutLeaf | undefined;
  for (let level = 9; level >= 0 && !leaf; level--)
    leaf = leaves.get(nodeId(tileForDirection(ray, level)));
  if (!leaf) return null;
  const t = leaf.tile;
  // The ray's grid coordinates, then the triangles of the quads around it.
  const n = S * 2 ** t.level;
  let best: { r: number; cos: number; span: number } | null = null;
  const fi = projectGrid(t, ray, n);
  for (let qj = Math.floor(fi[1]) - 1; qj <= Math.floor(fi[1]) + 1; qj++) {
    for (let qi = Math.floor(fi[0]) - 1; qi <= Math.floor(fi[0]) + 1; qi++) {
      if (qi < 0 || qj < 0 || qi >= S || qj >= S) continue;
      const p00 = position(leaf, qi, qj);
      const p10 = position(leaf, qi + 1, qj);
      const p11 = position(leaf, qi + 1, qj + 1);
      const p01 = position(leaf, qi, qj + 1);
      for (const tri of [
        [p00, p10, p11],
        [p00, p11, p01],
      ]) {
        const h = intersect(ray, tri[0]!, tri[1]!, tri[2]!);
        if (h && (!best || h.r < best.r)) {
          let span = 0;
          for (const [vi, vj] of [
            [qi, qj],
            [qi + 1, qj],
            [qi + 1, qj + 1],
            [qi, qj + 1],
          ] as const) {
            const own = {
              ...leaf,
              morph: 1,
              edges: [1, 1, 1, 1],
              corners: [1, 1, 1, 1],
            } as CutLeaf;
            const flat = {
              ...leaf,
              morph: 0,
              edges: [0, 0, 0, 0],
              corners: [0, 0, 0, 0],
            } as CutLeaf;
            span = Math.max(span, position(own, vi, vj).distanceTo(position(flat, vi, vj)));
          }
          best = { r: h.r, cos: h.cos, span };
        }
      }
    }
  }
  return best;
}

/** A direction's fractional grid coordinates in tile t (n vertices per face edge). */
function projectGrid(t: TileKey, ray: Vec3d, n: number): [number, number] {
  // Invert the equi-angular warp on t's face.
  const c = cubeFaceUvToDirection(t.face, 0.5, 0.5);
  const u1 = cubeFaceUvToDirection(t.face, 1, 0.5);
  const v1 = cubeFaceUvToDirection(t.face, 0.5, 1);
  const uAxis = u1
    .clone()
    .sub(c.clone().scale(u1.dot(c)))
    .normalize();
  const vAxis = v1
    .clone()
    .sub(c.clone().scale(v1.dot(c)))
    .normalize();
  const dn = ray.dot(c);
  const su = ray.dot(uAxis) / dn;
  const sv = ray.dot(vAxis) / dn;
  const u = (Math.atan(su) / (Math.PI / 4) + 1) / 2;
  const v = (Math.atan(sv) / (Math.PI / 4) + 1) / 2;
  return [u * n - t.x * S, v * n - t.y * S];
}

/** Ray from the origin along unit `d` against triangle (a, b, c): the hit's distance and facing. */
function intersect(d: Vec3d, a: Vec3d, b: Vec3d, c: Vec3d): { r: number; cos: number } | null {
  const e1 = b.clone().sub(a);
  const e2 = c.clone().sub(a);
  const p = d.clone().cross(e2);
  const det = e1.dot(p);
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  const s = a.clone().scale(-1);
  const u = s.dot(p) * inv;
  if (u < -1e-9 || u > 1 + 1e-9) return null;
  const q = s.clone().cross(e1);
  const v = d.dot(q) * inv;
  if (v < -1e-9 || u + v > 1 + 1e-9) return null;
  const r = e2.dot(q) * inv;
  if (r <= 0) return null;
  const normal = e1.clone().cross(e2).normalize();
  return { r, cos: Math.abs(normal.dot(d)) };
}
