/**
 * The fields' boundaries (P-039 section 5, D-313 (a), D-761 (b), WP-2.64c, D-769 to D-772): where
 * the walls, hedges, gates, stiles and clearance cairns of a settlement's fields stand, as a pure
 * function of a field cell (canopy.ts's 256 m Voronoi diagram of the crop colors, the furlongs'
 * and the terraces' lattice) over the world's farmland (`BoundaryContext`).
 *
 * - **Which fields.** A cell is a bounded field where the settlement nearest its site, within
 *   `FIELD_BOUNDARY.reach` (less round a hamlet), works enclosed or small walled fields (systems.ts)
 *   behind walls or hedges, the cell's site and the points 90 m round it are farmland (the
 *   furlongs' test: habitability and a farmable biome), and its site lies off every settlement's
 *   built-up ground and outline. Open fields keep their headlands, terraces their risers (WP-2.64b; the stone
 *   faces are the renderer's), basins and fences are not built (D-770).
 * - **The edges.** Each edge of a bounded cell's polygon is a wall or a hedge, the cell's style,
 *   drawn once: by the cell whose key sorts first where both sides are bounded, by the bounded one
 *   otherwise. An edge stops short of the roads, the rivers, the paths and the built-up ground
 *   (`clear`, beyond each line's half width); where a footpath crosses it, a gate or a stile stands
 *   in the gap (D-761 (b): a path meets every boundary at one).
 * - **Beside the paths** (D-761 (b)). A footpath through a bounded cell splits it in two
 *   (furlongs.ts's lines); a wall or hedge runs beside it on one side, `pathSide` m beyond its half
 *   width, so the path runs between the fields as a lane.
 * - **Cairns.** In small walled fields (stony ground) a clearance cairn stands in some corners,
 *   `cairnInset` m in from the corner.
 * - **Wear.** A wall's state along its length (`wearAt`): intact, worn, tumbled or a gap, in blocks
 *   of `wear.block` m, from the line's own hash.
 *
 * Deterministic, no stream: the cells' integer hashes (canopy.ts's `cellHash`) decide every choice,
 * so a boundary is the same seen from either field and from any chunk the renderer builds.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { cellHash, FIELD_CELL, hashBits, SEED_FIELD, voronoi } from '../canopy';
import { URBAN_VERTICES, VILLAGE_MIN_POPULATION } from '../graph/graph';
import { builtUpRadius } from '../graph/urban';
import { CHANNEL_PROTECTION } from '../edits/channels';
import type { FarmlandContext, LineSource } from './furlongs';
import { cellKey, FIELD_BIOMES, fieldSite, lineDistance } from './furlongs';
import { BoundaryStyle, FieldSystem } from './systems';
import { cellPolygon, frameAt, polySd, toDir, toLocal } from './terraces';
import type { Frame } from './terraces';

/** The boundaries' tuning values (m unless noted; D-769, D-771). */
export const FIELD_BOUNDARY = {
  /** Whether the renderer builds them (`?boundaries=0`, `OFF=boundaries`). */
  enabled: true,
  /** How far a village's (town's, city's) bounded fields reach from its center, and a hamlet's. */
  reach: 1500,
  hamletReach: 700,
  /** Kept clear round every settlement's built-up radius and its outline (D-1409). */
  townClear: 25,
  /** Clearance beyond a line's half width: path, road, river (beyond its protected bank). */
  clear: { path: 0.9, road: 2.5, river: 4 } as Record<LineSource['kind'], number>,
  /** A wall beside a path stands this far beyond its half width. */
  pathSide: 1.4,
  /** The step (m) an edge is tested at, and the spacing (m) its points are handed out at. */
  test: 1,
  segment: 3,
  /** Runs shorter than this are dropped (m). */
  minRun: 2.5,
  /** A run that ends at a corner of the cell runs on by this much, closing the joint (m). */
  corner: 0.35,
  /** The share of corners of a small walled field with a cairn, and how far in it stands. */
  cairns: 0.15,
  cairnInset: 6,
  /** A cairn stands at least this far beyond a line's clearance. */
  cairnLane: 10,
  /** Wear: block length (m) and the shares of intact, worn and tumbled (the rest a gap). */
  wear: { block: 12, intact: 0.5, worn: 0.32, tumbled: 0.13 },
  /** A hedge's gaps (a share of its blocks). */
  hedgeGaps: 0.04,
  /** The share of a wall's crossings with a stile (the rest gates), and of a hedge's. */
  stileShare: { wall: 0.6, hedge: 0.3 },
  /** From this half width on (m) a path is a cart's, which takes no stile (WP-2.191a). */
  cart: 1,
} as const;

