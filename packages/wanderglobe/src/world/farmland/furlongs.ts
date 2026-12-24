/**
 * The open field's furlongs and their ridge-and-furrow (P-039 section 5, D-313, WP-2.64a): a pure
 * function of direction over the fields' Voronoi cells (`fieldAt`, 256 m), which the terrain's
 * vertex stage lifts the finest drawn level by and its fragment stage tilts the normal by, and
 * whose CPU twin the walker stands on (terrainRenderer's `displaySurfaceAt`).
 *
 * - **A furlong per field cell** (`furlongRecord`): in a cell of open-field farmland round a
 *   settlement whose field system is the open field (systems.ts), strips run downslope where the
 *   ground falls more than `FURLONG.downslope` (so water drains down the furrows) and at the
 *   cell's hash otherwise; ridges 6 to 12 m apart, 0.3 to 0.9 m from furrow to crest, each strip
 *   swung in a gentle reverse S (`off`), its ridges fading out into a headland at the cell's edge
 *   where the strips end, with a low bank there (0.5 to 0.9 m).
 * - **Split along the paths** (D-761 (b)): a footpath, road or river through the cell is a line
 *   of the record; the strips stop short of it on both sides with a headland's bank where they
 *   end on it, and the far side takes its own orientation, so the path runs between two fields.
 * - **Mean zero.** The ridges are a cosine about the ground's own height, so the surface's mean
 *   in a furlong stays where it was; only the banks raise it, a little, at the ends.
 *
 * The record is computed on the CPU from the world (the settlements' systems, the habitability,
 * the biome, the drawn ground's slope, the lines near the cell) and handed to the GPU as a table
 * (render/world/terrain/furlongTable.ts); `furlongHeight` is the one formula both evaluate, in
 * the cell's local tangent frame from its site (`localOf`).
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { cellHash, FIELD_CELL, hashBits, SEED_FIELD, voronoi } from '../canopy';
import { Biome } from '../biomes';
import { builtUpRadius } from '../graph/urban';
import { FieldSystem } from './systems';

/** The furlongs' tuning values (m unless noted). */
export const FURLONG = {
  /** Ridge spacing, crest to crest. */
  spacing: [6, 12] as const,
  /** Ridge height, furrow to crest. */
  height: [0.3, 0.9] as const,
  /** The reverse S's lateral swing at the strips' ends, and its half-length (m). */
  swing: [3, 8] as const,
  swingLength: 110,
  /** The headland's bank at the strips' ends. */
  bank: [0.5, 0.9] as const,
  /** The ridges fade out between these distances from the cell's edge: the headland. */
  headland: [3, 12] as const,
  /** The bank's rise and fall from the edge (m): up over [0.5, 4.5], down over [4.5, 10]. */
  bankRise: [0.5, 4.5] as const,
  bankFall: 10,
  /** The ground's fall (m per m) from which strips run downslope. */
  downslope: 0.02,
  /** Steeper than this (m per m), a cell is no open field. */
  steepest: 0.12,
  /** How far a settlement's fields reach (m from its center). */
  reach: 6000,
  /** Kept clear round a settlement's built-up radius (m), faded over the next 20 m. */
  townClear: 40,
  /** Clearance beyond a line's half width (m): path, road, river; and its fade. */
  clearance: { path: 1.5, road: 4, river: 8 },
  lineFade: 4,
  /** Lines per record at most, and points per line. */
  maxLines: 2,
  linePoints: 4,
} as const;

/** Seeds of the furlongs' hashes, apart from the fields' own. */
const SEED_FURLONG = 0x2a6e51;
const SEED_FURLONG_B = 0x4c18d3;
const SEED_FURLONG_C = 0x13f7a9;

/** Farmable biomes (as the renderer's `FARMABLE_BIOMES`; tests/farmland.test.ts holds them equal). */
export const FIELD_BIOMES: ReadonlySet<number> = new Set([
  Biome.TemperateGrassland,
  Biome.TemperateForest,
  Biome.Shrubland,
  Biome.Savanna,
  Biome.TropicalSeasonalForest,
]);

/** A line through a furlong (a path, road or river), in the cell's local frame (m). */
export interface FurlongLine {
  /** x, y pairs, `FURLONG.linePoints` points. */
  points: Float64Array;
  /** How far the strips keep from the line's middle before they fade in (m). */
  clearance: number;
}

