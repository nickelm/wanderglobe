/**
 * The fields' boundaries as instances, a chunk at a time (WP-2.64c): the world's boundary lines and
 * marks (world/farmland/boundaries.ts) of the field cells whose sites lie in a level-11 tile (about
 * 380 m), set on the drawn ground and cut into instances of the wall kit's models.
 *
 * - **Near** (within the layer's near range): one instance per 3 m stretch of a line, the kit's
 *   intact, worn or tumbled wall (`wearAt`; a gap is none) or a hedge on its bank, its ends on the
 *   drawn ground at the line's points, sheared between them so it follows the slope, its foot sunk
 *   by the deepest the ground falls under its middle plus `SINK.near`, so it neither floats nor
 *   hangs over a hollow.
 * - **Far** (to 1.5 km): one plain block per four stretches (12 m), its foot sunk by
 *   the deepest fall under it plus `SINK.far`, deep enough to stay under the coarser meshes drawn
 *   out there (the overlap that hides the join, as the bridges' footings do, D-639).
 * - **Marks**: a gate or stile (a stone one in a wall, a timber one in a hedge) across the path's
 *   gap, a cairn in a corner, level on the ground at their middle and sunk to the lowest ground
 *   under their ends.
 *
 * Each instance: its two ends (planet-centered m, from the chunk's origin), the up at its middle,
 * and its height scale, thickness scale, sink (m) and tint. Pure: no three.js.
 */
import { tileForDirection, tileKeyString } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { cubeFaceUvToDirection } from '../../../core/coords';
import { Vec3d } from '../../../core/vec3d';
import { cellHash, FIELD_CELL, hashBits, SEED_FIELD, voronoi } from '../../../world/canopy';
import {
  BoundaryMarkKind,
  BoundaryStyle,
  cellBoundaries,
  cellKey,
  fieldSite,
  Wear,
  wearAt,
} from '../../../world/farmland';
import type { BoundaryContext, BoundedCell } from '../../../world/farmland';

/** The kit's models, one instanced mesh each (≤ 12 draws with the terraces' faces). */
export const BOUNDARY_MODELS = [
  'field-wall',
  'field-wall-worn',
  'field-wall-tumbled',
  'field-wall-far',
  'field-hedge',
  'field-hedge-far',
  'field-gate',
  'field-stile',
  'field-stile-timber',
  'field-cairn',
] as const;
export type BoundaryModel = (typeof BOUNDARY_MODELS)[number];
const M = Object.fromEntries(BOUNDARY_MODELS.map((m, i) => [m, i])) as Record<
  BoundaryModel,
  number
>;
/** The far strip's models. */
export const FAR_MODELS: ReadonlySet<number> = new Set([M['field-wall-far'], M['field-hedge-far']]);

/** The level of the chunks' tiles. */
export const CHUNK_LEVEL = 11;
/** The kit's stretch along x (m): every model is drawn 3 m long. */
export const KIT_LENGTH = 3;
/** Floats per instance: A xyz, B xyz, up xyz, height scale, thickness scale, sink, tint. */
export const BOUNDARY_FLOATS = 13;

/** The kit's sizes as drawn (m) and the lines' ranges. */
const KIT = {
  wall: { height: 1.22, thickness: 0.75, heights: [1.0, 1.5], thicknesses: [0.6, 0.9] },
  hedge: { height: 2.3, heights: [1.9, 2.7], widths: [0.85, 1.1] },
} as const;
/** How deep feet sink under the lowest ground (m): near stretches, far blocks, marks. */
export const SINK = { near: 0.18, far: 0.9, mark: 0.12 };
/** Steeper than this (rise over run), a stretch is left out: a crag, not a field's edge. */
const STEEPEST = 1.1;

/** The drawn ground at a direction (m), null on water, undefined until its data is resident. */
export type BoundaryGround = (d: Readonly<Vec3d>) => number | null | undefined;

/** A chunk's instances by model, about its origin. */
export interface BoundaryChunk {
  tile: TileKey;
  origin: Vec3d;
  /** Per model, BOUNDARY_FLOATS per instance. */
  data: Float32Array[];
  /** Instances per model. */
  counts: number[];
  /** Boundary lengths (m) and marks, for the stats. */
  meters: number;
  marks: number;
}