/** The most of its built-up radius a settlement's outline reaches (`settlementInput`). */
const OUTLINE_MOST = 1.5;

const SEED_BOUND = 0x51c3e7;
const SEED_WEAR = 0x2b9d41;

/** A wall's state along its length. */
export const Wear = { Intact: 0, Worn: 1, Tumbled: 2, Gap: 3 } as const;
export type Wear = (typeof Wear)[keyof typeof Wear];

/** The kinds of mark: a gate or a stile where a path crosses a boundary, a cairn in a corner. */
export const BoundaryMarkKind = { Gate: 0, Stile: 1, Cairn: 2 } as const;
export type BoundaryMarkKind = (typeof BoundaryMarkKind)[keyof typeof BoundaryMarkKind];

/** One run of a boundary. */
export interface BoundaryLine {
  /** Unit directions xyz, at most `FIELD_BOUNDARY.segment` m apart. */
  points: Float64Array;
  /** `BoundaryStyle.Wall` or `BoundaryStyle.Hedge`. */
  style: BoundaryStyle;
  /** The line's hash: its wear and its sizes. */
  seed: number;
  /** Beside a path (D-761 (b)) rather than on the cell's edge. */
  beside: boolean;
}

/** A gate, a stile or a cairn. */
export interface BoundaryMark {
  /** Unit direction. */
  dir: Vec3d;
  /** A unit tangent along the boundary (a gate's or stile's span; a cairn's turn). */
  along: Vec3d;
  kind: BoundaryMarkKind;
  style: BoundaryStyle;
  seed: number;
}

/** A cell's boundaries: the edges it draws, the walls beside its paths, its marks. */
export interface CellBoundaries {
  lines: BoundaryLine[];
  marks: BoundaryMark[];
}

/** What a cell's boundaries are decided from: the furlongs' context and the boundary styles. */
export interface BoundaryContext extends FarmlandContext {
  /** Each settlement's boundary style (systems.ts's `BoundaryStyle`). */
  boundary: Uint8Array;
  /** Each settlement's outline (`graph.urban`), `URBAN_VERTICES` unit directions each; none: its built-up circle. */
  outlines?: Float64Array;
}

/** A settlement's ground in a local frame: its built-up circle and its outline, both kept clear. */
interface TownGround {
  x: number;
  y: number;
  r: number;
  ring: number[] | null;
}

/** The ground of settlement `i` in frame `f`: no boundary stands on it nor `townClear` m round it (D-1409). */
function townGround(ctx: BoundaryContext, i: number, f: Frame): TownGround {
  const sp = ctx.settlements.points;
  const q = new Vec3d(sp[i * 3]!, sp[i * 3 + 1]!, sp[i * 3 + 2]!);
  const [x, y] = toLocal(f, q, ctx.radius);
  const r = builtUpRadius(ctx.settlements.population[i]!);
  let ring: number[] | null = null;
  if (ctx.outlines && ctx.outlines.length >= (i + 1) * URBAN_VERTICES * 3) {
    ring = [];
    for (let k = 0; k < URBAN_VERTICES; k++) {
      const o = (i * URBAN_VERTICES + k) * 3;
      q.set(ctx.outlines[o]!, ctx.outlines[o + 1]!, ctx.outlines[o + 2]!);
      const [vx, vy] = toLocal(f, q, ctx.radius);
      const d = exact.hypot(vx - x, vy - y);
      // No farther than a settlement's plan goes (`settlementInput`).
      const t = d > 0 ? Math.min(1, (OUTLINE_MOST * r) / d) : 0;
      ring.push(x + (vx - x) * t, y + (vy - y) * t);
    }
  }
  return { x, y, r, ring };
}

