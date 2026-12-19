/**
 * The terraces' flights (P-039 section 5, D-313 (a), WP-2.64b, D-766 to D-768): where a
 * settlement whose field system is terraces (systems.ts) steps its fields, planned once per world
 * on the drawn ground of the level-6 data tiles round it, as `TerraceFlight`s the edit stack
 * takes into its landform layer (edits/terrace.ts).
 *
 * - **Where.** The fields' Voronoi cells (canopy.ts's `FIELD_CELL`, 256 m, the furlongs' lattice)
 *   whose site lies within `TERRACE_PLAN.reach` of the settlement (less for a hamlet), outside every
 *   settlement's built-up ground and `townClear` m round it, nearest first, at most `flights` a
 *   settlement. A cell is a flight where the drawn ground's plane over it falls 8 to 35%
 *   (`slope`), most of its samples' own slopes lie within `local`, little of it is wooded (the data
 *   tiles' forest density, `forestShare`: a flight is a field, not a wood), and nothing that must stay
 *   untouched comes within the fade of its edge: a river (its channel and `riverClear` m), a lake,
 *   the sea, a tunnel's mouth or a wonder (`avoid`). The roads need no keeping out: their corridors
 *   are formations, painted over the landform layer, so a road holds its design through a flight
 *   and its banks meet the steps.
 * - **The steps.** Per settlement a tread's spacing drawn from `tread` (stream `terraces`, forked by
 *   the settlement's index), its rise the median cell slope times it within `rise`, one datum, so
 *   the cells of one settlement are one flight across their shared edges; each cell's riser share
 *   follows its own slope (`riserShare`): about 1 : 1 when grassy, near-vertical when stone-faced
 *   (the settlement's boundary style is walls: hard rock, or a tradition that walls).
 * - **Bounded.** At most `flights` cells of 256 m a settlement, within its reach: the stack lists a
 *   flight on the level-6 tiles it touches, and nowhere else pays.
 *
 * Deterministic: a function of the graph, the coarse maps and the synthesized data tiles (the
 * roads' alignment reads the same, WP-2.112), with one draw per terraced settlement.
 */
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import { directionToCubeFace } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import {
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
  tileForDirection,
  tileKeyString,
} from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { CANOPY_THRESHOLD, canopySeed, FIELD_CELL, SEED_FIELD, voronoi } from '../canopy';
import { localFrame } from '../edits/frame';
import { riserShare } from '../edits/terrace';
import type { TerraceFlight } from '../edits/terrace';
import { TERRACE } from '../edits/terrace';
import { VILLAGE_MIN_POPULATION } from '../graph/graph';
import type { WorldGraph } from '../graph/graph';
import { builtUpRadius } from '../graph/urban';
import {
  NO_LAKE_BELOW,
  PROFILE_GROUND_LEVEL,
  drawnGroundSampler,
  renderDetailNoise,
} from '../networks/fineGround';
import type { DrawnTile } from '../networks/fineGround';
import { coverForest } from '../networks/tileHeights';
import type { RiverSegments } from '../riverIndex';
import { FIELD_BIOMES, fieldSite } from './furlongs';
import { BoundaryStyle, coarseCellOf, FieldSystem, settlementFields } from './systems';
import type { FieldMaps, SettlementFields } from './systems';