/** The field cells whose sites lie in tile `t` (sampled every 48 m over it and 160 m round it). */
export function chunkCells(
  t: TileKey,
  fieldSeed: number,
  radius: number,
): [number, number, number][] {
  const size = 1 << t.level;
  const side = ((Math.PI / 2) * radius) / size;
  const margin = 160 / side;
  const steps = Math.ceil((side + 320) / 48);
  const seen = new Map<string, [number, number, number]>();
  const key = tileKeyString(t);
  const d = new Vec3d();
  for (let j = 0; j <= steps; j++)
    for (let i = 0; i <= steps; i++) {
      const u = (t.x - margin + ((1 + 2 * margin) * i) / steps) / size;
      const v = (t.y - margin + ((1 + 2 * margin) * j) / steps) / size;
      if (u < 0 || v < 0 || u > 1 || v > 1) continue;
      cubeFaceUvToDirection(t.face, u, v, d);
      const c = voronoi(
        d.x * radius,
        d.y * radius,
        d.z * radius,
        FIELD_CELL,
        fieldSeed ^ SEED_FIELD,
      );
      const k = cellKey(c.cell);
      if (seen.has(k)) continue;
      const site = fieldSite(c.cell, fieldSeed).normalize();
      if (tileKeyString(tileForDirection(site, t.level)) !== key) {
        seen.set(k, null as unknown as [number, number, number]);
        continue;
      }
      seen.set(k, c.cell);
    }
  return [...seen.values()].filter((c) => c !== null);
}

/**
 * A chunk's instances, or null while the ground under a line is not resident (the ground function
 * asks for it). `cache` keeps the cells' decisions across chunks.
 */