const onTown = (t: TownGround, x: number, y: number): boolean => {
  const clear = FIELD_BOUNDARY.townClear;
  const d = exact.hypot(x - t.x, y - t.y);
  if (d < t.r + clear) return true;
  return t.ring !== null && d < OUTLINE_MOST * t.r + clear && polySd(t.ring, x, y) < clear;
};

/** A bounded cell's facts: its settlement, style and system. */
export interface BoundedCell {
  settlement: number;
  style: BoundaryStyle;
  system: FieldSystem;
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** A wall's state at `s` m along a line of hash `seed`. */
export function wearAt(seed: number, s: number, style: BoundaryStyle = BoundaryStyle.Wall): Wear {
  const block = Math.floor(s / FIELD_BOUNDARY.wear.block);
  const u = hashBits(cellHash(seed | 0, block, 7, SEED_WEAR), 3);
  if (style === BoundaryStyle.Hedge) return u < FIELD_BOUNDARY.hedgeGaps ? Wear.Gap : Wear.Intact;
  const w = FIELD_BOUNDARY.wear;
  if (u < w.intact) return Wear.Intact;
  if (u < w.intact + w.worn) return Wear.Worn;
  if (u < w.intact + w.worn + w.tumbled) return Wear.Tumbled;
  return Wear.Gap;
}

/**
 * The bounded field of cell `cell`, or null: the nearest settlement within reach works walled or
 * hedged fields (enclosed or small walled), the land round the site is farmland, and the site lies
 * off every built-up ground.
 */
export function boundedCell(
  cell: readonly number[],
  ctx: BoundaryContext,
  cache?: Map<string, BoundedCell | null>,
): BoundedCell | null {
  const key = cellKey(cell);
  const hit = cache?.get(key);
  if (hit !== undefined) return hit;
  const got = decideCell(cell, ctx);
  cache?.set(key, got);
  return got;
}

function decideCell(cell: readonly number[], ctx: BoundaryContext): BoundedCell | null {
  const R = ctx.radius;
  const B = FIELD_BOUNDARY;
  const up = fieldSite(cell, ctx.fieldSeed).normalize();
  const sp = ctx.settlements.points;
  const pop = ctx.settlements.population;
  const near = ctx.settlementsNear(up, B.reach + 2000);
  const f = frameAt(up);
  let best = -1;
  let bestD = Infinity;
  for (const i of near) {
    const dot = up.x * sp[i * 3]! + up.y * sp[i * 3 + 1]! + up.z * sp[i * 3 + 2]!;
    const dist = exact.acos(Math.min(1, dot)) * R;
    // Off every built-up ground.
    const most = OUTLINE_MOST * builtUpRadius(pop[i]!) + B.townClear;
    if (dist < most && onTown(townGround(ctx, i, f), 0, 0)) return null;
    if (dist < bestD) {
      bestD = dist;
      best = i;
    }
  }
  if (best < 0) return null;
  if (bestD > (pop[best]! >= VILLAGE_MIN_POPULATION ? B.reach : B.hamletReach)) return null;
  const system = ctx.settlements.system[best]! as FieldSystem;
  if (system !== FieldSystem.Enclosed && system !== FieldSystem.SmallWalled) return null;
  const style = ctx.boundary[best]! as BoundaryStyle;
  if (style !== BoundaryStyle.Wall && style !== BoundaryStyle.Hedge) return null;
  // Farmland at the site and round it, as the furlongs ask.
  const p = new Vec3d();
  for (const [x, y] of [
    [0, 0],
    [90, 0],
    [-90, 0],
    [0, 90],
    [0, -90],
  ] as const) {
    toDir(f, x, y, R, p);
    if (!FIELD_BIOMES.has(ctx.biome(p))) return null;
    if (smooth(0.3, 0.5, ctx.habitability(p)) < 0.5) return null;
  }
  return { settlement: best, style, system };
}

/** A line near a cell, in the cell's frame. */
interface LocalLine {
  points: Float64Array;
  /** Half width plus clearance (m). */
  clear: number;
  kind: LineSource['kind'];
  half: number;
}

/**
 * The boundaries cell `cell` draws (see the header), empty where it is no bounded field. `cache`
 * keeps the cells' decisions across calls (the neighbors' are asked for every edge).
 */
export function cellBoundaries(
  cell: readonly [number, number, number],
  ctx: BoundaryContext,
  cache?: Map<string, BoundedCell | null>,
): CellBoundaries {
  const out: CellBoundaries = { lines: [], marks: [] };
  const me = boundedCell(cell, ctx, cache);
  if (!me) return out;
  const R = ctx.radius;
  const B = FIELD_BOUNDARY;
  const site = fieldSite(cell, ctx.fieldSeed).normalize();
  const f = frameAt(site);
  const poly = cellPolygon(cell, ctx.fieldSeed, f, R);
  if (poly.length < 6) return out;
  const fieldSeed = ctx.fieldSeed ^ SEED_FIELD;
  const hCell = cellHash(cell[0], cell[1], cell[2], ctx.fieldSeed ^ SEED_BOUND);
  const myKey = cellKey(cell);
  // The lines near, in the cell's frame.
  const lines: LocalLine[] = [];
  for (const src of ctx.linesNear(site, FIELD_CELL * 2)) {
    const pts: number[] = [];
    const n = src.points.length / 3;
    const q = new Vec3d();
    for (let k = 0; k < n; k++) {
      q.set(src.points[k * 3]!, src.points[k * 3 + 1]!, src.points[k * 3 + 2]!);
      const [x, y] = toLocal(f, q, R);
      pts.push(x, y);
    }
    if (pts.length < 4) continue;
    lines.push({
      points: Float64Array.from(pts),
      // A river's clearance starts beyond its protected inner bank (edits/channels.ts), so no
      // wall or hedge bank stands where the channels' protection holds the ground.
      clear:
        src.halfWidth +
        B.clear[src.kind] +
        (src.kind === 'river'
          ? Math.max(CHANNEL_PROTECTION.minBank, CHANNEL_PROTECTION.bankShare * 2 * src.halfWidth)
          : 0),
      kind: src.kind,
      half: src.halfWidth,
    });
  }
  // The settlements' built-up ground near, in the frame.
  const towns: TownGround[] = [];
  {
    const sp = ctx.settlements.points;
    const c = new Vec3d();
    for (const i of ctx.settlementsNear(site, B.reach + 2000)) {
      c.set(sp[i * 3]!, sp[i * 3 + 1]!, sp[i * 3 + 2]!);
      const most = OUTLINE_MOST * builtUpRadius(ctx.settlements.population[i]!) + B.townClear;
      if (exact.acos(Math.min(1, c.dot(site))) * R > most + FIELD_CELL * 2) continue;
      towns.push(townGround(ctx, i, f));
    }
  }
  /** Whether (x, y) is kept clear: a line's clearance (but `skip`'s), the built-up ground. */
  const blocked = (x: number, y: number, skip?: LocalLine): boolean => {
    for (const t of towns) if (onTown(t, x, y)) return true;
    for (const l of lines) {
      if (l === skip) continue;
      if (Math.abs(lineDistance(l.points, x, y)) < l.clear) return true;
    }
    return false;
  };
  const dirOf = (x: number, y: number) => toDir(f, x, y, R);
  const tangentOf = (dx: number, dy: number): Vec3d => {
    const l = exact.hypot(dx, dy) || 1;
    return new Vec3d()
      .addScaled(f.north, dx / l)
      .addScaled(f.east, dy / l)
      .normalize();
  };
  /** Free runs of a polyline (x, y pairs sampled every `B.test` m) as boundary lines. */
  const emitRuns = (
    xs: number[],
    free: boolean[],
    style: BoundaryStyle,
    seed: number,
    beside: boolean,
    extendStart: boolean,
    extendEnd: boolean,
  ) => {
    const n = free.length;
    let k = 0;
    while (k < n) {
      if (!free[k]) {
        k++;
        continue;
      }
      let j = k;
      while (j + 1 < n && free[j + 1]) j++;
      const run: number[] = xs.slice(k * 2, j * 2 + 2);
      if (run.length >= 4) {
        // Close the corner where the run reaches the polyline's own end.
        const ext = (atStart: boolean) => {
          const m = run.length / 2;
          const [i0, i1] = atStart ? [0, 1] : [m - 1, m - 2];
          const dx = run[i0 * 2]! - run[i1 * 2]!;
          const dy = run[i0 * 2 + 1]! - run[i1 * 2 + 1]!;
          const l = exact.hypot(dx, dy) || 1;
          run[i0 * 2] = run[i0 * 2]! + (dx / l) * B.corner;
          run[i0 * 2 + 1] = run[i0 * 2 + 1]! + (dy / l) * B.corner;
        };
        if (k === 0 && extendStart) ext(true);
        if (j === n - 1 && extendEnd) ext(false);
        let length = 0;
        for (let q = 2; q < run.length; q += 2)
          length += exact.hypot(run[q]! - run[q - 2]!, run[q + 1]! - run[q - 1]!);
        if (length >= B.minRun) {
          const steps = Math.max(1, Math.ceil(length / B.segment));
          const pts = new Float64Array((steps + 1) * 3);
          // Evenly by length.
          let q = 0;
          let acc = 0;
          for (let s = 0; s <= steps; s++) {
            const target = (length * s) / steps;
            while (q + 4 < run.length) {
              const l = exact.hypot(run[q + 2]! - run[q]!, run[q + 3]! - run[q + 1]!);
              if (acc + l >= target) break;
              acc += l;
              q += 2;
            }
            const l = exact.hypot(run[q + 2]! - run[q]!, run[q + 3]! - run[q + 1]!) || 1;
            const t = Math.min(1, Math.max(0, (target - acc) / l));
            const x = run[q]! + (run[q + 2]! - run[q]!) * t;
            const y = run[q + 1]! + (run[q + 3]! - run[q + 1]!) * t;
            const d = dirOf(x, y);
            pts[s * 3] = d.x;
            pts[s * 3 + 1] = d.y;
            pts[s * 3 + 2] = d.z;
          }
          out.lines.push({ points: pts, style, seed: (seed ^ (k * 0x9e37)) | 0, beside });
        }
      }
      k = j + 1;
    }
  };

  // The edges, oriented from the polygon's centroid (the site's own direction may lie outside its
  // cell's cut through the sphere).
  const m = poly.length / 2;
  let cx = 0;
  let cy = 0;
  for (let k = 0; k < m; k++) {
    cx += poly[k * 2]! / m;
    cy += poly[k * 2 + 1]! / m;
  }
  const probe = new Vec3d();
  for (let e = 0; e < m; e++) {
    const ax = poly[e * 2]!;
    const ay = poly[e * 2 + 1]!;
    const bx = poly[((e + 1) % m) * 2]!;
    const by = poly[((e + 1) % m) * 2 + 1]!;
    const L = exact.hypot(bx - ax, by - ay);
    if (L < 0.5) continue;
    // The neighbor across the edge's middle.
    let nx = by - ay;
    let ny = -(bx - ax);
    const nl = exact.hypot(nx, ny);
    nx /= nl;
    ny /= nl;
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    if (nx * (mx - cx) + ny * (my - cy) < 0) {
      nx = -nx;
      ny = -ny;
    }
    toDir(f, mx + nx * 3, my + ny * 3, R, probe);
    const v = voronoi(probe.x * R, probe.y * R, probe.z * R, FIELD_CELL, fieldSeed);
    const otherKey = cellKey(v.cell);
    if (otherKey === myKey) continue;
    const other = boundedCell(v.cell, ctx, cache);
    if (other && otherKey < myKey) continue;
    // Seeds the same from either side: the pair's hashes.
    const hOther = cellHash(v.cell[0], v.cell[1], v.cell[2], ctx.fieldSeed ^ SEED_BOUND);
    const seed = cellHash(hCell ^ hOther, (hCell + hOther) | 0, e, SEED_BOUND);
    // Sampled along the edge, blocked where a line or a town keeps it clear.
    const n = Math.max(2, Math.ceil(L / B.test) + 1);
    const xs: number[] = [];
    const free: boolean[] = [];
    for (let k = 0; k < n; k++) {
      const t = k / (n - 1);
      const x = ax + (bx - ax) * t;
      const y = ay + (by - ay) * t;
      xs.push(x, y);
      free.push(!blocked(x, y));
    }
    emitRuns(xs, free, me.style, seed, false, true, true);
    // A gate or a stile where a footpath crosses the edge, unless a road, a river or a town keeps
    // the crossing clear.
    for (const l of lines) {
      if (l.kind !== 'path') continue;
      const p = l.points;
      for (let q = 0; q + 3 < p.length; q += 2) {
        const hit = segmentCross(ax, ay, bx, by, p[q]!, p[q + 1]!, p[q + 2]!, p[q + 3]!);
        if (!hit) continue;
        const [x, y] = hit;
        if (
          lines.some((o) => o.kind !== 'path' && Math.abs(lineDistance(o.points, x, y)) < o.clear)
        )
          continue;
        if (towns.some((t) => exact.hypot(x - t.x, y - t.y) < t.r)) continue;
        const hs = cellHash(seed, Math.round(x * 4), Math.round(y * 4), SEED_BOUND);
        const stiles = me.style === BoundaryStyle.Wall ? B.stileShare.wall : B.stileShare.hedge;
        const share = l.half < B.cart ? stiles : 0;
        out.marks.push({
          dir: dirOf(x, y),
          along: tangentOf(bx - ax, by - ay),
          kind: hashBits(hs, 5) < share ? BoundaryMarkKind.Stile : BoundaryMarkKind.Gate,
          style: me.style,
          seed: hs,
        });
      }
    }
  }

  // Beside the footpaths through the cell (D-761 (b)): one side, the cell's hash.
  lines.forEach((l, li) => {
    if (l.kind !== 'path') return;
    const side = hashBits(cellHash(hCell, li, 3, SEED_BOUND), 2) < 0.5 ? -1 : 1;
    const off = l.half + B.pathSide;
    const p = l.points;
    const xs: number[] = [];
    const free: boolean[] = [];
    for (let q = 0; q + 3 < p.length; q += 2) {
      const dx = p[q + 2]! - p[q]!;
      const dy = p[q + 3]! - p[q + 1]!;
      const len = exact.hypot(dx, dy);
      if (len < 1e-6) continue;
      // The path's left normal, (−dy, dx).
      const ox = (-dy / len) * off * side;
      const oy = (dx / len) * off * side;
      const steps = Math.max(1, Math.ceil(len / B.test));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const x = p[q]! + dx * t + ox;
        const y = p[q + 1]! + dy * t + oy;
        xs.push(x, y);
        free.push(polySd(poly, x, y) < -0.5 && !blocked(x, y, l));
      }
    }
    if (free.length >= 2)
      emitRuns(xs, free, me.style, (hCell ^ (li * 0x51ed)) | 0, true, false, false);
  });