/** The plan's tuning values (m unless noted; D-767). */
export const TERRACE_PLAN = {
  /** Whether the world terraces at all (`?terraces=0`, `TERRACES=0` in the tools). */
  enabled: true,
  /** How far a village's (town's, city's) flights reach from its center, and a hamlet's. */
  reach: 1200,
  hamletReach: 600,
  /** Flights a settlement at most, and a hamlet. */
  flights: 16,
  hamletFlights: 6,
  /** Kept clear round every settlement's built-up radius (beyond the fade's half). */
  townClear: 40,
  /** The plane's slope over a cell (m per m) that terraces: P-039's 8 to 35%. */
  slope: [0.08, 0.35] as const,
  /** The share of a cell's samples whose own slope lies in `local` at least. */
  localShare: 0.7,
  local: [0.04, 0.5] as const,
  /** The share of a cell's own slopes at or below its steep one (`TerraceFlight.steep`). */
  steepShare: 0.75,
  /** A tread's spacing drawn per settlement, and a riser's rise within `rise`. */
  tread: [14, 30] as const,
  rise: [1, 4] as const,
  /** Kept clear beyond a river's half width (m), and the sea's height (m): no flight within. */
  riverClear: 20,
  seaClear: 3,
  /** The sampling step over a cell (m; the data's texels are 48 m), and the least area of a
   * flight (m²). */
  sample: 24,
  /** A first look at the cell's slope over this half-span (m) round its site: a cell falling
   * less than `prefilter[0]` or more than `prefilter[1]` there is not sampled further. */
  probe: 80,
  prefilter: [0.04, 0.6] as const,
  minArea: 4000,
  /**
   * Open ground: at most this share of a cell's samples under forest (the data tiles' forest
   * density at or over the canopy's threshold), so flights are fields, not woods.
   */
  forestShare: 0.3,
};

/** The cubes the river segments are bucketed in (m): larger than a settlement's reach. */
const RIVER_CUBE = 4000;

/** A place a flight keeps out of: a unit direction and a radius (m). */
export interface TerraceAvoid {
  dir: Readonly<Vec3d>;
  radius: number;
}

/** What the plan reads. */
export interface TerraceInputs {
  graph: WorldGraph;
  /** The settlements' field systems and boundary styles (systems.ts's `settlementFields`). */
  fields: SettlementFields;
  radius: number;
  seed: WorldSeed;
  /** The canopy's seed (`canopySeed(seed)`): the fields' lattice. */
  fieldSeed: number;
  /** The level-6 data tiles' heights and lakes (the synthesizer's), in the order asked. */
  synthesize: (keys: readonly TileKey[]) => Promise<readonly DrawnTile[]>;
  /** The river index's segments (12 values each). */
  rivers?: RiverSegments | null;
  /**
   * Farmland at a direction; absent reads as everywhere. `planWorldTerraces` sets it to the
   * farmable biomes (furlongs.ts's `FIELD_BIOMES`) of the biome map.
   */
  farmland?: (d: Readonly<Vec3d>) => boolean;
  /** Tunnel mouths, wonders and the like. */
  avoid?: readonly TerraceAvoid[];
  /** Settlements per batch of tiles (memory: a batch's tiles are held at once). */
  batch?: number;
}

/** The plan's outcome. */
export interface TerracePlan {
  flights: TerraceFlight[];
  stats: {
    settlements: number;
    terraced: number;
    cells: number;
    flights: number;
    stone: number;
    tiles: number;
    ms: number;
    synthMs: number;
    /** Cells turned down, by reason. */
    rejected: Record<string, number>;
  };
}

/** An east and north tangent and the (north, east) local coordinates the stack's polygon reads. */
interface Frame {
  c: Vec3d;
  east: Vec3d;
  north: Vec3d;
}

function frameAt(c: Readonly<Vec3d>): Frame {
  const cc = new Vec3d(c.x, c.y, c.z).normalize();
  const { east, north } = localFrame(cc);
  return { c: cc, east, north };
}

/** The stack's polygon coordinates (along north, across east; m) of unit direction `p`. */
function toLocal(f: Frame, p: Readonly<Vec3d>, R: number): [number, number] {
  const dx = p.x - f.c.x;
  const dy = p.y - f.c.y;
  const dz = p.z - f.c.z;
  return [
    (dx * f.north.x + dy * f.north.y + dz * f.north.z) * R,
    (dx * f.east.x + dy * f.east.y + dz * f.east.z) * R,
  ];
}

function toDir(f: Frame, x: number, y: number, R: number, out = new Vec3d()): Vec3d {
  return out
    .copy(f.c)
    .addScaled(f.north, x / R)
    .addScaled(f.east, y / R)
    .normalize();
}