export function boundaryChunk(
  t: TileKey,
  ctx: BoundaryContext,
  ground: BoundaryGround,
  cache: Map<string, BoundedCell | null>,
): BoundaryChunk | null {
  const R = ctx.radius;
  const size = 1 << t.level;
  const origin = cubeFaceUvToDirection(t.face, (t.x + 0.5) / size, (t.y + 0.5) / size).scale(R);
  const lists: number[][] = BOUNDARY_MODELS.map(() => []);
  let meters = 0;
  let marks = 0;
  const up = new Vec3d();
  const push = (
    model: number,
    a: Readonly<Vec3d>,
    ga: number,
    b: Readonly<Vec3d>,
    gb: number,
    hs: number,
    ts: number,
    sink: number,
    tint: number,
  ) => {
    up.copy(a).add(b).normalize();
    lists[model]!.push(
      a.x * (R + ga) - origin.x,
      a.y * (R + ga) - origin.y,
      a.z * (R + ga) - origin.z,
      b.x * (R + gb) - origin.x,
      b.y * (R + gb) - origin.y,
      b.z * (R + gb) - origin.z,
      up.x,
      up.y,
      up.z,
      hs,
      ts,
      sink,
      tint,
    );
  };
  const mid = new Vec3d();
  const pa = new Vec3d();
  const pb = new Vec3d();
  for (const cell of chunkCells(t, ctx.fieldSeed, R)) {
    const b = cellBoundaries(cell, ctx, cache);
    for (const line of b.lines) {
      const n = line.points.length / 3;
      if (n < 2) continue;
      const pts: Vec3d[] = [];
      const gs: (number | null)[] = [];
      for (let k = 0; k < n; k++) {
        const p = new Vec3d(line.points[k * 3]!, line.points[k * 3 + 1]!, line.points[k * 3 + 2]!);
        const g = ground(p);
        if (g === undefined) return null;
        pts.push(p);
        gs.push(g);
      }
      const wall = line.style === BoundaryStyle.Wall;
      const h0 = hashBits(line.seed >>> 0, 4);
      const h1 = hashBits(line.seed >>> 0, 14);
      const hs = wall
        ? (KIT.wall.heights[0] + (KIT.wall.heights[1] - KIT.wall.heights[0]) * h0) / KIT.wall.height
        : (KIT.hedge.heights[0] + (KIT.hedge.heights[1] - KIT.hedge.heights[0]) * h0) /
          KIT.hedge.height;
      const ts = wall
        ? (KIT.wall.thicknesses[0] + (KIT.wall.thicknesses[1] - KIT.wall.thicknesses[0]) * h1) /
          KIT.wall.thickness
        : KIT.hedge.widths[0] + (KIT.hedge.widths[1] - KIT.hedge.widths[0]) * h1;
      // Near: a stretch per pair of points.
      let s = 0;
      const shown: boolean[] = [];
      const dips: number[] = [];
      for (let k = 0; k + 1 < n; k++) {
        const ga = gs[k];
        const gb = gs[k + 1];
        const len = pts[k]!.distanceTo(pts[k + 1]!) * R;
        const at = s + len / 2;
        s += len;
        shown.push(false);
        dips.push(0);
        if (ga === null || gb === null || ga === undefined || gb === undefined) continue;
        if (Math.abs(gb - ga) > STEEPEST * Math.max(len, 0.1)) continue;
        mid
          .copy(pts[k]!)
          .add(pts[k + 1]!)
          .normalize();
        const gm = ground(mid);
        if (gm === undefined) return null;
        if (gm === null) continue;
        const dip = Math.max(0, (ga + gb) / 2 - gm);
        dips[k] = dip;
        const w = wearAt(line.seed, at, line.style);
        if (w === Wear.Gap) continue;
        shown[k] = true;
        meters += len;
        const tint = 0.92 + 0.16 * hashBits(cellHash(line.seed, k, 1, 0x7a11), 2);
        const model = wall
          ? w === Wear.Intact
            ? M['field-wall']
            : w === Wear.Worn
              ? M['field-wall-worn']
              : M['field-wall-tumbled']
          : M['field-hedge'];
        push(model, pts[k]!, ga, pts[k + 1]!, gb, hs, ts, dip + SINK.near, tint);
      }
      // Far: a block per four stretches where any of them shows.
      for (let k = 0; k + 1 < n; k += 4) {
        const e = Math.min(n - 1, k + 4);
        let any = false;
        for (let q = k; q < e; q++) any ||= shown[q]!;
        const ga = gs[k];
        const gb = gs[e];
        if (!any || ga === null || gb === null || ga === undefined || gb === undefined) continue;
        let dip = 0;
        for (let q = k; q <= e; q++) {
          const g = gs[q];
          if (g === null || g === undefined) continue;
          const line0 = ga + ((gb - ga) * (q - k)) / Math.max(1, e - k);
          dip = Math.max(dip, line0 - g);
        }
        for (let q = k; q < e; q++) dip = Math.max(dip, dips[q]!);
        push(
          wall ? M['field-wall-far'] : M['field-hedge-far'],
          pts[k]!,
          ga,
          pts[e]!,
          gb,
          hs,
          ts,
          dip + SINK.far,
          1,
        );
      }
    }
    for (const m of b.marks) {
      const g0 = ground(m.dir);
      if (g0 === undefined) return null;
      if (g0 === null) continue;
      const scale = m.kind === BoundaryMarkKind.Cairn ? 0.8 + 0.4 * hashBits(m.seed >>> 0, 19) : 1;
      const half = (KIT_LENGTH / 2) * scale;
      pa.copy(m.dir)
        .addScaled(m.along, -half / R)
        .normalize();
      pb.copy(m.dir)
        .addScaled(m.along, half / R)
        .normalize();
      const ga = ground(pa);
      const gb = ground(pb);
      if (ga === undefined || gb === undefined) return null;
      const low = Math.min(g0, ga ?? g0, gb ?? g0);
      const model =
        m.kind === BoundaryMarkKind.Gate
          ? M['field-gate']
          : m.kind === BoundaryMarkKind.Stile
            ? m.style === BoundaryStyle.Wall
              ? M['field-stile']
              : M['field-stile-timber']
            : M['field-cairn'];
      const tint = 0.92 + 0.16 * hashBits(m.seed >>> 0, 9);
      push(model, pa, g0, pb, g0, scale, scale, g0 - low + SINK.mark, tint);
      marks++;
    }
  }
  return {
    tile: t,
    origin,
    data: lists.map((l) => Float32Array.from(l)),
    counts: lists.map((l) => l.length / BOUNDARY_FLOATS),
    meters,
    marks,
  };
}
