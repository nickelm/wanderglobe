/**
 * Settlements at pre-industrial scale (D-067): cities above 10,000 people,
 * towns of 1,000–10,000, villages of 100–1,000 and hamlets under 100.
 *
 * - **Habitability** per land cell: biome fertility × lowland × flatness ×
 *   (1 + water access), where water access rewards river cells, confluences,
 *   coasts, lake shores and port sites.
 * - **Counts** per kind from the habitability-weighted land
 *   (SETTLEMENT_TUNING): towns and cities one per `marketArea` of it, of which
 *   one per `cityArea` are cities; villages one per `villageArea`; hamlets one
 *   per `hamletArea`. Densities, not quotas: a world with more good land has
 *   more of each.
 * - **Placement**, kind by kind, largest first, each by weighted sampling
 *   without replacement (Efraimidis–Spirakis keys u^(1/w), one draw per
 *   candidate in candidate order) under its spacing:
 *   - towns and cities on coarse-cell centers: first every port site with no
 *     town within PORT_TOWN_REACH, then the best keys, `marketSpacing` apart;
 *   - villages on coarse-cell centers, `villageSpacing` from every town and
 *     village, so the roads between them run from cell to cell;
 *   - hamlets on a finer lattice, `hamletLattice` per coarse cell edge, each
 *     jittered within its lattice cell (coastal cells keep their center),
 *     `hamletSpacing` apart and `hamletClearance` beyond each larger
 *     settlement's built-up radius; a hamlet with no village, town or city
 *     within `parishReach` over its own land is a village instead (off the cell
 *     centers, ranked below the others and under ROAD_MIN_POPULATION), so every
 *     hamlet has its parish and thinly settled land its villages.
 * - **Population** by rank within each kind, over a ranking key of
 *   habitability × lognormal noise: towns and cities by rank-size, the largest
 *   city about 10,000 × (cities + ½)^a people with the exponent a set so that
 *   the last town has about 1,200; villages spread evenly in log from 950 to 110
 *   people, hamlets from 90 to 12.
 *
 * The list is ordered by population, largest first, so by kind (graph.ts);
 * names come from the naming stage (names/). Draws from the
 * forks "markets", "villages", "hamlets" and "rank" of rng(seed, "settlements")
 * only.
 */
import * as exact from '../../core/exact';
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import { Vec3d } from '../../core/vec3d';
import { Biome } from '../biomes';
import { cubeFaceUvToDirection } from '../../core/coords';
import type { CubeFace } from '../../core/coords';
import {
  CITY_MIN_POPULATION,
  ROAD_MIN_POPULATION,
  SETTLEMENT_COAST,
  SETTLEMENT_PORT,
  SETTLEMENT_RIVER,
  TOWN_MIN_POPULATION,
  VILLAGE_MIN_POPULATION,
} from './graph';
import type { LandNode, SettlementList } from './graph';
import { CROSSING_TUNING } from './crossings';
import { CapWalker, smoothstep } from './input';
import { placementRadius } from './urban';
import { PointIndex } from './pointIndex';
import type { GraphContext } from './input';
import { givenCells, NO_STYLE } from './given';
import type { WorldGiven } from './given';
import { STYLE_NAMES } from '../settlements/types';

/**
 * Densities and spacings of the kinds (D-067, P-016 section 2). Areas are
 * habitability-weighted land (m²): a world of 500 km radius has about
 * 130,000–150,000 km² of it, so these give about 6 cities, 60 towns, 2,200
 * villages and 11,000 hamlets.
 */
export const SETTLEMENT_TUNING = {
  /** Weighted land per city. */
  cityArea: 23_000e6,
  /** Weighted land per town or city. */
  marketArea: 2_100e6,
  villageArea: 110e6,
  hamletArea: 12.5e6,
  /** Least distance between towns and cities (m). */
  marketSpacing: 20e3,
  /** Least distance between villages, and from a village to a town (m). */
  villageSpacing: 7e3,
  /** Least distance between hamlets (m). */
  hamletSpacing: 2e3,
  /** A hamlet keeps this far (m) beyond a larger settlement's built-up radius. */
  hamletClearance: 2e3,
  /** Hamlet candidates per coarse-cell edge. */
  hamletLattice: 3,
  /**
   * A hamlet placed farther than this (m) from every village, town and city becomes a
   * village itself: every hamlet lies within a walk of a village (its parish).
   */
  parishReach: 12e3,
  /** Caps per kind, for planets far larger than the default. */
  maxMarkets: 1_000,
  maxVillages: 30_000,
  maxHamlets: 150_000,
};
/** A port site with no town or city this close gets a port town (m). */
const PORT_TOWN_REACH = 25e3;
/** Population (people) of the last town and the rank-size ends of villages and hamlets. */
const LAST_TOWN = 1_200;
const VILLAGE_RANGE = [950, 110] as const;
/** Of the villages the engine adds where a given world has none within reach. */
const OUTLYING_RANGE = [300, 110] as const;
const HAMLET_RANGE = [90, 12] as const;
/** Rivers with at least this discharge (m³/s) count as water access. */
const RIVER_DISCHARGE = 20;