/** One furlong: a field cell of open field, its strips and the lines that split it. */
export interface FurlongRecord {
  /** The field lattice cell. */
  cell: readonly [number, number, number];
  /** The cell's site (planet-centered m, off the sphere by the lattice's jitter). */
  site: Vec3d;
  /** Across the strips and along them, tangent at the site's direction. */
  e1: Vec3d;
  e2: Vec3d;
  /** Ridge spacing (m), height furrow to crest (m), phase (m) on side A. */
  spacing: number;
  height: number;
  phase: number;
  /** The reverse S's swing (m, signed) and the headland bank's height (m). */
  swing: number;
  bank: number;
  /** Side B (beyond an odd number of lines): the strips' angle from e1 (rad), spacing, phase. */
  angleB: number;
  spacingB: number;
  phaseB: number;
  /** The settlement kept clear: its center in the local frame and its radius (m; 0 for none). */
  town: readonly [number, number, number];
  lines: FurlongLine[];
}

/** The world a furlong is decided from. */
export interface FarmlandContext {
  radius: number;
  /** The canopy's seed (`canopySeed`): the fields' Voronoi lattice. */
  fieldSeed: number;
  /** Settlements: unit directions xyz, population, and each one's field system (systems.ts). */
  settlements: { points: Float64Array; population: Float32Array; system: Uint8Array };
  /** Habitability 0..1 at a direction (the graph's, as the map's farmland). */
  habitability(d: Readonly<Vec3d>): number;
  /** Biome code at a direction. */
  biome(d: Readonly<Vec3d>): number;
  /**
   * The drawn ground's height (m) at a direction, before the edits, or null where it is not
   * known yet (the record waits for it).
   */
  ground(d: Readonly<Vec3d>): number | null;
  /** The settlements near a direction within `reach` m (indices). */
  settlementsNear(d: Readonly<Vec3d>, reach: number): readonly number[];
  /** The lines near a direction within `reach` m: unit directions xyz, half width, kind. */
  linesNear(d: Readonly<Vec3d>, reach: number): readonly LineSource[];
}

/** A line the furlongs keep off: a polyline of unit directions, its half width and kind. */
export interface LineSource {
  points: Float64Array;
  halfWidth: number;
  kind: 'path' | 'road' | 'river';
}

/** The site of field lattice cell `c` (planet-centered m), as `voronoi` places it. */
export function fieldSite(c: readonly number[], fieldSeed: number, out = new Vec3d()): Vec3d {
  const h = cellHash(c[0]!, c[1]!, c[2]!, fieldSeed ^ SEED_FIELD);
  return out.set(
    (c[0]! + 0.1 + 0.8 * hashBits(h, 0)) * FIELD_CELL,
    (c[1]! + 0.1 + 0.8 * hashBits(h, 10)) * FIELD_CELL,
    (c[2]! + 0.1 + 0.8 * hashBits(h, 20)) * FIELD_CELL,
  );
}

/**
 * Local coordinates (m) of unit direction `d` in a furlong's frame: the offset of the sea-level
 * point from the site, its radial part at `d` removed, along e1 and e2. The GPU computes the same
 * offset from the wrapped ground position (the radial part, which holds the height, drops out).
 */
