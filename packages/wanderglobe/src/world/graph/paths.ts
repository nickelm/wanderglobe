/**
 * Footpaths and game trails (WP-2.6, D-066, D-581): the two smallest route
 * classes, grown as topology like the tracks — which links exist, between which
 * points — for the fine routing to align when the player comes near (D-069)
 * and the map's closest band to draw. No randomness at all: every rule and
 * every tie-break is by index, so the same graph gives the same paths.
 *
 * - **Footpaths** grow outward from the settlements (P-016, section 1):
 *   Gabriel pairs of any two settlements within `footReach` — hamlets and the
 *   smaller villages mostly, which cluster at one per 30–60 km² of habitable
 *   land (D-067) — plus a link from each settlement off the road network to
 *   the nearest point of the roads or the tracks (its own tracks excepted),
 *   plus a spur to the streamside mill site of every settlement whose plan
 *   would place a mill (D-581: the plan's rule — a river in the extent — read
 *   from the extent's area, so the spur and the plan's mill agree to within
 *   the coarse cell; the fine routing trims the spur at the stream it meets).
 *   A pair a road or a track already serves carries no path, and no link
 *   crosses the sea, a lake or another landmass (the tracks' rule).
 * - **Trails** grow from water toward the ridges (P-016, section 1): a
 *   spanning forest rooted on the drainage divides — the cells no cell drains
 *   into — with the water, the confluences of the headwater streams and the
 *   shores of lakes, as its terminals. Every divide cell is a root (the
 *   coarse cell, ~6 km at the 500 km radius, is the floor of every spacing
 *   here; the terminals bound the network), and each terminal joins the
 *   rooted cell it reaches cheapest within `trailLinkMax` — a root, or a
 *   terminal already joined — the globally cheapest edge first, so a trail
 *   climbs from its water to the divide above it and a remoter water chains
 *   onto an earlier branch's trunk: dendritic, like a drainage network
 *   turned inside out. Trails keep `trailSettlement` m from every settlement,
 *   and the divides above the tree line (alpine land and ice) carry no roots
 *   (P-016: trails fade there).
 *
 * The destinations that do not exist yet — springs, shrines, farmsteads, dens,
 * landmark trees and views — are phase 3's, as director controls (D-581).
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import type { CubeGrid } from '../../core/cubeGrid';
import { Biome } from '../biomes';
import { RIVER_TUNING } from '../rivers';
import { BRIDGE_MIN_DISCHARGE } from './movement';
import type { GraphContext } from './input';
import { CapWalker } from './input';
import { PointIndex } from './pointIndex';
import type { MillSites, PathNetwork, RoadNetwork, SettlementList, UrbanExtents } from './graph';
import { PathClass } from './graph';
import { CITY_MIN_POPULATION, hamletStart, roadStart } from './graph';

/** Every figure a tuning value chosen for look and feel (P-016, section 1). */
export const PATH_TUNING = {
  /** Longest footpath between neighbors (m): a Gabriel graph's reach. */
  footReach: 3000,
  /** Longest footpath from a settlement to the road network (m). */
  laneReach: 3000,
  /** A neighbor pair this close to a road or a track is already served (m). */
  laneSkip: 150,
  /** A mill spur reaches this multiple of its settlement's urban extent radius. */
  millReach: 1.15,
  /**
   * Longest single trail link (m): about two coarse cells, the climb from a
   * stream up to the divide above it. The fine routing that walks the link
   * later holds the trail to the ground; this is the topology's reach, and
   * P-016's fade from water binds the capillaries the zone tier adds.
   */
  trailLinkMax: 13_000,
  /** Trails keep this far from every settlement (m). */
  trailSettlement: 1500,
} as const;

/** Biomes whose divides carry no trail roots: the tree line and the ice. */
const TRAIL_BARREN: readonly Biome[] = [Biome.IceSheet, Biome.Alpine];

/** Chord (rad) of a surface distance `m` on a planet of `radius` m. */
const chord = (m: number, radius: number) => m / radius;