const FERTILITY: Partial<Record<number, number>> = {
  [Biome.TemperateGrassland]: 1,
  [Biome.TemperateForest]: 0.9,
  [Biome.TropicalSeasonalForest]: 0.8,
  [Biome.Savanna]: 0.7,
  [Biome.TemperateRainforest]: 0.6,
  [Biome.Shrubland]: 0.5,
  [Biome.TropicalRainforest]: 0.4,
  [Biome.Taiga]: 0.35,
  [Biome.ColdDesert]: 0.15,
  [Biome.HotDesert]: 0.12,
  [Biome.Tundra]: 0.08,
  [Biome.Alpine]: 0.03,
  //
  [Biome.CloudForest]: 0.2,
  [Biome.Mangrove]: 0.15,
  [Biome.RockyDesert]: 0.08,
  [Biome.RedRockDesert]: 0.08,
  [Biome.FogDesert]: 0.1,
  [Biome.Moorland]: 0.2,
  [Biome.Wetland]: 0.15,
};

/** Habitability 0..1 per cell (0 at sea, on lakes and ice). */
export function habitability(ctx: GraphContext, portCells: ReadonlySet<number>): Float32Array {
  const { grid, height, biome, slope, discharge, lakeDepth, reliefScale } = ctx;
  const label = ctx.labels.label;
  const out = new Float32Array(grid.cellCount);
  for (let c = 0; c < grid.cellCount; c++) {
    if (label[c]! < 0 || lakeDepth[c]! > 0) continue;
    const fertility = FERTILITY[biome[c]!] ?? 0;
    if (fertility <= 0) continue;
    const ref = height[c]! / reliefScale;
    const lowland = 1 - 0.8 * smoothstep(300, 2500, ref);
    const flat = 1 - 0.7 * smoothstep(0.02, 0.12, slope[c]!);
    let water = 0;
    const q = discharge[c]!;
    if (q >= RIVER_DISCHARGE) water += 0.3 + 0.3 * smoothstep(20, 2000, q);
    let donors = 0;
    let coast = false;
    let lake = false;
    for (let k = 0; k < 8; k++) {
      const nb = grid.neighbors8[c * 8 + k]!;
      if (nb < 0) continue;
      if (ctx.receiver[nb] === c && discharge[nb]! >= RIVER_DISCHARGE) donors++;
      if (label[nb]! < 0) coast = true;
      else if (lakeDepth[nb]! > 0) lake = true;
    }
    if (donors >= 2) water += 0.4;
    if (coast) water += 0.35;
    if (lake) water += 0.2;
    if (portCells.has(c)) water += 0.5;
    // A good river crossing draws a town.
    if (ctx.crossingNear) water += CROSSING_TUNING.pull * ctx.crossingNear[c]!;
    out[c] = Math.min(1, (fertility * lowland * flat * (1 + water)) / 2);
  }
  return out;
}

/** Efraimidis–Spirakis keys, best first: one draw per candidate in order; weights under 0.02 drop. */
function sampleOrder(weights: ArrayLike<number>, draw: () => number): number[] {
  const keyed: { i: number; key: number }[] = [];
  for (let i = 0; i < weights.length; i++) {
    const u = draw();
    const w = weights[i]!;
    if (w < 0.02) continue;
    keyed.push({ i, key: exact.log(Math.max(u, 1e-300)) / w });
  }
  keyed.sort((a, b) => b.key - a.key || a.i - b.i);
  return keyed.map((k) => k.i);
}

/** A standard normal deviate (Box–Muller) from two draws. */
function normal(draw: () => number): number {
  const u1 = Math.max(draw(), 1e-12);
  const u2 = draw();
  return Math.sqrt(-2 * exact.log(u1)) * exact.cos(2 * Math.PI * u2);
}

/** Order of `keys`, largest first (ties by index). */
function rankOrder(keys: readonly number[]): number[] {
  return keys.map((_, i) => i).sort((a, b) => keys[b]! - keys[a]! || a - b);
}

/**
 * The culture of every entry, the given ones' own and the nearest given settlement's for the
 * hamlets round them, how each builds, and the pack of those that name one.
 */
