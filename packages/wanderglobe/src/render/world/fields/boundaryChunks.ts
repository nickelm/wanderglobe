/**
 * The fields' boundaries as instances, a chunk at a time (WP-2.64c): the world's boundary lines and
 * marks (world/farmland/boundaries.ts) of the field cells whose sites lie in a level-11 tile (about
 * 380 m), set on the drawn ground and cut into instances of the wall kit's models.
 *
 * - **Near** (within the layer's near range): one instance per 3 m stretch of a line, the kit's
 *   intact, worn or tumbled wall (`wearAt`; a gap is none) or a hedge on its bank, its ends on the
 *   drawn ground at the line's points, sheared between them so it follows the slope, its foot sunk
 *   by the deepest the ground falls under its middle plus `SINK.near`, so it neither floats nor
 *   hangs over a hollow. A wall's crest height (`CREST`, by its wear) is given at both ends of each
 *   stretch, the mean of the two stretches that meet there, so neighbors join without a step; the
 *   line's length at both ends (`s0`, `s1`, from an offset of its own) lets the shader lay its
 *   stones and swell its crest continuously along the whole line.
 * - **Far** (to 1.5 km): one plain block per four stretches (12 m), or as many as stand up to the
 *   next gap, its foot sunk by the deepest fall under it plus `SINK.far`, deep enough to stay under
 *   the coarser meshes drawn out there (the overlap that hides the join, as the bridges' footings
 *   do, D-639).
 * - **Marks**: a gate or stile (a stone one in a wall, a timber one in a hedge) across the path's
 *   gap, a cairn in a corner, level on the ground at their middle and sunk to the lowest ground
 *   under their ends.
 * - **Blocks**: the near models' instances sorted into squares, a `BLOCKS`th of the tile wide, which
 *   the layer uploads and drops one at a time. A field is some 250 m across and its site alone lies
 *   in the tile, so its lines run up to 250 m beyond it: the squares go on over them, and each
 *   knows the middle of what it holds, at the height it stands on, and how far that reaches.
 *
 * Built a field cell at a time (`boundaryChunkSteps`, a generator the layer steps on the build
 * budget). Each instance: `BOUNDARY_FLOATS` numbers (see there). Pure: no three.js.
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
/**
 * Floats per instance: A xyz, B xyz (from the chunk's origin), the up xyz, height scale,
 * thickness scale, sink, tint, the line's length at A and at B (m, `s0`, `s1`), the crest's
 * height share at A and at B, and the chunk's slot (the layer writes it).
 */
export const BOUNDARY_FLOATS = 18;
/** Where the slot sits in an instance. */
export const SLOT_FLOAT = 17;
/**
 * The near kit's blocks: each chunk's near instances are sorted into squares, `BLOCKS` to the side
 * of its tile, so the layer uploads and drops them a square at a time as the eye moves.
 */
export const BLOCKS = 4;

/** The kit's sizes as drawn (m) and the lines' ranges. */
export const KIT = {
  wall: { height: 1.16, thickness: 0.75, heights: [1.0, 1.3], thicknesses: [0.6, 0.85] },
  hedge: { height: 2.3, heights: [1.9, 2.7], widths: [0.85, 1.1] },
} as const;
/**
 * A wall's crest height by its wear, as a share of the line's height: the crest runs smoothly
 * from one state to the next across the joints, so neighboring pieces never step; at a gap or
 * the end of a line it falls to `end` of the piece's own.
 */
export const CREST = { intact: 1, worn: 0.86, tumbled: 0.56, end: 0.88 } as const;
/** How deep feet sink under the lowest ground (m): near stretches, far blocks, marks. */
export const SINK = { near: 0.18, far: 0.9, mark: 0.12 };
/** Steeper than this (rise over run), a stretch is left out: a crag, not a field's edge. */
const STEEPEST = 1.1;

/** The drawn ground at a direction (m), null on water, undefined until its data is resident. */
export type BoundaryGround = (d: Readonly<Vec3d>) => number | null | undefined;

/** A square of a chunk's near instances: per model, its range in the chunk's data. */
export interface BoundaryBlock {
  /** The middle of its instances' middles, from the chunk's origin (m). */
  center: Vec3d;
  /** How far from there the farthest instance's middle lies (m). */
  reach: number;
  /** Per model: the first instance and the count. */
  start: number[];
  count: number[];
}