/** Whether the straight link `a` to `b` (unit directions) stays on one landmass
 * and crosses neither sea nor lake: sampled like the tracks' links are. */
const DRY_SAMPLE = new Vec3d();
function dryLink(
  grid: CubeGrid,
  radius: number,
  label: Int32Array,
  lakeDepth: Float32Array,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  sample: number,
): boolean {
  const v = DRY_SAMPLE;
  const len = exact.hypot(bx - ax, by - ay, bz - az) * radius;
  const steps = Math.max(1, Math.ceil(len / sample));
  let own = -2;
  let last = -1;
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const c = grid.cellOfDirection(
      v.set(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t),
    );
    if (c < 0 || label[c]! < 0 || lakeDepth[c]! > 0) return false;
    if (own === -2) own = label[c]!;
    if (label[c]! !== own) return false;
    if (last === c) continue;
    last = c;
  }
  return true;
}

export interface PathBuild {
  paths: PathNetwork;
  mills: MillSites;
}

/** The path network and the mill sites, from the coarse pass's facts. */
export function buildPaths(
  ctx: GraphContext,
  s: SettlementList,
  roads: RoadNetwork,
  tracks: RoadNetwork,
  cost: Float32Array,
  urban: UrbanExtents,
): PathBuild {
  const { grid, radius } = ctx;
  const label = ctx.labels.label;
  const v = new Vec3d();
  const reach = chord(PATH_TUNING.footReach, radius);

  // Ends and points of the drawn and tracked network, for the links that
  // leave it and the pairs it already serves.
  const netPoints = new PointIndex(Math.max(1e-3, reach));
  /** Per network point: (net 0 roads, 1 tracks) × count + polyline. */
  const netLine: number[] = [];
  const addNet = (net: RoadNetwork, code: number) => {
    for (let k = 0; k < net.count; k++) {
      const p0 = net.offsets[k]!;
      const p1 = net.offsets[k + 1]!;
      // Straight two-point polylines (tracks) need a middle sample too.
      for (let p = p0; p < p1; p++) {
        netPoints.add(net.points[p * 3]!, net.points[p * 3 + 1]!, net.points[p * 3 + 2]!);
        netLine.push(code + k);
      }
    }
  };
  addNet(roads, 0);
  addNet(tracks, roads.count);

  // The links, as flat point pairs. A pair of points lands once per class: a
  // lane can end at the very streamside cell a mill spur reaches, or at the
  // very settlement a neighbor link already joins (a track's end), and the
  // same segment twice is no new path.
  const pts: number[] = [];
  const cls: number[] = [];
  const seen = new Set<string>();
  const add = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    kind: number,
  ) => {
    const ka = `${ax},${ay},${az}`;
    const kb = `${bx},${by},${bz}`;
    const pair = ka < kb ? `${kind}:${ka}|${kb}` : `${kind}:${kb}|${ka}`;
    if (seen.has(pair)) return;
    seen.add(pair);
    pts.push(ax, ay, az, bx, by, bz);
    cls.push(kind);
  };

  // 1. Footpath neighbor links: Gabriel pairs of settlements, minus the pairs
  // a road or a track already serves.
  const settle = new PointIndex(Math.max(1e-3, reach));
  for (let i = 0; i < s.cells.length; i++)
    settle.add(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!);
  const laneNear = new PointIndex(1e-3);
  const laneChord = chord(PATH_TUNING.laneSkip, radius);
  /** Whether any road or track point lies within `laneSkip` of the a-b line. */
  const served = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    const len = exact.hypot(bx - ax, by - ay, bz - az) * radius;
    const steps = Math.max(1, Math.ceil(len / 200));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      if (
        laneNear.near(
          ax + (bx - ax) * t,
          ay + (by - ay) * t,
          az + (bz - az) * t,
          laneChord,
          () => true,
        )
      )
        return true;
    }
    return false;
  };
  for (let i = 0; i < netPoints.size; i++)
    laneNear.add(netPoints.xyz[i * 3]!, netPoints.xyz[i * 3 + 1]!, netPoints.xyz[i * 3 + 2]!);
  /** Polylines whose two ends are the settlements `a` and `b` (by cell). */
  const direct = (net: RoadNetwork, a: number, b: number) => {
    for (let k = 0; k < net.count; k++) {
      const o = net.offsets[k]!;
      const e = net.offsets[k + 1]! - 1;
      if (e <= o) continue;
      const ca = net.cells[o]!;
      const ce = net.cells[e]!;
      if ((ca === a && ce === b) || (ca === b && ce === a)) return true;
    }
    return false;
  };
  const mid = new Vec3d();
  for (let a = 0; a < s.cells.length; a++) {
    const ax = s.points[a * 3]!;
    const ay = s.points[a * 3 + 1]!;
    const az = s.points[a * 3 + 2]!;
    settle.near(ax, ay, az, reach, (b, c2) => {
      if (b <= a || c2 > reach * reach) return;
      const bx = s.points[b * 3]!;
      const by = s.points[b * 3 + 1]!;
      const bz = s.points[b * 3 + 2]!;
      const l = Math.sqrt(c2);
      // Gabriel: no third settlement inside the disc on ab as diameter.
      mid.set(ax + bx, ay + by, az + bz);
      const m = 1 / mid.length();
      if (settle.near(mid.x * m, mid.y * m, mid.z * m, 0.5 * l + 1e-12, (c) => c !== a && c !== b))
        return;
      // One landmass, and no sea or lake to cross (the tracks' rule).
      if (!dryLink(grid, radius, label, ctx.lakeDepth, ax, ay, az, bx, by, bz, 400)) return;
      if (direct(roads, s.cells[a]!, s.cells[b]!)) return;
      if (direct(tracks, s.cells[a]!, s.cells[b]!)) return;
      if (served(ax, ay, az, bx, by, bz)) return;
      add(ax, ay, az, bx, by, bz, PathClass.Footpath);
    });
  }

  // 2. Lane links: each settlement off the road network to the nearest point of
  // the roads or the tracks, its own tracks' points excepted.
  const offRoad = roadStart(s);
  // The tracks having settlement `i` as an end: their polylines are its own.
  const ownTracks = new Map<number, Set<number>>();
  for (let k = 0; k < tracks.count; k++) {
    const o = tracks.offsets[k]!;
    const e = tracks.offsets[k + 1]! - 1;
    for (const p of [o, e] as const) {
      const dx = tracks.points[p * 3]!;
      const dy = tracks.points[p * 3 + 1]!;
      const dz = tracks.points[p * 3 + 2]!;
      for (let i = offRoad; i < s.cells.length; i++) {
        const d = dx * s.points[i * 3]! + dy * s.points[i * 3 + 1]! + dz * s.points[i * 3 + 2]!;
        if (d > 1 - 1e-12) {
          let l = ownTracks.get(i);
          if (!l) ownTracks.set(i, (l = new Set()));
          l.add(k);
        }
      }
    }
  }
  for (let i = offRoad; i < s.cells.length; i++) {
    const px = s.points[i * 3]!;
    const py = s.points[i * 3 + 1]!;
    const pz = s.points[i * 3 + 2]!;
    const own = ownTracks.get(i);
    let best = -1;
    let best2 = Infinity;
    netPoints.near(px, py, pz, chord(PATH_TUNING.laneReach, radius), (q, c2) => {
      const line = netLine[q]!;
      if (line >= roads.count && own?.has(line - roads.count)) return;
      if (c2 >= best2) return;
      const qx = netPoints.xyz[q * 3]!;
      const qy = netPoints.xyz[q * 3 + 1]!;
      const qz = netPoints.xyz[q * 3 + 2]!;
      // One landmass, and no sea or lake to cross (the tracks' rule).
      if (!dryLink(grid, radius, label, ctx.lakeDepth, px, py, pz, qx, qy, qz, 400)) return;
      best2 = c2;
      best = q;
    });
    if (best < 0) continue;
    add(
      px,
      py,
      pz,
      netPoints.xyz[best * 3]!,
      netPoints.xyz[best * 3 + 1]!,
      netPoints.xyz[best * 3 + 2]!,
      PathClass.Footpath,
    );
  }

  // 3. Mill spurs: one per settlement on a stream (two for a city), to the
  // nearest river cell within its urban extent's reach.
  const walker = new CapWalker(grid);
  const mills: number[] = [];
  const millSettlement: number[] = [];
  const last = hamletStart(s);
  for (let i = 0; i < last; i++) {
    const reachM = PATH_TUNING.millReach * Math.sqrt(urban.area[i]! / Math.PI);
    if (!(reachM > 0)) continue;
    let first = -1;
    let second = -1;
    let d1 = Infinity;
    let d2 = Infinity;
    const px = s.points[i * 3]!;
    const py = s.points[i * 3 + 1]!;
    const pz = s.points[i * 3 + 2]!;
    walker.walk(s.cells[i]!, reachM / radius, (c) => {
      if (ctx.discharge[c]! < BRIDGE_MIN_DISCHARGE) return;
      const g = grid.centers;
      const cx = g[c * 3]!;
      const cy = g[c * 3 + 1]!;
      const cz = g[c * 3 + 2]!;
      const dx = px - cx;
      const dy = py - cy;
      const dz = pz - cz;
      const d2c = (dx * dx + dy * dy + dz * dz) * radius * radius;
      if (d2c >= d2) return;
      // The spur crosses no sea or lake (the tracks' rule).
      if (!dryLink(grid, radius, label, ctx.lakeDepth, px, py, pz, cx, cy, cz, 400)) return;
      if (d2c < d1) {
        d2 = d1;
        second = first;
        d1 = d2c;
        first = c;
      } else {
        d2 = d2c;
        second = c;
      }
    });
    const two = s.population[i]! >= CITY_MIN_POPULATION;
    for (const c of two ? [first, second] : [first]) {
      if (c < 0) continue;
      const g = grid.centers;
      mills.push(g[c * 3]!, g[c * 3 + 1]!, g[c * 3 + 2]!);
      millSettlement.push(i);
      // The site keeps its record even where another rule already drew the
      // segment (a lane ending at the same streamside point): the link that
      // reaches it is already there.
      add(px, py, pz, g[c * 3]!, g[c * 3 + 1]!, g[c * 3 + 2]!, PathClass.Footpath);
    }
  }

  // 4. Trails: a spanning forest rooted on the divides, its terminals at the
  // water. Every divide cell is a root — the coarse cell, ~6 km at the 500 km
  // radius, is the floor of every spacing, and the terminals bound the
  // network — and the terminals are the confluences of the headwater streams
  // and the lake shores. Multi-source Prim below joins the forest.
  const donors = new Int32Array(grid.cellCount);
  for (let c = 0; c < grid.cellCount; c++) {
    const r = ctx.receiver[c]!;
    if (r >= 0) donors[r]!++;
  }
  const settleChord = chord(PATH_TUNING.trailSettlement, radius);
  const nearSettlement = (c: number) => {
    const g = grid.centers;
    return settle.near(g[c * 3]!, g[c * 3 + 1]!, g[c * 3 + 2]!, settleChord, () => true);
  };
  const barren = new Set<number>(TRAIL_BARREN);
  const root = new Uint8Array(grid.cellCount);
  for (let c = 0; c < grid.cellCount; c++) {
    if (donors[c]! > 0 || label[c]! < 0 || barren.has(ctx.biome[c]!) || nearSettlement(c)) continue;
    root[c] = 1;
  }
  const cap = chord(PATH_TUNING.trailLinkMax, radius);
  const seeds = new PointIndex(Math.max(1e-3, cap));
  const seedCell: number[] = [];
  for (let c = 0; c < grid.cellCount; c++) {
    if (root[c]! || label[c]! < 0 || barren.has(ctx.biome[c]!) || nearSettlement(c)) continue;
    // A confluence of headwater streams, or a lake shore: the water a trail
    // grows from. The stream floor is the headwater discharge, so the smaller
    // streams count.
    const confluence = ctx.discharge[c]! >= RIVER_TUNING.headwaterDischarge && donors[c]! >= 2;
    if (!confluence) {
      let shore = false;
      for (let k = 0; k < 8 && !shore; k++) {
        const nb = grid.neighbors8[c * 8 + k]!;
        shore = nb >= 0 && ctx.lakeDepth[nb]! > 0;
      }
      if (!shore) continue;
    }
    const g = grid.centers;
    seeds.add(g[c * 3]!, g[c * 3 + 1]!, g[c * 3 + 2]!);
    seedCell.push(c);
  }
  const g3 = grid.centers;
  const n = seedCell.length;
  const done = new Uint8Array(n);
  const bestCost = new Float64Array(n).fill(Infinity);
  const bestFrom = new Int32Array(n).fill(-1);
  /** Relax the terminal `q` against the joined cell `a` (unit directions). */
  const relax = (q: number, ax: number, ay: number, az: number, a: number) => {
    const b = seedCell[q]!;
    const bx = g3[b * 3]!;
    const by = g3[b * 3 + 1]!;
    const bz = g3[b * 3 + 2]!;
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const c = Math.sqrt(dx * dx + dy * dy + dz * dz) * radius * 0.5 * (cost[a]! + cost[b]!);
    if (c >= bestCost[q]!) return;
    if (!dryLink(grid, radius, label, ctx.lakeDepth, ax, ay, az, bx, by, bz, 800)) return;
    bestCost[q] = c;
    bestFrom[q] = a;
  };
  // Every terminal against the roots within its cap.
  for (let c = 0; c < grid.cellCount; c++) {
    if (!root[c]!) continue;
    const rx = g3[c * 3]!;
    const ry = g3[c * 3 + 1]!;
    const rz = g3[c * 3 + 2]!;
    seeds.near(rx, ry, rz, cap, (q) => relax(q, rx, ry, rz, c));
  }
  // Prim: the globally cheapest pending edge joins, and the new terminal
  // relaxes its neighbors. A terminal nothing dry reaches keeps no trail.
  for (;;) {
    let pick = -1;
    for (let q = 0; q < n; q++) {
      if (done[q] || bestFrom[q]! < 0) continue;
      if (pick < 0 || bestCost[q]! < bestCost[pick]!) pick = q;
    }
    if (pick < 0) break;
    done[pick] = 1;
    const to = seedCell[pick]!;
    const from = bestFrom[pick]!;
    add(
      g3[from * 3]!,
      g3[from * 3 + 1]!,
      g3[from * 3 + 2]!,
      g3[to * 3]!,
      g3[to * 3 + 1]!,
      g3[to * 3 + 2]!,
      PathClass.Trail,
    );
    const tx = g3[to * 3]!;
    const ty = g3[to * 3 + 1]!;
    const tz = g3[to * 3 + 2]!;
    seeds.near(tx, ty, tz, cap, (q) => {
      if (done[q]) return;
      relax(q, tx, ty, tz, to);
    });
  }

  // Assemble the network.
  const count = cls.length;
  const offsets = new Uint32Array(count + 1);
  const points = Float64Array.from(pts);
  const cells = new Int32Array(count * 2);
  for (let k = 0; k < count; k++) {
    offsets[k + 1] = (k + 1) * 2;
    v.set(points[k * 6]!, points[k * 6 + 1]!, points[k * 6 + 2]!);
    cells[k * 2] = grid.cellOfDirection(v);
    v.set(points[k * 6 + 3]!, points[k * 6 + 4]!, points[k * 6 + 5]!);
    cells[k * 2 + 1] = grid.cellOfDirection(v);
  }
  return {
    paths: { count, offsets, cells, points, pathClass: Uint8Array.from(cls) },
    mills: {
      count: millSettlement.length,
      points: Float64Array.from(mills),
      settlement: Int32Array.from(millSettlement),
    },
  };
}
