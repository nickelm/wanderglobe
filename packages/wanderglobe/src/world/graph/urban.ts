/**
 * Urban extents: a built-up polygon per settlement, grown from
 * its center.
 *
 * - **Area.** A disk of `builtUpRadius(population)` (about 3.2 km at 100,000
 *   people, the world view's built-up radius).
 * - **Growth.** A radial profile over URBAN_VERTICES directions: towns grow out
 *   along the roads that leave them (a lobe per road, wider for busier classes),
 *   plus a little seeded unevenness (three low harmonics). Growth slows uphill
 *   (1 / (1 + 3 × slope) at the rim) and stops short of the sea and lakes on the
 *   coarse grid. The profile is scaled to the disk's area before water cuts it.
 *
 * Draws from rng(seed, "urban"), six numbers per settlement in settlement order, so that
 * `regrowExtents` can grow again those of settlements that moved (`settlements/ashoreGraph.ts`).
 */
import * as exact from '../../core/exact';
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import { Vec3d } from '../../core/vec3d';
import { URBAN_VERTICES, VILLAGE_MIN_POPULATION } from './graph';
import type { RoadNetwork, SettlementList, UrbanExtents } from './graph';
import type { GraphContext } from './input';

/** The least built-up radius (m) of a village, town or city (D-142, WP-2.4). */
export const BUILT_UP_FLOOR = 200;

/**
 * Built-up radius (m) of a settlement (D-142, WP-2.4): 10 m × √population from 200 m
 * to 9 km for villages, towns and cities (a village of 100–1,000 people 200–316 m); a
 * hamlet's cluster within 50 m + 5 m × √population, at most 100 m.
 */
export function builtUpRadius(population: number): number {
  if (population < VILLAGE_MIN_POPULATION) return Math.min(100, 50 + 5 * Math.sqrt(population));
  return Math.min(9000, Math.max(BUILT_UP_FLOOR, 10 * Math.sqrt(population)));
}

/**
 * The reach (m) a settlement keeps hamlets out of, beyond the hamlets' clearance: 10 m ×
 * √population from 500 m, the built-up radius before WP-2.4, with which WP-2.3 measured
 * D-067's densities; kept so the graph's settlements stay where they were.
 */
export function placementRadius(population: number): number {
  return Math.min(9000, Math.max(500, 10 * Math.sqrt(population)));
}

/** Growth lobe strength along a road of each class, and its angular width (rad). */
const ROAD_LOBE = [0.5, 0.3];
const LOBE_WIDTH = 0.45;
/** Largest amplitude of the h-th harmonic of the unevenness is HARMONIC / h. */
const HARMONIC = 0.16;
/** Samples along each ray when checking for water. */
const RAY_STEPS = 6;

/** What the ground does to a polygon's growth; without it, open level land. */
interface Growth {
  /** The slope (rise over run) at a direction. */
  slope(q: Vec3d): number;
  /** Whether growth ends at a direction. */
  stops(q: Vec3d): boolean;
}

/** The roads that leave each settlement cell, as (index of a point on it, class). */
function leavingRoads(roads: RoadNetwork): Map<number, { to: number; cls: number }[]> {
  const leaving = new Map<number, { to: number; cls: number }[]>();
  for (let k = 0; k < roads.count; k++) {
    const o = roads.offsets[k]!;
    const e = roads.offsets[k + 1]! - 1;
    if (e <= o) continue;
    const step = Math.min(2, e - o);
    for (const [at, to] of [
      [roads.cells[o]!, o + step],
      [roads.cells[e]!, e - step],
    ] as const) {
      let l = leaving.get(at);
      if (!l) leaving.set(at, (l = []));
      l.push({ to, cls: roads.roadClass[k]! });
    }
  }
  return leaving;
}

export function urbanExtents(
  ctx: GraphContext,
  s: SettlementList,
  roads: RoadNetwork,
  seed: WorldSeed,
): UrbanExtents {
  const { grid, radius } = ctx;
  const label = ctx.labels.label;
  const n = s.cells.length;
  const K = URBAN_VERTICES;
  const out: UrbanExtents = { points: new Float64Array(n * K * 3), area: new Float32Array(n) };
  const growth = (i: number): Growth => ({
    slope: (q) => ctx.slope[grid.cellOfDirection(q)]!,
    stops: (q) => {
      const c = grid.cellOfDirection(q);
      return c !== s.cells[i]! && (label[c]! < 0 || ctx.lakeDepth[c]! > 0);
    },
  });
  grow(s, roads, radius, seed, growth, out);
  return out;
}