/** A chunk's instances by model, about its origin. */
export interface BoundaryChunk {
  tile: TileKey;
  origin: Vec3d;
  /** Per model, BOUNDARY_FLOATS per instance; the near models' sorted by block. */
  data: Float32Array[];
  /** Instances per model. */
  counts: number[];
  /** The near models' instances in squares. */
  blocks: BoundaryBlock[];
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
 * A chunk's instances, built a cell at a time: the generator yields after each field cell and
 * returns the chunk, or null while the ground under a line is not resident (the ground function
 * asks for it). `cache` keeps the cells' decisions across chunks.
 */
export function* boundaryChunkSteps(
  t: TileKey,
  ctx: BoundaryContext,
  ground: BoundaryGround,
  cache: Map<string, BoundedCell | null>,
): Generator<void, BoundaryChunk | null> {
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
    s0: number,
    s1: number,
    ca: number,
    cb: number,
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
      s0,
      s1,
      ca,
      cb,
      0,
    );
  };
  const mid = new Vec3d();
  const pa = new Vec3d();
  const pb = new Vec3d();
  for (const cell of chunkCells(t, ctx.fieldSeed, R)) {
    yield;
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
      // The line's own offset along its length, so its stones and its crest's swell are its own.
      const lineOff = 8 * Math.floor(hashBits(line.seed >>> 0, 20) * 512);
      // Near: a stretch per pair of points, decided first, then drawn with the crest running
      // smoothly across the joints.
      let s = 0;
      const at: number[] = [0];
      const shown: boolean[] = [];
      const dips: number[] = [];
      const models: number[] = [];
      const crest: number[] = [];
      for (let k = 0; k + 1 < n; k++) {
        const ga = gs[k];
        const gb = gs[k + 1];
        const len = pts[k]!.distanceTo(pts[k + 1]!) * R;
        const middle = s + len / 2;
        s += len;
        at.push(s);
        shown.push(false);
        dips.push(0);
        models.push(-1);
        crest.push(0);
        if (ga === null || gb === null || ga === undefined || gb === undefined) continue;
        if (Math.abs(gb - ga) > STEEPEST * Math.max(len, 0.1)) continue;
        mid
          .copy(pts[k]!)
          .add(pts[k + 1]!)
          .normalize();
        const gm = ground(mid);
        if (gm === undefined) return null;
        if (gm === null) continue;
        dips[k] = Math.max(0, (ga + gb) / 2 - gm);
        const w = wearAt(line.seed, middle, line.style);
        if (w === Wear.Gap) continue;
        shown[k] = true;
        meters += len;
        models[k] = wall
          ? w === Wear.Intact
            ? M['field-wall']
            : w === Wear.Worn
              ? M['field-wall-worn']
              : M['field-wall-tumbled']
          : M['field-hedge'];
        crest[k] = !wall
          ? 1
          : w === Wear.Intact
            ? CREST.intact
            : w === Wear.Worn
              ? CREST.worn
              : CREST.tumbled;
      }
      // The crest at each joint: the mean of the two pieces it joins, or a piece's own fallen a
      // little where the wall ends.
      const joint = (k: number): number => {
        const l = k > 0 && shown[k - 1] ? crest[k - 1]! : null;
        const r = k < shown.length && shown[k] ? crest[k]! : null;
        if (l !== null && r !== null) return (l + r) / 2;
        return (l ?? r ?? 1) * (wall ? CREST.end : 1);
      };
      for (let k = 0; k + 1 < n; k++) {
        if (!shown[k]) continue;
        const tint = 0.92 + 0.16 * hashBits(cellHash(line.seed, k, 1, 0x7a11), 2);
        push(
          models[k]!,
          pts[k]!,
          gs[k]!,
          pts[k + 1]!,
          gs[k + 1]!,
          hs,
          ts,
          dips[k]! + SINK.near,
          tint,
          lineOff + at[k]!,
          lineOff + at[k + 1]!,
          joint(k),
          joint(k + 1),
        );
      }
      // Far: a block per four stretches, begun anew after each gap, so that the line has the same
      // gaps in both forms and none opens where the near kit takes over.
      for (let k = 0, e: number; k + 1 < n; k = e) {
        e = k + 1;
        if (!shown[k]) continue;
        let sum = crest[k]!;
        while (e < k + 4 && e + 1 < n && shown[e]) sum += crest[e++]!;
        const ga = gs[k];
        const gb = gs[e];
        if (ga === null || gb === null || ga === undefined || gb === undefined) continue;
        let dip = 0;
        for (let q = k; q <= e; q++) {
          const g = gs[q];
          if (g === null || g === undefined) continue;
          const line0 = ga + ((gb - ga) * (q - k)) / Math.max(1, e - k);
          dip = Math.max(dip, line0 - g);
        }
        for (let q = k; q < e; q++) dip = Math.max(dip, dips[q]!);
        const c = sum / (e - k);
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
          lineOff + at[k]!,
          lineOff + at[e]!,
          c,
          c,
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
      const s0 = 8 * Math.floor(hashBits(m.seed >>> 0, 21) * 512);
      push(
        model,
        pa,
        g0,
        pb,
        g0,
        scale,
        scale,
        g0 - low + SINK.mark,
        tint,
        s0,
        s0 + 2 * half,
        1,
        1,
      );
      marks++;
    }
  }
  return sortIntoBlocks(t, origin, lists, meters, marks);
}