function cultureOf(
  entries: readonly [number, ArrayLike<number>, number, number, boolean][],
  order: readonly number[],
  { settlements, cultures = [] }: WorldGiven,
): Pick<SettlementList, 'culture' | 'style' | 'packs'> {
  const { points, culture: own } = settlements!;
  const count = points.length / 3;
  const culture = new Int16Array(order.length).fill(-1);
  if (own)
    order.forEach((src, i) => {
      if (src < count) {
        culture[i] = own[src]!;
        return;
      }
      const [, xyz, o] = entries[src]!;
      let near = -2;
      for (let k = 0; k < count; k++) {
        const dot =
          points[k * 3]! * xyz[o]! +
          points[k * 3 + 1]! * xyz[o + 1]! +
          points[k * 3 + 2]! * xyz[o + 2]!;
        if (dot > near) {
          near = dot;
          culture[i] = own[k]!;
        }
      }
    });
  const style = Uint8Array.from(culture, (c) => {
    const name = cultures[c]?.style;
    return name ? STYLE_NAMES.indexOf(name) : NO_STYLE;
  });
  const packs = cultures.some((c) => c.pack !== undefined)
    ? { packs: cultures.map((c) => c.pack ?? null) }
    : {};
  return { culture, style, ...packs };
}

/** The coarse cells of the nodes' port sites. */
export function portCellsOf(nodes: readonly LandNode[]): Set<number> {
  const out = new Set<number>();
  for (const n of nodes) for (const c of n.ports.cells) out.add(c);
  return out;
}

/**
 * The settlements of the world. With a world given (`WorldGiven.settlements`), its towns and
 * villages stand as they are, each on its cell's center, and only the hamlets between them are
 * placed here, by the same rules and the same draws.
 */