/**
 * Grows the polygons of the settlements `moved` again, in place, each round its new point with the
 * unevenness it had. They grow as on open, level land: the coarse grid knows neither the shore nor
 * the ground at their new places, and the settlements' planner cuts them at the drawn shore itself.
 */
export function regrowExtents(
  s: SettlementList,
  roads: RoadNetwork,
  radius: number,
  seed: WorldSeed,
  moved: ReadonlySet<number>,
  out: UrbanExtents,
): void {
  const open: Growth = { slope: () => 0, stops: () => false };
  grow(s, roads, radius, seed, (i) => (moved.has(i) ? open : null), out);
}

/** Grows the polygons of the settlements that `growth` gives the ground of, the others' draws made too. */
function grow(
  s: SettlementList,
  roads: RoadNetwork,
  radius: number,
  seed: WorldSeed,
  growth: (i: number) => Growth | null,
  out: UrbanExtents,
): void {
  const r = rng(seed, 'urban');
  const n = s.cells.length;
  const K = URBAN_VERTICES;
  const leaving = leavingRoads(roads);
  const p = new Vec3d();
  const east = new Vec3d();
  const north = new Vec3d();
  const q = new Vec3d();
  const prof = new Float64Array(K);
  const limit = new Float64Array(K);
  for (let i = 0; i < n; i++) {
    const cell = s.cells[i]!;
    p.set(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!);
    east.set(0, 1, 0).cross(p);
    if (east.length() < 1e-9) east.set(1, 0, 0);
    east.normalize();
    north.copy(p).cross(east);
    const harmonics = [1, 2, 3].map((h) => ({
      h,
      a: (r.nextFloat() * HARMONIC) / h,
      phi: r.nextFloat() * 2 * Math.PI,
    }));
    const ground = growth(i);
    if (!ground) continue;
    const dirs = (leaving.get(cell) ?? []).map(({ to, cls }) => {
      const dx = roads.points[to * 3]! - p.x;
      const dy = roads.points[to * 3 + 1]! - p.y;
      const dz = roads.points[to * 3 + 2]! - p.z;
      return {
        theta: exact.atan2(
          dx * north.x + dy * north.y + dz * north.z,
          dx * east.x + dy * east.y + dz * east.z,
        ),
        w: ROAD_LOBE[cls] ?? 0.3,
      };
    });
    const r0 = builtUpRadius(s.population[i]!);
    let area = 0;
    for (let k = 0; k < K; k++) {
      const theta = (k / K) * 2 * Math.PI;
      let f = 1;
      for (const d of dirs) {
        const dt = exact.atan2(exact.sin(theta - d.theta), exact.cos(theta - d.theta));
        f += d.w * exact.exp(-exact.pow(dt / LOBE_WIDTH, 2));
      }
      for (const h of harmonics) f += h.a * exact.cos(h.h * theta + h.phi);
      // Slower growth uphill, measured at the rim.
      const ux = exact.cos(theta);
      const uy = exact.sin(theta);
      const at = (d: number) =>
        q
          .copy(p)
          .addScaled(east, (ux * d) / radius)
          .addScaled(north, (uy * d) / radius)
          .normalize();
      f /= 1 + 3 * ground.slope(at(r0 * f));
      prof[k] = Math.max(0.35, f) * r0;
      // Water within reach stops growth short of it.
      limit[k] = Infinity;
      const reach = 2.5 * r0;
      for (let j = 1; j <= RAY_STEPS; j++) {
        const d = (reach * j) / RAY_STEPS;
        if (ground.stops(at(d))) {
          limit[k] = Math.max(0.3 * r0, d - reach / RAY_STEPS);
          break;
        }
      }
    }
    // Scale to the disk's area, then cut at the water.
    let raw = 0;
    for (let k = 0; k < K; k++) raw += prof[k]! * prof[(k + 1) % K]!;
    raw *= 0.5 * exact.sin((2 * Math.PI) / K);
    const scale = Math.sqrt((Math.PI * r0 * r0) / Math.max(raw, 1e-9));
    for (let k = 0; k < K; k++) prof[k] = Math.min(prof[k]! * scale, limit[k]!);
    for (let k = 0; k < K; k++) {
      const theta = (k / K) * 2 * Math.PI;
      const d = prof[k]! / radius;
      q.copy(p)
        .addScaled(east, exact.cos(theta) * d)
        .addScaled(north, exact.sin(theta) * d)
        .normalize();
      out.points.set([q.x, q.y, q.z], (i * K + k) * 3);
      area += prof[k]! * prof[(k + 1) % K]!;
    }
    out.area[i] = area * 0.5 * exact.sin((2 * Math.PI) / K);
  }
}