/** Clips a convex polygon (x, y pairs) to the half-plane a·x + b·y ≤ c. */
function clip(poly: number[], a: number, b: number, c: number): number[] {
  const out: number[] = [];
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const x0 = poly[2 * i]!;
    const y0 = poly[2 * i + 1]!;
    const j = (i + 1) % n;
    const x1 = poly[2 * j]!;
    const y1 = poly[2 * j + 1]!;
    const d0 = a * x0 + b * y0 - c;
    const d1 = a * x1 + b * y1 - c;
    if (d0 <= 0) out.push(x0, y0);
    if (d0 <= 0 !== d1 <= 0) {
      const t = d0 / (d0 - d1);
      out.push(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
    }
  }
  return out;
}

function area(poly: readonly number[]): number {
  let s = 0;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++)
    s += poly[2 * j]! * poly[2 * i + 1]! - poly[2 * i]! * poly[2 * j + 1]!;
  return Math.abs(s) / 2;
}

/** The signed distance (m, negative inside) of (x, y) from a convex polygon's edge. */
function polySd(poly: readonly number[], x: number, y: number): number {
  let best = Infinity;
  let inside = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[2 * i]!;
    const yi = poly[2 * i + 1]!;
    const xj = poly[2 * j]!;
    const yj = poly[2 * j + 1]!;
    const ex = xi - xj;
    const ey = yi - yj;
    const wx = x - xj;
    const wy = y - yj;
    const l2 = ex * ex + ey * ey;
    const t = l2 > 0 ? Math.min(1, Math.max(0, (wx * ex + wy * ey) / l2)) : 0;
    best = Math.min(best, Math.hypot(wx - t * ex, wy - t * ey));
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside ? -best : best;
}

/**
 * The polygon of field cell `cell` on the sphere, in the frame at its site's direction: the
 * bisectors of its site and the 124 round it, each a half-plane of the tangent plane.
 */
function cellPolygon(cell: readonly number[], fieldSeed: number, f: Frame, R: number): number[] {
  const s = fieldSite(cell, fieldSeed);
  // The tangent plane's point at local (x, y): f.c·R + x north + y east (m, planet-centered).
  const cx = f.c.x * R;
  const cy = f.c.y * R;
  const cz = f.c.z * R;
  const H = FIELD_CELL * 2;
  let poly = [-H, -H, H, -H, H, H, -H, H];
  const n = new Vec3d();
  for (let dz = -2; dz <= 2; dz++)
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        if (dx === 0 && dy === 0 && dz === 0) continue;
        fieldSite([cell[0]! + dx, cell[1]! + dy, cell[2]! + dz], fieldSeed, n);
        // Closer to s than to n: (p − m) · (n − s) ≤ 0, m their midpoint.
        const ddx = n.x - s.x;
        const ddy = n.y - s.y;
        const ddz = n.z - s.z;
        const mx = (n.x + s.x) / 2 - cx;
        const my = (n.y + s.y) / 2 - cy;
        const mz = (n.z + s.z) / 2 - cz;
        const a = ddx * f.north.x + ddy * f.north.y + ddz * f.north.z;
        const b = ddx * f.east.x + ddy * f.east.y + ddz * f.east.z;
        const c = mx * ddx + my * ddy + mz * ddz;
        poly = clip(poly, a, b, c);
        if (poly.length < 6) return [];
      }
  return poly;
}

function dist2Segment(
  px: number,
  py: number,
  pz: number,
  d: Float64Array,
  o: number,
): { d: number; t: number } {
  const ax = d[o]!;
  const ay = d[o + 1]!;
  const az = d[o + 2]!;
  const bx = d[o + 3]! - ax;
  const by = d[o + 4]! - ay;
  const bz = d[o + 5]! - az;
  const wx = px - ax;
  const wy = py - ay;
  const wz = pz - az;
  const l2 = bx * bx + by * by + bz * bz;
  const t = l2 > 0 ? Math.min(1, Math.max(0, (wx * bx + wy * by + wz * bz) / l2)) : 0;
  return { d: Math.hypot(wx - t * bx, wy - t * by, wz - t * bz), t };
}