/** A chunk's instances all at once (tests, tools): `boundaryChunkSteps` run to its end. */
export function boundaryChunk(
  t: TileKey,
  ctx: BoundaryContext,
  ground: BoundaryGround,
  cache: Map<string, BoundedCell | null>,
): BoundaryChunk | null {
  const run = boundaryChunkSteps(t, ctx, ground, cache);
  for (;;) {
    const r = run.next();
    if (r.done) return r.value;
  }
}

/** The near models' instances sorted into the chunk's squares. */
function sortIntoBlocks(
  t: TileKey,
  origin: Vec3d,
  lists: number[][],
  meters: number,
  marks: number,
): BoundaryChunk {
  const F = BOUNDARY_FLOATS;
  const size = 1 << t.level;
  // The tile's corners from its origin: the squares are cut along its own u and v.
  const c00 = cubeFaceUvToDirection(t.face, t.x / size, t.y / size).scale(origin.length());
  const c10 = cubeFaceUvToDirection(t.face, (t.x + 1) / size, t.y / size).scale(origin.length());
  const c01 = cubeFaceUvToDirection(t.face, t.x / size, (t.y + 1) / size).scale(origin.length());
  const eu = c10.clone().sub(c00);
  const ev = c01.clone().sub(c00);
  const lu = eu.length();
  const lv = ev.length();
  eu.scale(1 / lu);
  ev.scale(1 / lv);
  const base = c00.sub(origin);
  /** The instance's middle, and the square it lies in, counted from the tile's corner. */
  const mid = new Vec3d();
  const squareOf = (d: number[], o: number): string => {
    mid.set((d[o]! + d[o + 3]!) / 2, (d[o + 1]! + d[o + 4]!) / 2, (d[o + 2]! + d[o + 5]!) / 2);
    const u = (mid.x - base.x) * eu.x + (mid.y - base.y) * eu.y + (mid.z - base.z) * eu.z;
    const v = (mid.x - base.x) * ev.x + (mid.y - base.y) * ev.y + (mid.z - base.z) * ev.z;
    return `${Math.floor((u / lu) * BLOCKS)},${Math.floor((v / lv) * BLOCKS)}`;
  };
  // The squares that hold something, and the box round what each holds.
  const index = new Map<string, number>();
  const boxes: { lo: Vec3d; hi: Vec3d }[] = [];
  const keys = lists.map((l, model) => {
    const key: number[] = [];
    if (FAR_MODELS.has(model)) return key;
    for (let o = 0; o < l.length; o += F) {
      const k = squareOf(l, o);
      let at = index.get(k);
      if (at === undefined) {
        index.set(k, (at = boxes.length));
        boxes.push({ lo: mid.clone(), hi: mid.clone() });
      }
      const { lo, hi } = boxes[at]!;
      lo.set(Math.min(lo.x, mid.x), Math.min(lo.y, mid.y), Math.min(lo.z, mid.z));
      hi.set(Math.max(hi.x, mid.x), Math.max(hi.y, mid.y), Math.max(hi.z, mid.z));
      key.push(at);
    }
    return key;
  });
  const blocks: BoundaryBlock[] = boxes.map(({ lo, hi }) => ({
    center: lo.clone().add(hi).scale(0.5),
    reach: hi.distanceTo(lo) / 2,
    start: BOUNDARY_MODELS.map(() => 0),
    count: BOUNDARY_MODELS.map(() => 0),
  }));
  const data = lists.map((l, model) => {
    const n = l.length / F;
    if (FAR_MODELS.has(model)) return Float32Array.from(l);
    const order = Array.from({ length: n }, (_, i) => i);
    const key = keys[model]!;
    order.sort((a, b) => key[a]! - key[b]! || a - b);
    const out = new Float32Array(n * F);
    order.forEach((i, j) => {
      for (let q = 0; q < F; q++) out[j * F + q] = l[i * F + q]!;
      const bk = blocks[key[i]!]!;
      if (bk.count[model] === 0) bk.start[model] = j;
      bk.count[model]!++;
    });
    return out;
  });
  return {
    tile: t,
    origin,
    data,
    counts: lists.map((l) => l.length / F),
    blocks,
    meters,
    marks,
  };
}