export function localOf(
  rec: Pick<FurlongRecord, 'site' | 'e1' | 'e2'>,
  d: Readonly<Vec3d>,
  R: number,
): [number, number] {
  const dx = d.x * R - rec.site.x;
  const dy = d.y * R - rec.site.y;
  const dz = d.z * R - rec.site.z;
  const r = dx * d.x + dy * d.y + dz * d.z;
  const tx = dx - r * d.x;
  const ty = dy - r * d.y;
  const tz = dz - r * d.z;
  return [
    tx * rec.e1.x + ty * rec.e1.y + tz * rec.e1.z,
    tx * rec.e2.x + ty * rec.e2.y + tz * rec.e2.z,
  ];
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** The reverse S's lateral offset (m) at `u` m along the strip: odd, ±swing at ±swingLength. */
export function swingOffset(swing: number, u: number): number {
  const t = u / FURLONG.swingLength;
  return swing * t * exact.exp(0.5 * (1 - t * t));
}

/** The headland bank's profile 0..1 at `e` m from where the strips end. */
export function bankProfile(e: number): number {
  return (
    smooth(FURLONG.bankRise[0], FURLONG.bankRise[1], e) *
    smooth(FURLONG.bankFall, FURLONG.bankRise[1], e)
  );
}

/**
 * Signed distance (m) from (x, y) to a polyline of the local frame: the nearest segment's
 * distance, negative on its right (the side of −(dy, −dx) of its direction).
 */
export function lineDistance(points: Float64Array, x: number, y: number): number {
  let best = Infinity;
  let sign = 1;
  const n = points.length / 2;
  for (let k = 0; k + 1 < n; k++) {
    const ax = points[k * 2]!;
    const ay = points[k * 2 + 1]!;
    const bx = points[k * 2 + 2]!;
    const by = points[k * 2 + 3]!;
    const vx = bx - ax;
    const vy = by - ay;
    const l2 = Math.max(vx * vx + vy * vy, 1e-9);
    const t = Math.min(1, Math.max(0, ((x - ax) * vx + (y - ay) * vy) / l2));
    const px = x - ax - t * vx;
    const py = y - ay - t * vy;
    const d = exact.hypot(px, py);
    if (d < best) {
      best = d;
      sign = vx * (y - ay) - vy * (x - ax) >= 0 ? 1 : -1;
    }
  }
  return best * sign;
}

/** The direction (unit, local frame) of the polyline's segment nearest (x, y). */
function lineDirection(points: Float64Array, x: number, y: number): [number, number] {
  let best = Infinity;
  let dir: [number, number] = [1, 0];
  const n = points.length / 2;
  for (let k = 0; k + 1 < n; k++) {
    const ax = points[k * 2]!;
    const ay = points[k * 2 + 1]!;
    const vx = points[k * 2 + 2]! - ax;
    const vy = points[k * 2 + 3]! - ay;
    const l2 = Math.max(vx * vx + vy * vy, 1e-9);
    const t = Math.min(1, Math.max(0, ((x - ax) * vx + (y - ay) * vy) / l2));
    const d = exact.hypot(x - ax - t * vx, y - ay - t * vy);
    if (d < best) {
      best = d;
      const l = Math.sqrt(l2);
      dir = [vx / l, vy / l];
    }
  }
  return dir;
}

/**
 * The furlong's lift (m, true scale) at local (x, y), `edge` m from the cell's boundary, with
 * (nx, ny) the unit direction in the local frame from the site toward the neighbor across that
 * boundary. The ridges (a cosine about zero, faded into the headlands and off the lines and the
 * town) plus the banks where strips end on the boundary or a line. The GPU's twin is
 * `furlongLiftNode` (furlongTable.ts); tests/gpu/furlongs.test.ts compares them.
 */
export function furlongHeight(
  rec: FurlongRecord,
  x: number,
  y: number,
  edge: number,
  nx: number,
  ny: number,
): number {
  // The side: B beyond an odd number of lines; and how far the strips keep from the lines.
  let odd = false;
  let keep = 1;
  let lineBank = 0;
  const q: number[] = [];
  for (const l of rec.lines) {
    const d = lineDistance(l.points, x, y);
    q.push(d);
    if (d < 0) odd = !odd;
    keep *= smooth(l.clearance, l.clearance + FURLONG.lineFade, Math.abs(d));
  }
  const angle = odd ? rec.angleB : 0;
  const spacing = odd ? rec.spacingB : rec.spacing;
  const phase = odd ? rec.phaseB : rec.phase;
  const ax = exact.cos(angle);
  const ay = exact.sin(angle);
  // Along the strips: (−ay, ax).
  const u = -x * ay + y * ax;
  const v = x * ax + y * ay;
  const s = v - swingOffset(rec.swing, u) + phase;
  const ridge = 0.5 * rec.height * exact.cos((2 * Math.PI * s) / spacing);
  // The town kept clear.
  const [tx, ty, tr] = rec.town;
  const town = tr > 0 ? smooth(tr, tr + 20, exact.hypot(x - tx, y - ty)) : 1;
  const head = smooth(FURLONG.headland[0], FURLONG.headland[1], edge);
  // Banks where the strips end: on the cell's boundary, and on each line.
  const end = (cx: number, cy: number) => smooth(0.35, 0.75, Math.abs(-ay * cx + ax * cy));
  const edgeBank = end(nx, ny) * bankProfile(edge);
  for (let k = 0; k < rec.lines.length; k++) {
    const l = rec.lines[k]!;
    const [dx, dy] = lineDirection(l.points, x, y);
    // The line's normal is (−dy, dx); strips end on it where they run along that normal.
    lineBank = Math.max(lineBank, end(-dy, dx) * bankProfile(Math.abs(q[k]!) - l.clearance));
  }
  return town * (ridge * head * keep + rec.bank * Math.max(edgeBank * keep, lineBank));
}

/** A furlong's lift at a unit direction (m), or 0 outside open field: the CPU's whole function. */
export function furlongLiftAt(
  d: Readonly<Vec3d>,
  R: number,
  fieldSeed: number,
  recordOf: (cell: readonly [number, number, number]) => FurlongRecord | null,
): number {
  const v = voronoi(d.x * R, d.y * R, d.z * R, FIELD_CELL, fieldSeed ^ SEED_FIELD);
  const rec = recordOf(v.cell);
  if (!rec) return 0;
  const [x, y] = localOf(rec, d, R);
  const s2 = fieldSite(v.cell2, fieldSeed, SCRATCH);
  const bx = s2.x - rec.site.x;
  const by = s2.y - rec.site.y;
  const bz = s2.z - rec.site.z;
  let nx = bx * rec.e1.x + by * rec.e1.y + bz * rec.e1.z;
  let ny = bx * rec.e2.x + by * rec.e2.y + bz * rec.e2.z;
  const l = Math.max(exact.hypot(nx, ny), 1e-9);
  nx /= l;
  ny /= l;
  return furlongHeight(rec, x, y, v.edge, nx, ny);
}
const SCRATCH = new Vec3d();

/** The cell key of a field lattice cell. */
export function cellKey(c: readonly number[]): string {
  return `${c[0]},${c[1]},${c[2]}`;
}

/**
 * The furlong of field lattice cell `cell`, or null where the cell is no open field (no
 * settlement within reach works an open field, the land is not farmland, it is too steep, or more
 * lines cross it than a record holds), or 'pending' while the drawn ground there is not known.
 */
export function furlongRecord(
  cell: readonly [number, number, number],
  ctx: FarmlandContext,
): FurlongRecord | null | 'pending' {
  const R = ctx.radius;
  const site = fieldSite(cell, ctx.fieldSeed);
  const up = site.clone().normalize();
  // The governing settlement: the nearest within reach.
  let best = -1;
  let bestD = Infinity;
  const sp = ctx.settlements.points;
  const near = ctx.settlementsNear(up, FURLONG.reach + 10_000);
  for (const i of near) {
    const dot = up.x * sp[i * 3]! + up.y * sp[i * 3 + 1]! + up.z * sp[i * 3 + 2]!;
    const dist = exact.acos(Math.min(1, dot)) * R;
    if (dist < bestD) {
      bestD = dist;
      best = i;
    }
  }
  if (best < 0 || bestD > FURLONG.reach) return null;
  if (ctx.settlements.system[best] !== FieldSystem.OpenField) return null;
  // Farmland at the site and round it (the shading's farmland, firmly inside its edge).
  const { east, north } = tangentFrame(up);
  const probe = new Vec3d();
  const at = (e: number, n: number) =>
    probe
      .copy(up)
      .addScaled(east, e / R)
      .addScaled(north, n / R)
      .normalize();
  let weight = 1;
  for (const [e, n] of [
    [0, 0],
    [90, 0],
    [-90, 0],
    [0, 90],
    [0, -90],
  ] as const) {
    const p = at(e, n);
    const w = smooth(0.3, 0.5, ctx.habitability(p)) * (FIELD_BIOMES.has(ctx.biome(p)) ? 1 : 0);
    weight = Math.min(weight, w);
    if (weight <= 0.05) return null;
  }
  // The ground's slope (m per m) over 80 m round the site.
  const h0 = ctx.ground(at(0, 0));
  const he = ctx.ground(at(40, 0));
  const hw = ctx.ground(at(-40, 0));
  const hn = ctx.ground(at(0, 40));
  const hs = ctx.ground(at(0, -40));
  if (h0 === null || he === null || hw === null || hn === null || hs === null) return 'pending';
  if (h0 <= 0.5 || h0 > 1500) return null;
  const gx = (he - hw) / 80;
  const gy = (hn - hs) / 80;
  const slope = exact.hypot(gx, gy);
  if (slope > FURLONG.steepest) return null;
  const h = cellHash(cell[0], cell[1], cell[2], ctx.fieldSeed ^ SEED_FURLONG);
  const h2 = cellHash(cell[0], cell[1], cell[2], ctx.fieldSeed ^ SEED_FURLONG_B);
  const h3 = cellHash(cell[0], cell[1], cell[2], ctx.fieldSeed ^ SEED_FURLONG_C);
  // Along the strips: downslope where the ground falls, else the cell's hash.
  const downhill = slope >= FURLONG.downslope;
  const heading = downhill ? exact.atan2(-gy, -gx) : 2 * Math.PI * hashBits(h, 0);
  const e2 = east
    .clone()
    .scale(exact.cos(heading))
    .addScaled(north, exact.sin(heading))
    .normalize();
  const e1 = e2.clone().cross(up).normalize();
  const lerp = (r: readonly [number, number], t: number) => r[0] + (r[1] - r[0]) * t;
  const spacing = lerp(FURLONG.spacing, hashBits(h, 10));
  const spacingB = lerp(FURLONG.spacing, hashBits(h3, 0));
  // Side B: a furlong at about right angles on level ground; downslope as side A on a slope.
  const turn = downhill ? 0 : hashBits(h2, 0) < 0.6 ? Math.PI / 2 : 0;
  const rec: FurlongRecord = {
    cell: [cell[0], cell[1], cell[2]],
    site,
    e1,
    e2,
    spacing,
    height: lerp(FURLONG.height, hashBits(h, 20)) * weight,
    phase: spacing * hashBits(h2, 10),
    swing: lerp(FURLONG.swing, hashBits(h3, 10)) * (hashBits(h3, 20) < 0.5 ? -1 : 1),
    bank: lerp(FURLONG.bank, hashBits(h2, 20)) * weight,
    angleB: turn + (hashBits(h, 0) - 0.5) * 0.5,
    spacingB,
    phaseB: spacingB * hashBits(h3, 0),
    town: [0, 0, 0],
    lines: [],
  };
  // The settlement's built-up ground kept clear, in the local frame.
  for (const i of near) {
    const c = new Vec3d(sp[i * 3]!, sp[i * 3 + 1]!, sp[i * 3 + 2]!);
    const r = builtUpRadius(ctx.settlements.population[i]!) + FURLONG.townClear;
    const dist = exact.acos(Math.min(1, c.dot(up))) * R;
    if (dist > r + 400) continue;
    const [lx, ly] = localOf(rec, c, R);
    // The nearest such settlement wins (a record keeps one).
    if (
      rec.town[2] === 0 ||
      exact.hypot(lx, ly) - r < exact.hypot(rec.town[0], rec.town[1]) - rec.town[2]
    )
      rec.town = [lx, ly, r];
  }
  // The lines that cross the cell (D-761 (b)).
  const lines = cellLines(cell, rec, ctx);
  if (lines === null) return null;
  rec.lines = lines;
  return rec;
}

/** An east and north tangent at unit direction `up`. */
export function tangentFrame(up: Readonly<Vec3d>): { east: Vec3d; north: Vec3d } {
  const ref = Math.abs(up.y) < 0.95 ? new Vec3d(0, 1, 0) : new Vec3d(1, 0, 0);
  const east = ref.cross(up).normalize();
  const north = new Vec3d(up.x, up.y, up.z).cross(east).normalize();
  return { east, north };
}

/** Sampling step (m) along a line when finding where it crosses a cell. */
const LINE_STEP = 8;
/** How far past the cell a line's piece runs on, so its fade never ends inside the field (m). */
const LINE_RUN_ON = 40;

/**
 * The pieces of the lines near the cell that pass through it, as local polylines of
 * `FURLONG.linePoints` points (evenly by length along the piece, run on past its ends); null where
 * more pieces cross than a record holds (the cell then draws no ridges).
 */
function cellLines(
  cell: readonly [number, number, number],
  rec: FurlongRecord,
  ctx: FarmlandContext,
): FurlongLine[] | null {
  const R = ctx.radius;
  const up = rec.site.clone().normalize();
  const sources = ctx.linesNear(up, 400);
  const out: FurlongLine[] = [];
  const a = new Vec3d();
  const b = new Vec3d();
  const p = new Vec3d();
  const seed = ctx.fieldSeed ^ SEED_FIELD;
  const inside = (q: Readonly<Vec3d>) => {
    const v = voronoi(q.x * R, q.y * R, q.z * R, FIELD_CELL, seed);
    const own = v.cell[0] === cell[0] && v.cell[1] === cell[1] && v.cell[2] === cell[2];
    const next = v.cell2[0] === cell[0] && v.cell2[1] === cell[1] && v.cell2[2] === cell[2];
    return own || (next && v.edge < FURLONG.headland[1]);
  };
  for (const src of sources) {
    const clearance =
      src.halfWidth +
      FURLONG.clearance[src.kind] +
      (src.kind === 'river' ? src.halfWidth * 0.2 : 0);
    const pts = src.points;
    const n = pts.length / 3;
    let run: number[] = [];
    const flush = () => {
      if (run.length >= 4) out.push(piece(run, clearance));
      run = [];
    };
    for (let k = 0; k + 1 < n; k++) {
      a.set(pts[k * 3]!, pts[k * 3 + 1]!, pts[k * 3 + 2]!);
      b.set(pts[k * 3 + 3]!, pts[k * 3 + 4]!, pts[k * 3 + 5]!);
      const len = a.distanceTo(b) * R;
      // Skip segments far from the site.
      p.copy(a).add(b).normalize();
      if (exact.acos(Math.min(1, p.dot(up))) * R > 400 + len / 2) {
        flush();
        continue;
      }
      const steps = Math.max(1, Math.ceil(len / LINE_STEP));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        p.copy(a)
          .scale(1 - t)
          .addScaled(b, t)
          .normalize();
        if (inside(p)) {
          const [x, y] = localOf(rec, p, R);
          run.push(x, y);
        } else flush();
      }
    }
    // The polyline's last point.
    if (n >= 1) {
      p.set(pts[(n - 1) * 3]!, pts[(n - 1) * 3 + 1]!, pts[(n - 1) * 3 + 2]!);
      if (inside(p)) {
        const [x, y] = localOf(rec, p, R);
        run.push(x, y);
      }
    }
    flush();
    if (out.length > FURLONG.maxLines) return null;
  }
  return out;
}