  // Cairns in a small walled field's corners.
  if (me.system === FieldSystem.SmallWalled)
    for (let k = 0; k < m; k++) {
      const hs = cellHash(hCell, k, 11, SEED_BOUND);
      if (hashBits(hs, 1) >= B.cairns) continue;
      const vx = poly[k * 2]!;
      const vy = poly[k * 2 + 1]!;
      const l = exact.hypot(vx - cx, vy - cy);
      if (l < B.cairnInset * 2) continue;
      const x = vx - ((vx - cx) / l) * B.cairnInset;
      const y = vy - ((vy - cy) / l) * B.cairnInset;
      if (blocked(x, y)) continue;
      // Off the paths and the gates on them: a cairn is a heap in a corner, never in a lane.
      if (lines.some((o) => Math.abs(lineDistance(o.points, x, y)) < o.clear + B.cairnLane))
        continue;
      const nx = poly[((k + 1) % m) * 2]! - vx;
      const ny = poly[((k + 1) % m) * 2 + 1]! - vy;
      out.marks.push({
        dir: dirOf(x, y),
        along: tangentOf(nx, ny),
        kind: BoundaryMarkKind.Cairn,
        style: me.style,
        seed: hs,
      });
    }
  return out;
}

/** Where segment a–b crosses segment c–d (x, y), or null. */
function segmentCross(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): [number, number] | null {
  const rx = bx - ax;
  const ry = by - ay;
  const sx = dx - cx;
  const sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / den;
  const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [ax + rx * t, ay + ry * t];
}

/** The frame a cell's boundaries are laid out in (for tools and tests). */
export function boundaryFrame(cell: readonly number[], fieldSeed: number): Frame {
  return frameAt(fieldSite(cell, fieldSeed).normalize());
}