export function placeSettlements(
  ctx: GraphContext,
  nodes: readonly LandNode[],
  nodeOfLandmass: Int32Array,
  walker: CapWalker,
  seed: WorldSeed,
  hab: Float32Array,
  world: WorldGiven = {},
): SettlementList {
  const T = SETTLEMENT_TUNING;
  const { grid, radius, discharge } = ctx;
  const label = ctx.labels.label;
  const portCells = portCellsOf(nodes);
  const given = world.settlements;
  const places = given ? givenCells(grid, given) : null;
  const base = rng(seed, 'settlements');

  // Counts from the weighted land area.
  let weighted = 0;
  for (let c = 0; c < grid.cellCount; c++) weighted += hab[c]! * grid.areas[c]!;
  weighted *= radius * radius;
  const marketTarget = places
    ? 0
    : Math.min(T.maxMarkets, Math.max(1, Math.round(weighted / T.marketArea)));
  const cityTarget = Math.min(marketTarget, Math.max(1, Math.round(weighted / T.cityArea)));
  const villageTarget = places ? 0 : Math.min(T.maxVillages, Math.round(weighted / T.villageArea));
  const hamletTarget = Math.min(T.maxHamlets, Math.round(weighted / T.hamletArea));

  // ---- Towns and cities: ports first, then the best keys. ----
  const rm = base.fork('markets');
  const marketOrder = sampleOrder(hab, () => rm.nextFloat());
  const markets: number[] = [];
  const marketBlocked = new Uint8Array(grid.cellCount);
  const marketSpacing = Math.max(T.marketSpacing, 1.1 * ctx.cellSize) / radius;
  const portReach = Math.max(PORT_TOWN_REACH, 1.5 * ctx.cellSize) / radius;
  const nearPort = new Uint8Array(grid.cellCount);
  for (const c of [...portCells].sort((a, b) => a - b)) {
    if (markets.length >= marketTarget || nearPort[c] || label[c]! < 0) continue;
    markets.push(c);
    walker.walk(c, portReach, (x) => (nearPort[x] = 1));
    walker.walk(c, marketSpacing, (x) => (marketBlocked[x] = 1));
  }
  for (const c of marketOrder) {
    if (markets.length >= marketTarget) break;
    if (marketBlocked[c]) continue;
    markets.push(c);
    walker.walk(c, marketSpacing, (x) => (marketBlocked[x] = 1));
  }

  // ---- Villages on cell centers, clear of towns and of each other. ----
  const rv = base.fork('villages');
  const villageOrder = sampleOrder(hab, () => rv.nextFloat());
  const villageBlocked = new Uint8Array(grid.cellCount);
  const villageSpacing = Math.max(T.villageSpacing, 1.1 * ctx.cellSize) / radius;
  for (const c of markets) walker.walk(c, villageSpacing, (x) => (villageBlocked[x] = 1));
  const villages: number[] = [];
  for (const c of villageOrder) {
    if (villages.length >= villageTarget) break;
    if (villageBlocked[c]) continue;
    villages.push(c);
    walker.walk(c, villageSpacing, (x) => (villageBlocked[x] = 1));
  }

  // ---- Populations of towns and cities: rank-size. ----
  const rr = base.fork('rank');
  const rankKey = (c: number) => (hab[c]! + 0.05) * exact.exp(0.8 * normal(() => rr.nextFloat()));
  const marketPopulation = new Array<number>(markets.length);
  {
    const order = rankOrder(markets.map(rankKey));
    const n = markets.length;
    const head = cityTarget + 0.5;
    const a =
      n > cityTarget + 1
        ? Math.min(
            1.4,
            Math.max(0.6, exact.log(CITY_MIN_POPULATION / LAST_TOWN) / exact.log(n / head)),
          )
        : 1;
    order.forEach((i, k) => {
      const raw = CITY_MIN_POPULATION * exact.pow(head / (k + 1), a);
      marketPopulation[i] =
        k < cityTarget
          ? Math.max(CITY_MIN_POPULATION, Math.round(raw / 100) * 100)
          : Math.min(
              CITY_MIN_POPULATION - 100,
              Math.max(TOWN_MIN_POPULATION, Math.round(raw / 100) * 100),
            );
    });
  }

  // ---- Hamlets on a finer lattice, clear of everything larger and of each other. ----
  const rh = base.fork('hamlets');
  const L = Math.max(1, Math.round(T.hamletLattice));
  const n = grid.n;
  const candidates: number[] = [];
  const candidateCell: number[] = [];
  const candidateWeight: number[] = [];
  const dir = new Vec3d();
  const wet = (c: number) => c < 0 || label[c]! < 0 || ctx.lakeDepth[c]! > 0;
  for (let c = 0; c < grid.cellCount; c++) {
    if (wet(c) || hab[c]! < 0.02) continue;
    let coastal = false;
    for (let k = 0; k < 8; k++) if (wet(grid.neighbors8[c * 8 + k]!)) coastal = true;
    const face = grid.faceOf(c) as CubeFace;
    const i = grid.iOf(c);
    const j = grid.jOf(c);
    const subs = coastal ? 1 : L;
    for (let b = 0; b < subs; b++)
      for (let a = 0; a < subs; a++) {
        // Jittered within its lattice cell, two draws whether or not it is used.
        const ju = rh.nextFloat() - 0.5;
        const jv = rh.nextFloat() - 0.5;
        const u = coastal ? 0.5 : (a + 0.5 + 0.7 * ju) / L;
        const v = coastal ? 0.5 : (b + 0.5 + 0.7 * jv) / L;
        cubeFaceUvToDirection(face, (i + u) / n, (j + v) / n, dir);
        candidates.push(dir.x, dir.y, dir.z);
        candidateCell.push(c);
        candidateWeight.push(hab[c]!);
      }
  }
  const hamletOrder = sampleOrder(candidateWeight, () => rh.nextFloat());
  const hamletSpacing = T.hamletSpacing / radius;
  // A village's built-up radius: villages stay under 2,500 people, where it bottoms out.
  const villageReach = (placementRadius(VILLAGE_RANGE[0]) + T.hamletClearance) / radius;
  // Each point keeps others out to its own reach; buckets hold the largest reach.
  const reach: number[] = [];
  let maxReach = Math.max(hamletSpacing, villageReach);
  for (const p of given ? given.population : marketPopulation) {
    reach.push((placementRadius(p) + T.hamletClearance) / radius);
    maxReach = Math.max(maxReach, reach[reach.length - 1]!);
  }
  for (let v = 0; v < villages.length; v++) reach.push(villageReach);
  const index = new PointIndex(Math.max(1e-3, maxReach));
  const centers = places ?? [...markets, ...villages];
  for (const c of centers)
    index.add(grid.centers[c * 3]!, grid.centers[c * 3 + 1]!, grid.centers[c * 3 + 2]!);
  // Parishes: the cells within `parishReach` of a village, town or city over its own land.
  const parish = T.parishReach / radius;
  const inParish = new Uint8Array(grid.cellCount);
  const claim = (c: number) =>
    walker.walk(
      c,
      parish,
      (x) => (inParish[x] = 1),
      (x) => label[x] === label[c],
    );
  // Among the given places are hamlets too; those have no parish to offer.
  centers.forEach((c, i) => {
    if (!given || given.population[i]! >= VILLAGE_MIN_POPULATION) claim(c);
  });
  // A hamlet with no village, town or city within reach is a village itself.
  const promoted: number[] = [];
  const hamlets: number[] = [];
  for (const k of hamletOrder) {
    if (hamlets.length >= hamletTarget) break;
    const x = candidates[k * 3]!;
    const y = candidates[k * 3 + 1]!;
    const z = candidates[k * 3 + 2]!;
    // Chord ≈ angle at these sizes.
    if (index.near(x, y, z, maxReach, (id, d2) => d2 < reach[id]! * reach[id]!)) continue;
    index.add(x, y, z);
    const c = candidateCell[k]!;
    if (inParish[c]) {
      hamlets.push(k);
      reach.push(hamletSpacing);
    } else {
      promoted.push(k);
      claim(c);
      reach.push(villageReach);
    }
  }

  // ---- Populations of villages and hamlets: spread evenly in log between the ends, by rank. ----
  const bandPopulation = (
    keys: readonly number[],
    [hi, lo]: readonly [number, number],
    step: number,
    [min, max]: readonly [number, number],
  ) => {
    const count = keys.length;
    const order = rankOrder(keys);
    const pop = new Array<number>(count);
    order.forEach((i, k) => {
      const raw = hi * exact.pow(lo / hi, count > 1 ? k / (count - 1) : 0);
      pop[i] = Math.min(max, Math.max(min, Math.round(raw / step) * step));
    });
    return pop;
  };
  // Villages grown from outlying hamlets rank after the others and stay off the roads.
  const villagePopulation = bandPopulation(
    [...villages.map((c) => 1e3 + rankKey(c)), ...promoted.map((k) => rankKey(candidateCell[k]!))],
    given ? OUTLYING_RANGE : VILLAGE_RANGE,
    10,
    [VILLAGE_MIN_POPULATION, TOWN_MIN_POPULATION - 10],
  );
  for (let i = villages.length; i < villagePopulation.length; i++)
    villagePopulation[i] = Math.min(villagePopulation[i]!, ROAD_MIN_POPULATION - 10);
  const hamletPopulation = bandPopulation(
    hamlets.map((k) => rankKey(candidateCell[k]!)),
    HAMLET_RANGE,
    1,
    [HAMLET_RANGE[1], VILLAGE_MIN_POPULATION - 1],
  );

  // ---- The list, by population, largest first (ties in placement order). ----
  // Entries: [cell, xyz source, offset, population, may be a port].
  const g3 = grid.centers;
  const entries: [number, ArrayLike<number>, number, number, boolean][] = [];
  places?.forEach((c, i) => entries.push([c, g3, c * 3, given!.population[i]!, true]));
  markets.forEach((c, i) => entries.push([c, g3, c * 3, marketPopulation[i]!, true]));
  villages.forEach((c, i) => entries.push([c, g3, c * 3, villagePopulation[i]!, true]));
  promoted.forEach((k, i) =>
    entries.push([
      candidateCell[k]!,
      candidates,
      k * 3,
      villagePopulation[villages.length + i]!,
      false,
    ]),
  );
  hamlets.forEach((k, i) =>
    entries.push([candidateCell[k]!, candidates, k * 3, hamletPopulation[i]!, false]),
  );
  const count = entries.length;
  const order = entries.map((_, i) => i).sort((a, b) => entries[b]![3] - entries[a]![3] || a - b);
  const out: SettlementList = {
    cells: new Int32Array(count),
    points: new Float64Array(count * 3),
    population: new Float32Array(count),
    node: new Int32Array(count),
    flags: new Uint8Array(count),
    names: new Array<string>(count).fill(''),
  };
  if (given) {
    out.given = Int32Array.from(order, (src) => (src < places!.length ? src : -1));
    Object.assign(out, cultureOf(entries, order, world));
  }
  order.forEach((src, i) => {
    const [c, xyz, o, pop, port] = entries[src]!;
    out.cells[i] = c;
    out.points[i * 3] = xyz[o]!;
    out.points[i * 3 + 1] = xyz[o + 1]!;
    out.points[i * 3 + 2] = xyz[o + 2]!;
    out.population[i] = pop;
    out.node[i] = nodeOfLandmass[label[c]!] ?? -1;
    let flags = port && portCells.has(c) ? SETTLEMENT_PORT : 0;
    if (discharge[c]! >= RIVER_DISCHARGE) flags |= SETTLEMENT_RIVER;
    for (let k = 0; k < 4; k++)
      if (label[grid.neighbors4[c * 4 + k]!]! < 0) flags |= SETTLEMENT_COAST;
    out.flags[i] = flags;
  });
  return out;
}