/** Every terraced settlement's flights (WP-2.64b); none while `TERRACE_PLAN.enabled` is off. */
export async function planTerraces(i: TerraceInputs): Promise<TerracePlan> {
  const t0 = performance.now();
  const P = TERRACE_PLAN;
  const R = i.radius;
  const s = i.graph.settlements;
  const count = s.cells.length;
  const stats: TerracePlan['stats'] = {
    settlements: count,
    terraced: 0,
    cells: 0,
    flights: 0,
    stone: 0,
    tiles: 0,
    ms: 0,
    synthMs: 0,
    rejected: {},
  };
  const reject = (why: string) => (stats.rejected[why] = (stats.rejected[why] ?? 0) + 1);
  const flights: TerraceFlight[] = [];
  const terraced: number[] = [];
  for (let k = 0; k < count; k++) if (i.fields.system[k] === FieldSystem.Terraces) terraced.push(k);
  stats.terraced = terraced.length;
  if (!P.enabled || terraced.length === 0) {
    stats.ms = performance.now() - t0;
    return { flights, stats };
  }
  const dirOf = (k: number, out = new Vec3d()) =>
    out.set(s.points[k * 3]!, s.points[k * 3 + 1]!, s.points[k * 3 + 2]!);
  const reachOf = (k: number) =>
    s.population[k]! >= VILLAGE_MIN_POPULATION ? P.reach : P.hamletReach;
  // Every settlement's built-up ground, for the clearing (any system's).
  const towns: { d: Vec3d; r: number }[] = [];
  for (let k = 0; k < count; k++)
    towns.push({
      d: dirOf(k),
      r: builtUpRadius(s.population[k]!) + P.townClear + TERRACE.fade / 2,
    });
  const rivers = i.rivers ?? null;
  const RF = rivers?.fields ?? 12;
  // The river segments in cubes of RIVER_CUBE m by their ends and middle, read 3 × 3 × 3 round
  // a settlement (its cells reach under RIVER_CUBE).
  const cubes = new Map<string, number[]>();
  const cubeKey = (x: number, y: number, z: number) =>
    `${Math.floor((x * R) / RIVER_CUBE)},${Math.floor((y * R) / RIVER_CUBE)},${Math.floor((z * R) / RIVER_CUBE)}`;
  if (rivers)
    for (let q = 0; q < rivers.count; q++) {
      const o = q * RF;
      const d = rivers.data;
      for (const t of [0, 0.5, 1]) {
        const key = cubeKey(
          d[o]! + (d[o + 3]! - d[o]!) * t,
          d[o + 1]! + (d[o + 4]! - d[o + 1]!) * t,
          d[o + 2]! + (d[o + 5]! - d[o + 2]!) * t,
        );
        let l = cubes.get(key);
        if (!l) cubes.set(key, (l = []));
        if (l[l.length - 1] !== o) l.push(o);
      }
    }
  const riverBuckets = (p: Readonly<Vec3d>): number[] => {
    const seen = new Set<number>();
    const ix = Math.floor((p.x * R) / RIVER_CUBE);
    const iy = Math.floor((p.y * R) / RIVER_CUBE);
    const iz = Math.floor((p.z * R) / RIVER_CUBE);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (let c = -1; c <= 1; c++)
          for (const o of cubes.get(`${ix + a},${iy + b},${iz + c}`) ?? []) seen.add(o);
    return [...seen].sort((x, y) => x - y);
  };
  const claimed = new Set<string>();
  const noise = renderDetailNoise(i.seed);
  const batch = Math.max(1, i.batch ?? 12);
  const root = rng(i.seed, 'terraces');
  const scratch = new Vec3d();
  for (let b0 = 0; b0 < terraced.length; b0 += batch) {
    const group = terraced.slice(b0, b0 + batch);
    // The level-6 data tiles under the group's reach.
    const keys = new Map<string, TileKey>();
    for (const k of group) {
      const f = frameAt(dirOf(k));
      const r = reachOf(k) + FIELD_CELL * 1.5;
      const step = 2000;
      const m = Math.ceil(r / step);
      for (let a = -m; a <= m; a++)
        for (let c = -m; c <= m; c++) {
          const t = tileForDirection(toDir(f, (a * r) / m, (c * r) / m, R), PROFILE_GROUND_LEVEL);
          keys.set(tileKeyString(t), t);
        }
    }
    const list = [...keys.values()];
    const s0 = performance.now();
    const tiles = await i.synthesize(list);
    stats.synthMs += performance.now() - s0;
    stats.tiles += list.length;
    const heights = new Map<string, Float32Array>();
    const lakes = new Map<string, Float32Array>();
    const covers = new Map<string, Uint8Array>();
    list.forEach((key, j) => {
      heights.set(tileKeyString(key), tiles[j]!.height);
      if (tiles[j]!.lake) lakes.set(tileKeyString(key), tiles[j]!.lake!);
      if (tiles[j]!.cover) covers.set(tileKeyString(key), tiles[j]!.cover!);
    });
    const ground = drawnGroundSampler(heights, R, noise, []);
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    const size = TILE_TEXELS << PROFILE_GROUND_LEVEL;
    /** A lake drawn on the data texels round `d` (48 m). */
    const lakeAt = (d: Readonly<Vec3d>): boolean => {
      if (lakes.size === 0) return false;
      const t = tileForDirection(d, PROFILE_GROUND_LEVEL);
      const l = lakes.get(tileKeyString(t));
      if (!l) return false;
      directionToCubeFace(d, uv);
      const fx = Math.round(uv.u * size - t.x * TILE_TEXELS);
      const fy = Math.round(uv.v * size - t.y * TILE_TEXELS);
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++) {
          const x = Math.min(TILE_STRIDE - 1, Math.max(0, fx + a + TILE_BORDER));
          const y = Math.min(TILE_STRIDE - 1, Math.max(0, fy + b + TILE_BORDER));
          if (l[y * TILE_STRIDE + x]! > NO_LAKE_BELOW) return true;
        }
      return false;
    };
    /** Forest on the nearest data texel at `d` (the canopy's density over its threshold). */
    const forestAt = (d: Readonly<Vec3d>): boolean => {
      const t = tileForDirection(d, PROFILE_GROUND_LEVEL);
      const c = covers.get(tileKeyString(t));
      if (!c) return false;
      directionToCubeFace(d, uv);
      const x = Math.round(uv.u * size - t.x * TILE_TEXELS) + TILE_BORDER;
      const y = Math.round(uv.v * size - t.y * TILE_TEXELS) + TILE_BORDER;
      const cx = Math.min(TILE_STRIDE - 1, Math.max(0, x));
      const cy = Math.min(TILE_STRIDE - 1, Math.max(0, y));
      return coverForest(c[cy * TILE_STRIDE + cx]!) >= CANOPY_THRESHOLD;
    };
    for (const k of group) {
      const home = dirOf(k);
      const hf = frameAt(home);
      const reach = reachOf(k);
      const most = s.population[k]! >= VILLAGE_MIN_POPULATION ? P.flights : P.hamletFlights;
      // The cells round the settlement, nearest site first.
      const cells = new Map<string, { cell: [number, number, number]; dist: number }>();
      const g = 64;
      const m = Math.ceil(reach / g);
      for (let a = -m; a <= m; a++)
        for (let c = -m; c <= m; c++) {
          if (Math.hypot(a, c) * g > reach) continue;
          const p = toDir(hf, a * g, c * g, R, scratch);
          const v = voronoi(p.x * R, p.y * R, p.z * R, FIELD_CELL, i.fieldSeed ^ SEED_FIELD);
          const key = `${v.cell[0]},${v.cell[1]},${v.cell[2]}`;
          if (cells.has(key)) continue;
          const site = fieldSite(v.cell, i.fieldSeed).normalize();
          const dist = Math.acos(Math.min(1, site.dot(home))) * R;
          cells.set(key, { cell: v.cell, dist });
        }
      const order = [...cells.entries()]
        .filter(([, c]) => c.dist <= reach)
        .sort((x, y) => x[1].dist - y[1].dist);
      // The settlement's draws: a tread's spacing and the datum's phase.
      const draw = root.fork(String(k));
      const tread = P.tread[0] + (P.tread[1] - P.tread[0]) * draw.nextFloat();
      const phase = draw.nextFloat();
      const stone = i.fields.boundary[k] === BoundaryStyle.Wall;
      const mine: { center: Vec3d; poly: number[]; slope: number; steep: number }[] = [];
      // The rivers and the avoided places within reach of the settlement's cells.
      const far = reach + 2 * FIELD_CELL + 300;
      const riversNear: number[] = [];
      if (rivers)
        for (const o of riverBuckets(home)) {
          if (dist2Segment(home.x, home.y, home.z, rivers.data, o).d * R < far) riversNear.push(o);
        }
      const townsNear = towns.filter((t) => Math.acos(Math.min(1, t.d.dot(home))) * R < far + t.r);
      const avoidNear = (i.avoid ?? []).filter(
        (av) => Math.acos(Math.min(1, av.dir.dot(home))) * R < far + av.radius,
      );
      for (const [key, c] of order) {
        if (mine.length >= most) break;
        if (claimed.has(key)) {
          reject('claimed');
          continue;
        }
        stats.cells++;
        const site = fieldSite(c.cell, i.fieldSeed).normalize();
        const f = frameAt(site);
        // A farmable biome at the site and 90 m round it, as the furlongs ask.
        if (
          i.farmland &&
          !(
            [
              [0, 0],
              [90, 0],
              [-90, 0],
              [0, 90],
              [0, -90],
            ] as const
          ).every(([x, y]) => i.farmland!(toDir(f, x, y, R, scratch)))
        ) {
          reject('unfarmed');
          continue;
        }
        {
          // A first look: the slope over the probe's cross round the site.
          const e = P.probe;
          const gx =
            (ground.height(toDir(f, e, 0, R)) - ground.height(toDir(f, -e, 0, R))) / (2 * e);
          const gy =
            (ground.height(toDir(f, 0, e, R)) - ground.height(toDir(f, 0, -e, R))) / (2 * e);
          const g0 = Math.hypot(gx, gy);
          if (g0 < P.prefilter[0] || g0 > P.prefilter[1]) {
            reject(g0 < P.prefilter[0] ? 'gentle' : 'steep');
            continue;
          }
        }
        let poly = cellPolygon(c.cell, i.fieldSeed, f, R);
        // The built-up ground kept clear: a half-plane per settlement near, across the line from
        // its center to the site, at its clear radius.
        for (const t of townsNear) {
          const dd = Math.acos(Math.min(1, t.d.dot(site))) * R;
          if (dd > t.r + FIELD_CELL * 2) continue;
          const [tx, ty] = toLocal(f, t.d, R);
          const l = Math.hypot(tx, ty);
          if (l < 1e-6) {
            poly = [];
            break;
          }
          // In the frame at the site (the site at the origin), u toward the town: keep the
          // points at least r from it along u, p · u ≤ l − r.
          const ux = tx / l;
          const uy = ty / l;
          poly = clip(poly, ux, uy, l - t.r);
          if (poly.length < 6) break;
        }
        if (poly.length < 6 || area(poly) < P.minArea) {
          reject('town');
          continue;
        }
        // Samples over the cell and the fade beyond its edge.
        let xmin = Infinity;
        let xmax = -Infinity;
        let ymin = Infinity;
        let ymax = -Infinity;
        for (let q = 0; q < poly.length; q += 2) {
          xmin = Math.min(xmin, poly[q]!);
          xmax = Math.max(xmax, poly[q]!);
          ymin = Math.min(ymin, poly[q + 1]!);
          ymax = Math.max(ymax, poly[q + 1]!);
        }
        const pad = TERRACE.fade / 2 + 8;
        // The samples over the cell (`inside`) and over the fade beyond its edge (`band`).
        const inside: { x: number; y: number; h: number }[] = [];
        const band: Vec3d[] = [];
        let why = '';
        for (let x = xmin - pad; x <= xmax + pad && !why; x += P.sample)
          for (let y = ymin - pad; y <= ymax + pad && !why; y += P.sample) {
            const sd = polySd(poly, x, y);
            if (sd > pad) continue;
            const p = toDir(f, x, y, R);
            const h = ground.height(p);
            if (h < P.seaClear) why = 'sea';
            band.push(p);
            if (sd <= 0) inside.push({ x, y, h });
          }
        if (why) {
          reject(why);
          continue;
        }
        if (inside.length < 8) {
          reject('small');
          continue;
        }
        let wooded = 0;
        for (const q of inside) if (forestAt(toDir(f, q.x, q.y, R, scratch))) wooded++;
        if (wooded > P.forestShare * inside.length) {
          reject('forest');
          continue;
        }
        // The plane by least squares.
        let sx = 0;
        let sy = 0;
        let sh = 0;
        for (const q of inside) {
          sx += q.x;
          sy += q.y;
          sh += q.h;
        }
        const n = inside.length;
        const mx = sx / n;
        const my = sy / n;
        const mh = sh / n;
        let xx = 0;
        let xy = 0;
        let yy = 0;
        let xh = 0;
        let yh = 0;
        for (const q of inside) {
          const dx = q.x - mx;
          const dy = q.y - my;
          const dh = q.h - mh;
          xx += dx * dx;
          xy += dx * dy;
          yy += dy * dy;
          xh += dx * dh;
          yh += dy * dh;
        }
        const det = xx * yy - xy * xy;
        if (!(Math.abs(det) > 1e-9)) {
          reject('small');
          continue;
        }
        const gx = (xh * yy - yh * xy) / det;
        const gy = (yh * xx - xh * xy) / det;
        const slope = Math.hypot(gx, gy);
        if (slope < P.slope[0] || slope > P.slope[1]) {
          reject(slope < P.slope[0] ? 'gentle' : 'steep');
          continue;
        }
        // The samples' own slopes (one sample step either way).
        let ok = 0;
        const own: number[] = [];
        const e = P.sample;
        const q2 = new Vec3d();
        for (const q of inside) {
          const hx = ground.height(toDir(f, q.x + e, q.y, R, q2)) - q.h;
          const hy = ground.height(toDir(f, q.x, q.y + e, R, q2)) - q.h;
          const ls = Math.hypot(hx, hy) / e;
          if (ls >= P.local[0] && ls <= P.local[1]) {
            ok++;
            own.push(ls);
          }
        }
        // The steep share of its ground (`steepShare` of the samples' own slopes at or below).
        own.sort((a, b) => a - b);
        const steep = Math.max(
          slope,
          own[Math.min(own.length - 1, Math.floor(P.steepShare * own.length))] ?? slope,
        );
        if (ok < P.localShare * n) {
          reject('uneven');
          continue;
        }
        // What must stay untouched, within the fade beyond the edge: lakes, rivers, the avoided.
        const span = Math.hypot(xmax - xmin, ymax - ymin) / 2 + pad;
        const cellRivers = riversNear.filter((o) => {
          const { d } = dist2Segment(site.x, site.y, site.z, rivers!.data, o);
          return d * R < span + 200;
        });
        const cellAvoid = avoidNear.filter(
          (av) =>
            Math.acos(Math.min(1, av.dir.x * site.x + av.dir.y * site.y + av.dir.z * site.z)) * R <
            span + av.radius,
        );
        // A river's channel and its clearance kept beyond the fade, along its line every few
        // meters (exact to the step, against the polygon's own distance); the avoided likewise.
        const reachOut = TERRACE.fade / 2;
        for (const o of cellRivers) {
          const d = rivers!.data;
          const [ax, ay] = toLocal(f, new Vec3d(d[o]!, d[o + 1]!, d[o + 2]!), R);
          const [bx, by] = toLocal(f, new Vec3d(d[o + 3]!, d[o + 4]!, d[o + 5]!), R);
          const len = Math.hypot(bx - ax, by - ay);
          const steps = Math.max(1, Math.ceil(len / 4));
          for (let q = 0; q <= steps && !why; q++) {
            const t = q / steps;
            const w = d[o + 6]! + (d[o + 7]! - d[o + 6]!) * t;
            if (
              polySd(poly, ax + (bx - ax) * t, ay + (by - ay) * t) <
              w / 2 + P.riverClear + reachOut
            )
              why = 'river';
          }
          if (why) break;
        }
        for (const av of cellAvoid) {
          if (why) break;
          const [x, y] = toLocal(f, av.dir, R);
          if (polySd(poly, x, y) < av.radius + reachOut) why = 'avoid';
        }
        for (const p of band) {
          if (why) break;
          if (lakeAt(p)) why = 'lake';
        }
        if (why) {
          reject(why);
          continue;
        }
        claimed.add(key);
        mine.push({ center: site, poly, slope, steep });
      }
      if (mine.length === 0) continue;
      const slopes = mine.map((x) => x.slope).sort((a, b) => a - b);
      const median = slopes[Math.floor(slopes.length / 2)]!;
      const step = Math.min(P.rise[1], Math.max(P.rise[0], median * tread));
      for (const c of mine) {
        flights.push({
          center: c.center,
          ring: Float64Array.from(c.poly),
          z0: phase * step,
          step,
          riser: riserShare(c.slope, stone, step, c.steep),
          stone,
          settlement: k,
          slope: c.slope,
          steep: c.steep,
        });
        if (stone) stats.stone++;
      }
    }
  }
  stats.flights = flights.length;
  stats.ms = performance.now() - t0;
  return { flights, stats };
}