/** A run of local points as a line of `FURLONG.linePoints` points, run on at its ends. */
function piece(run: number[], clearance: number): FurlongLine {
  const n = run.length / 2;
  const cum = [0];
  for (let k = 1; k < n; k++)
    cum.push(
      cum[k - 1]! + exact.hypot(run[k * 2]! - run[k * 2 - 2]!, run[k * 2 + 1]! - run[k * 2 - 1]!),
    );
  const total = cum[n - 1]!;
  // Always `linePoints` points (evenly by length), so the GPU's table has one layout.
  const m = FURLONG.linePoints;
  const pts = new Float64Array(m * 2);
  let k = 0;
  for (let i = 0; i < m; i++) {
    const target = (total * i) / (m - 1);
    while (k + 1 < n - 1 && cum[k + 1]! < target) k++;
    const span = Math.max(cum[k + 1]! - cum[k]!, 1e-9);
    const t = Math.min(1, Math.max(0, (target - cum[k]!) / span));
    pts[i * 2] = run[k * 2]! + (run[k * 2 + 2]! - run[k * 2]!) * t;
    pts[i * 2 + 1] = run[k * 2 + 1]! + (run[k * 2 + 3]! - run[k * 2 + 1]!) * t;
  }
  // Run on past both ends along the end segments.
  const extend = (i: number, j: number) => {
    const dx = pts[i * 2]! - pts[j * 2]!;
    const dy = pts[i * 2 + 1]! - pts[j * 2 + 1]!;
    const l = Math.max(exact.hypot(dx, dy), 1e-9);
    pts[i * 2] = pts[i * 2]! + (dx / l) * LINE_RUN_ON;
    pts[i * 2 + 1] = pts[i * 2 + 1]! + (dy / l) * LINE_RUN_ON;
  };
  if (total > 1e-6) {
    extend(0, 1);
    extend(m - 1, m - 2);
  }
  return { points: pts, clearance };
}