/** One line on the plan, for the console and the tools. */
export function terraceLine(p: TracePlanLike): string {
  const s = p.stats;
  const why = Object.entries(s.rejected)
    .map(([k, v]) => `${k} ${v}`)
    .join(', ');
  return (
    `Terraces: ${s.flights} flights (${s.stone} stone-faced) round ${new Set(p.flights.map((f) => f.settlement)).size} ` +
    `of ${s.terraced} terraced settlements, ${s.cells} cells tried (${why || 'none turned down'}), ` +
    `${s.tiles} data tiles in ${s.synthMs.toFixed(0)} ms, ${s.ms.toFixed(0)} ms in all`
  );
}
type TracePlanLike = Pick<TerracePlan, 'flights' | 'stats'>;

/** Kept clear round a tunnel's mouth (m) and, beyond its shaped radius, round a wonder. */
export const TERRACE_AVOID = { mouth: 200, wonder: 300 } as const;

/**
 * The places a world's flights keep out of: its tunnels' mouths (`apex`) and its sited wonders
 * (`dir`, the shaped `radius` where the kind has one).
 */
export function terraceAvoid(
  mouths: readonly { apex: Readonly<Vec3d> }[],
  wonders: readonly { dir: readonly [number, number, number]; radius?: number }[],
): TerraceAvoid[] {
  return [
    ...mouths.map((m) => ({ dir: m.apex, radius: TERRACE_AVOID.mouth })),
    ...wonders.map((w) => ({
      dir: new Vec3d(w.dir[0], w.dir[1], w.dir[2]),
      radius: (w.radius ?? 0) + TERRACE_AVOID.wonder,
    })),
  ];
}

/** A world's flights from its graph and coarse maps (the field systems computed here). */
export function planWorldTerraces(
  i: Omit<TerraceInputs, 'fields' | 'fieldSeed'> & { maps: FieldMaps },
): Promise<TerracePlan> {
  return planTerraces({
    ...i,
    fields: settlementFields(i.graph, i.maps, i.radius, i.seed),
    fieldSeed: canopySeed(i.seed),
    // The farmable biomes only: the graph's habitability falls with the slope, so the
    // furlongs' test (habitability over 0.3) would leave no hillside to terrace.
    farmland:
      i.farmland ??
      ((d) => FIELD_BIOMES.has(i.maps.biome[coarseCellOf(d, i.maps.resolution)] ?? 0)),
  });
}
