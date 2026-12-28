/**
 * Cuts a world into the regions of a history snapshot (format.ts).
 *
 * It reads the engine through the contract alone: the coarse fields the graph was built from and
 * what the graph knows of the land (harbors, fords, habitability, features). The graph's settlements
 * and roads are left alone: the history makes its own (D-1126). Everything here is a pure function of
 * that world; the only random numbers are the noise that spreads ore, from
 * `rng(seed, "history-snapshot")`.
 */
import type { PhysicalWorld } from '@nickelm/wanderglobe/contract';
import { GENERATOR_VERSION } from '@nickelm/wanderglobe/contract';
import { CubeGrid, MinHeap, Noise3, rng } from '@nickelm/wanderglobe/core';
import { arc, clamp01, log, ramp } from '../maths';
import { potentialCaves } from './caves';
import {
  CAVE_KINDS,
  PLACE_KINDS,
  SNAPSHOT_FORMAT,
  SNAPSHOT_VERSION,
  snapshotDigest,
} from './format';
import type {
  HistorySnapshot,
  PlaceKind,
  SnapshotCaves,
  SnapshotCrossings,
  SnapshotEdges,
  SnapshotFeature,
  SnapshotPlaces,
  SnapshotRegions,
} from './format';
import {
  BIOMES,
  FEATURES,
  FIRST_COVER,
  PLACE_COAST,
  PLACE_PORT,
  PLACE_RIVER,
  PROVINCES,
  ROCKS,
  WONDERS,
} from './tables';
import { CoarseGround } from './ground';
import { damSites, necksOf, SITE_TUNING, underSites } from './sites';

/** Region sizes and what stands in a border's way. Tuning values. */
export const REGION_TUNING = {
  /** Least distance between region seats on good and on empty ground (m). */
  spacing: [15.5e3, 30e3],
  /** Rise (m) between two cells that doubles the cost of growing over it. */
  ridge: 35,
  /** Cost, in cells, of growing over a river of 40 m³/s; more for a larger one. */
  river: 1.4,
  /** Farthest crossing by sea that counts as a link (m). */
  crossing: 420e3,
  /** Good ground (km², weighted by habitability) for one place to settle, and how many a region has. */
  placeArea: 26,
  places: [3, 9],
  /** Least river (m³/s) a place stands on. */
  stream: SITE_TUNING.stream,
  /** Landmasses smaller than this (km²) are islets. */
  islet: 2000,
};

const FOREST_SHARE: Partial<Record<(typeof BIOMES)[number], number>> = {
  taiga: 0.8,
  'temperate forest': 0.85,
  'temperate rainforest': 0.95,
  'tropical seasonal forest': 0.75,
  'tropical rainforest': 1,
  'cloud forest': 0.9,
  mangrove: 0.7,
  savanna: 0.15,
  shrubland: 0.15,
  wetland: 0.2,
  'temperate grassland': 0.08,
};
/** What a province promises a miner. */
const ORE_OF_PROVINCE: Partial<Record<(typeof PROVINCES)[number], number>> = {
  'young collision range': 0.6,
  'old mountains': 0.9,
  shield: 0.6,
  'basin and range': 0.7,
  rift: 0.5,
  'volcanic arc': 1,
  hotspot: 0.3,
  'high plateau': 0.4,
};

const biome = (name: (typeof BIOMES)[number]): number => BIOMES.indexOf(name);
const rock = (name: (typeof ROCKS)[number]): number => ROCKS.indexOf(name);

/** The key that occurs most often, the smallest among equals, and its count. */
function commonest(counts: Map<number, number>): [key: number, count: number] {
  let best: [number, number] = [0, 0];
  for (const [k, n] of counts) if (n > best[1] || (n === best[1] && k < best[0])) best = [k, n];
  return best;
}
const tally = (counts: Map<number, number>, key: number): void => {
  counts.set(key, (counts.get(key) ?? 0) + 1);
};

export function buildSnapshot(world: PhysicalWorld): HistorySnapshot {
  const { graph } = world;
  const m = world.world.maps;
  const R = graph.radius;
  const T = REGION_TUNING;
  const grid = new CubeGrid(graph.resolution);
  const N = grid.cellCount;
  const P = grid.centers;
  const land = (c: number): boolean => m.height[c] > 0;
  const between = (a: number, b: number): number =>
    arc(P[a * 3], P[a * 3 + 1], P[a * 3 + 2], P[b * 3], P[b * 3 + 1], P[b * 3 + 2], R);
  const cellSize = Math.sqrt((4 * Math.PI * R * R) / N);
  const neighbors = (c: number): number[] => {
    const out: number[] = [];
    for (let k = 0; k < 8; k++) {
      const nb = grid.neighbors8[c * 8 + k];
      if (nb >= 0) out.push(nb);
    }
    return out;
  };

  // ---- Seats: the best ground first, spaced wider where the land is empty ----
  const landCells: number[] = [];
  for (let c = 0; c < N; c++) if (land(c)) landCells.push(c);
  const suit = (c: number): number =>
    graph.habitability[c] / 255 + 0.1 * clamp01(log(1 + m.discharge[c]) / 7);
  const order = [...landCells].sort((a, b) => suit(b) - suit(a) || a - b);
  const seats: number[] = [];
  const taken = (c: number, spacing: number): boolean => {
    const chord = spacing / R;
    const max = chord * chord;
    for (const s of seats) {
      const dx = P[c * 3] - P[s * 3];
      const dy = P[c * 3 + 1] - P[s * 3 + 1];
      const dz = P[c * 3 + 2] - P[s * 3 + 2];
      if (dx * dx + dy * dy + dz * dz < max) return true;
    }
    return false;
  };
  for (const c of order) {
    const spacing = T.spacing[1] + (T.spacing[0] - T.spacing[1]) * ramp(suit(c), 0, 0.35);
    if (!taken(c, spacing)) seats.push(c);
  }
  // Every piece of land has a seat of its own, however small.
  const piece = new Int32Array(N).fill(-1);
  const seated = new Set<number>();
  let pieces = 0;
  for (const c of landCells) {
    if (piece[c] >= 0) continue;
    const queue = [c];
    piece[c] = pieces;
    for (let i = 0; i < queue.length; i++)
      for (const nb of neighbors(queue[i]))
        if (land(nb) && piece[nb] < 0) {
          piece[nb] = pieces;
          queue.push(nb);
        }
    pieces++;
  }
  for (const s of seats) seated.add(piece[s]);
  for (const c of order)
    if (!seated.has(piece[c])) {
      seats.push(c);
      seated.add(piece[c]);
    }
  seats.sort((a, b) => a - b);

  // ---- Regions: grown from the seats, dearer over ridges and rivers ----
  const region = new Int16Array(N).fill(-1);
  const cost = new Float64Array(N).fill(Infinity);
  const heap = new MinHeap();
  seats.forEach((c, r) => {
    cost[c] = 0;
    region[c] = r;
    heap.push(0, c);
  });
  const riverCost = (c: number): number =>
    m.discharge[c] > 15 ? (T.river * log(1 + m.discharge[c])) / log(41) : 0;
  const grown = new Uint8Array(N);
  while (heap.size > 0) {
    const c = heap.pop();
    if (grown[c]) continue;
    grown[c] = 1;
    const d = cost[c];
    for (const nb of neighbors(c)) {
      if (!land(nb)) continue;
      const rise = Math.max(0, m.height[nb] - m.height[c]);
      const over = riverCost(c) > 0 && riverCost(nb) === 0 ? riverCost(c) : 0;
      const next = d + (between(c, nb) / cellSize) * (1 + rise / T.ridge) + over;
      if (next < cost[nb]) {
        cost[nb] = next;
        region[nb] = region[c];
        heap.push(next, nb);
      }
    }
  }

  // ---- Facts per region ----
  const count = seats.length;
  const f32 = (): Float32Array => new Float32Array(count);
  const u8 = (): Uint8Array => new Uint8Array(count);
  const regions: SnapshotRegions = {
    count,
    seat: Int32Array.from(seats),
    dir: new Float32Array(count * 3),
    area: f32(),
    landmass: new Int16Array(count).fill(-1),
    height: f32(),
    top: f32(),
    relief: f32(),
    rise: f32(),
    temperature: f32(),
    season: f32(),
    rain: f32(),
    moisture: f32(),
    biome: u8(),
    biomeShare: f32(),
    stone: u8(),
    cover: u8(),
    province: u8(),
    forest: f32(),
    river: f32(),
    marsh: f32(),
    lake: f32(),
    coast: f32(),
    harbor: f32(),
    habitability: f32(),
    salt: f32(),
    ore: f32(),
  };
  const rocks = new CoarseGround(world, grid, region);
  const { surface: ground, bedrock } = rocks;
  const cells: number[][] = Array.from({ length: count }, () => []);
  for (const c of landCells) cells[region[c]].push(c);
  const ore = new Noise3(rng(world.seed, 'history-snapshot').fork('ore'));
  for (let r = 0; r < count; r++) {
    const own = cells[r];
    const biomes = new Map<number, number>();
    const stones = new Map<number, number>();
    const covers = new Map<number, number>();
    const provinces = new Map<number, number>();
    let area = 0;
    let steps = 0;
    for (const c of own) {
      area += grid.areas[c] * R * R * 1e-6;
      regions.height[r] += m.height[c] / own.length;
      regions.top[r] = Math.max(regions.top[r], m.height[c]);
      regions.temperature[r] += m.temperature[c] / own.length;
      regions.season[r] += m.temperatureRange[c] / own.length;
      regions.rain[r] += m.precipitation[c] / own.length;
      regions.moisture[r] += m.moisture[c] / own.length;
      regions.habitability[r] += graph.habitability[c] / 255 / own.length;
      regions.forest[r] += (FOREST_SHARE[BIOMES[m.biome[c]]] ?? 0) / own.length;
      regions.river[r] = Math.max(regions.river[r], m.discharge[c]);
      regions.rise[r] = Math.max(regions.rise[r], rocks.rise(c, 2));
      if (m.biome[c] === biome('wetland') || m.biome[c] === biome('mangrove'))
        regions.marsh[r] += 1 / own.length;
      if (m.lakeDepth[c] > 0) regions.lake[r] += 1 / own.length;
      if (neighbors(c).some((nb) => !land(nb))) regions.coast[r] += 1 / own.length;
      for (const nb of neighbors(c))
        if (land(nb)) {
          regions.relief[r] += Math.abs(m.height[c] - m.height[nb]);
          steps++;
        }
      tally(biomes, m.biome[c]);
      tally(stones, bedrock[c]);
      tally(covers, ground[c] >= FIRST_COVER ? ground[c] : 0);
      tally(provinces, m.province[c]);
    }
    regions.area[r] = area;
    regions.relief[r] /= Math.max(1, steps);
    const [b, times] = commonest(biomes);
    regions.biome[r] = b;
    regions.biomeShare[r] = times / own.length;
    regions.stone[r] = commonest(stones)[0];
    regions.cover[r] = commonest(covers)[0];
    regions.province[r] = commonest(provinces)[0];
    const s = seats[r] * 3;
    regions.dir.set([P[s], P[s + 1], P[s + 2]], r * 3);
    const lode = ore.fbm(P[s] * 9, P[s + 1] * 9, P[s + 2] * 9, 3);
    regions.ore[r] =
      (ORE_OF_PROVINCE[PROVINCES[regions.province[r]]] ?? 0.05) * ramp(lode, -0.05, 0.3);
    if (regions.stone[r] === rock('evaporite')) regions.salt[r] = 0.6;
    else if (regions.coast[r] > 0.1 && regions.temperature[r] > 15 && regions.rain[r] < 500)
      regions.salt[r] = 0.35;
    if (regions.coast[r] > 0) regions.harbor[r] = 0.2;
  }
  for (const flat of graph.saltFlats ?? [])
    if (region[flat.cell] >= 0) regions.salt[region[flat.cell]] = 1;
  const port = new Map<number, number>();
  for (const node of graph.nodes)
    node.ports.cells.forEach((c, i) => {
      const r = region[c];
      if (r < 0) return;
      port.set(c, Math.max(port.get(c) ?? 0, node.ports.scores[i]));
      regions.harbor[r] = Math.max(regions.harbor[r], 0.6, node.ports.scores[i]);
    });
  const areaOf = new Float64Array(pieces);
  for (let r = 0; r < count; r++) areaOf[piece[seats[r]]] += regions.area[r];
  const bySize = Array.from(areaOf, (_, i) => i).sort((a, b) => areaOf[b] - areaOf[a] || a - b);
  const rank = new Int16Array(pieces).fill(-1);
  bySize.forEach((p, k) => {
    if (areaOf[p] >= T.islet) rank[p] = k;
  });
  for (let r = 0; r < count; r++) regions.landmass[r] = rank[piece[seats[r]]];

  // ---- Places: the best harbor, ford, height, bank and cove, then the best ground between them ----
  const ford = new Map<number, number>();
  graph.crossings.cells.forEach((c, i) => ford.set(c, graph.crossings.score[i]));
  const places: { c: number; r: number; kind: PlaceKind }[] = [];
  const near = new Uint8Array(N);
  const coastal = (c: number): boolean => neighbors(c).some((nb) => !land(nb));
  /** Meters above the ground round it. */
  const rises = (c: number): number => {
    const around = neighbors(c).filter(land);
    return (
      m.height[c] - around.reduce((sum, nb) => sum + m.height[nb], 0) / Math.max(1, around.length)
    );
  };
  const kindOf = (c: number): PlaceKind =>
    port.has(c)
      ? 'harbor'
      : ford.has(c)
        ? 'ford'
        : m.discharge[c] > T.stream
          ? 'river bank'
          : coastal(c)
            ? 'cove'
            : rises(c) > 12
              ? 'hilltop'
              : 'open ground';
  for (let r = 0; r < count; r++) {
    const dry = cells[r].filter((c) => m.biome[c] !== biome('ice sheet') && m.lakeDepth[c] <= 0);
    let good = 0;
    for (const c of dry) good += (graph.habitability[c] / 255) * grid.areas[c] * R * R * 1e-6;
    const wanted = Math.max(T.places[0], Math.min(T.places[1], Math.round(good / T.placeArea)));
    let had = 0;
    const put = (c: number, kind: PlaceKind): void => {
      places.push({ c, r, kind });
      had++;
      near[c] = 1;
      for (const nb of neighbors(c)) near[nb] = 1;
    };
    const best = (score: (c: number) => number): number => {
      let at = -1;
      let top = 0;
      for (const c of dry) {
        const v = near[c] ? 0 : score(c);
        if (v > top) [at, top] = [c, v];
      }
      return at;
    };
    const special: [PlaceKind, (c: number) => number][] = [
      ['harbor', (c) => port.get(c) ?? 0],
      ['ford', (c) => ford.get(c) ?? 0],
      ['hilltop', (c) => (m.height[c] < 1400 && rises(c) > 12 ? rises(c) : 0)],
      ['river bank', (c) => (m.discharge[c] > T.stream ? m.discharge[c] : 0)],
      ['cove', (c) => (coastal(c) ? 1 + graph.habitability[c] : 0)],
    ];
    for (const [kind, score] of special) {
      const c = had < wanted ? best(score) : -1;
      if (c >= 0) put(c, kind);
    }
    while (had < wanted) {
      const c = best((x) => graph.habitability[x]);
      if (c < 0) break;
      put(c, kindOf(c));
    }
    // Poor or crowded land has one place all the same, if any of it is dry.
    if (had === 0 && dry.length > 0) {
      const c = dry.reduce((a, b) => (graph.habitability[b] > graph.habitability[a] ? b : a));
      put(c, kindOf(c));
    }
  }

  // ---- Under the ground: caves, and slopes and banks to dig into, clear of the places above ----
  const holes = potentialCaves(rocks);
  const caves: SnapshotCaves = {
    count: holes.length,
    dir: Float32Array.from(holes.flatMap(({ cell }) => rocks.dir(cell))),
    region: Int16Array.from(holes, ({ cell }) => region[cell]),
    kind: Uint8Array.from(holes, ({ kind }) => CAVE_KINDS.indexOf(kind)),
    rock: Uint8Array.from(holes, (x) => ROCKS.indexOf(x.rock)),
    length: Float32Array.from(holes, (x) => x.length),
    levels: Uint8Array.from(holes, (x) => x.levels),
    overhead: Float32Array.from(holes, (x) => x.overhead),
    water: Float32Array.from(holes, (x) => x.water),
  };
  const under = underSites(rocks, cells, holes, new Set(places.map(({ c }) => c)));
  const all = [
    ...places.map((x) => ({
      ...x,
      quality: graph.habitability[x.c] / 255,
      overhead: 0,
      deep: 0,
      cave: -1,
    })),
    ...under.map((x) => ({ ...x, c: x.cell, r: x.region })),
  ];
  const settle: SnapshotPlaces = {
    count: all.length,
    dir: Float32Array.from(all.flatMap(({ c }) => rocks.dir(c))),
    region: Int16Array.from(all, ({ r }) => r),
    kind: Uint8Array.from(all, ({ kind }) => PLACE_KINDS.indexOf(kind)),
    quality: Float32Array.from(all, ({ quality }) => quality),
    flags: Uint8Array.from(
      all,
      ({ c }) =>
        (port.has(c) ? PLACE_PORT : 0) |
        (m.discharge[c] > T.stream ? PLACE_RIVER : 0) |
        (coastal(c) ? PLACE_COAST : 0),
    ),
    bedrock: Uint8Array.from(all, ({ c }) => bedrock[c]),
    overhead: Float32Array.from(all, ({ overhead }) => overhead),
    deep: Float32Array.from(all, ({ deep }) => deep),
    cave: Int16Array.from(all, ({ cave }) => cave),
  };

  // ---- Edges between regions ----
  interface Edge {
    border: number;
    pass: number;
    river: number;
  }
  const edgeOf = new Map<number, Edge>();
  const key = (a: number, b: number): number => Math.min(a, b) * count + Math.max(a, b);
  for (const c of landCells)
    for (let k = 0; k < 4; k++) {
      const nb = grid.neighbors4[c * 4 + k];
      if (nb < 0 || !land(nb) || region[nb] <= region[c]) continue;
      const id = key(region[c], region[nb]);
      let e = edgeOf.get(id);
      if (!e) edgeOf.set(id, (e = { border: 0, pass: Infinity, river: 0 }));
      e.border += cellSize;
      e.pass = Math.min(e.pass, Math.max(m.height[c], m.height[nb]));
      e.river = Math.max(e.river, Math.min(m.discharge[c], m.discharge[nb]));
    }
  const edgeKeys = [...edgeOf.keys()].sort((a, b) => a - b);
  const seatDistance = (a: number, b: number): number => between(seats[a], seats[b]);
  const edgeList = edgeKeys.map((k) => ({
    a: Math.floor(k / count),
    b: k % count,
    ...edgeOf.get(k)!,
  }));
  const edges: SnapshotEdges = {
    count: edgeList.length,
    a: Int16Array.from(edgeList, (e) => e.a),
    b: Int16Array.from(edgeList, (e) => e.b),
    distance: Float32Array.from(edgeList, (e) => seatDistance(e.a, e.b)),
    border: Float32Array.from(edgeList, (e) => e.border),
    pass: Float32Array.from(edgeList, (e) => e.pass),
    river: Float32Array.from(edgeList, (e) => e.river),
  };

  // ---- Crossings: which coasts face each other, by growing every coast out to sea ----
  const shore = new Int32Array(N).fill(-1);
  const far = new Float64Array(N).fill(Infinity);
  const sea = new MinHeap();
  for (const c of landCells)
    for (const nb of neighbors(c)) {
      if (land(nb)) continue;
      const d = between(c, nb);
      if (d < far[nb]) {
        far[nb] = d;
        shore[nb] = region[c];
        sea.push(d, nb);
      }
    }
  const reach = new Map<number, number>();
  const sailed = new Uint8Array(N);
  while (sea.size > 0) {
    const c = sea.pop();
    if (sailed[c]) continue;
    sailed[c] = 1;
    const d = far[c];
    for (const nb of neighbors(c)) {
      if (land(nb)) continue;
      const step = between(c, nb) * (m.biome[nb] === biome('sea ice') ? 4 : 1);
      if (d + step < far[nb] && d + step < T.crossing / 2) {
        far[nb] = d + step;
        shore[nb] = shore[c];
        sea.push(d + step, nb);
      }
    }
  }
  for (let c = 0; c < N; c++) {
    if (shore[c] < 0) continue;
    for (const nb of neighbors(c)) {
      if (land(nb) || shore[nb] <= shore[c]) continue;
      const id = key(shore[c], shore[nb]);
      if (edgeOf.has(id)) continue;
      const d = far[c] + far[nb] + between(c, nb);
      if (d < (reach.get(id) ?? T.crossing)) reach.set(id, d);
    }
  }
  const seaKeys = [...reach.keys()].sort((a, b) => a - b);
  const crossings: SnapshotCrossings = {
    count: seaKeys.length,
    a: Int16Array.from(seaKeys, (k) => Math.floor(k / count)),
    b: Int16Array.from(seaKeys, (k) => k % count),
    distance: Float32Array.from(seaKeys, (k) => reach.get(k)!),
  };

  return finish({
    format: SNAPSHOT_FORMAT,
    version: SNAPSHOT_VERSION,
    source: { seed: String(world.seed), generator: GENERATOR_VERSION, radius: R },
    digest: '',
    grid: {
      n: grid.n,
      height: Int16Array.from(m.height, (h) => Math.max(-32000, Math.min(32000, Math.round(h)))),
      biome: m.biome.slice(),
      rock: ground,
      river: Uint8Array.from(m.discharge, (q) =>
        Math.min(255, Math.round((8 * log(1 + q)) / log(2))),
      ),
      region,
    },
    regions,
    edges,
    crossings,
    places: settle,
    caves,
    necks: necksOf(rocks),
    dams: damSites(rocks),
    features: featuresOf(world, grid, region),
  });
}

/** Regions of a feature: those of its cells, on the shore for water, along the course for a river. */
function featuresOf(world: PhysicalWorld, grid: CubeGrid, region: Int16Array): SnapshotFeature[] {
  const f = world.graph.features;
  const chosen = new Set(world.graph.wonders);
  const cellsOf = new Map<number, number[]>();
  for (const layer of [f.layers.land, f.layers.water, f.layers.relief, f.layers.cover])
    layer.forEach((id, c) => {
      if (id < 0) return;
      const list = cellsOf.get(id);
      if (list) list.push(c);
      else cellsOf.set(id, [c]);
    });
  const at = (x: number, y: number, z: number): number => {
    const d = grid.center(0);
    return grid.cellOfDirection(d.set(x, y, z));
  };
  const out: SnapshotFeature[] = [];
  for (let id = 0; id < f.count; id++) {
    const kind = FEATURES[f.kind[id]];
    if (kind === 'wonder' && !chosen.has(id)) continue;
    const cells = cellsOf.get(id) ?? [];
    if (kind === 'river')
      for (let i = f.offsets[id]; i < f.offsets[id + 1]; i++)
        cells.push(at(f.points[i * 3], f.points[i * 3 + 1], f.points[i * 3 + 2]));
    const dir: [number, number, number] = [
      f.anchor[id * 3],
      f.anchor[id * 3 + 1],
      f.anchor[id * 3 + 2],
    ];
    if (cells.length === 0) cells.push(at(...dir));
    const touched: number[] = [];
    const seen = new Set<number>();
    const touch = (c: number): void => {
      const r = region[c];
      if (r < 0 || seen.has(r)) return;
      seen.add(r);
      touched.push(r);
    };
    for (const c of cells) {
      touch(c);
      if (region[c] < 0)
        for (let k = 0; k < 8; k++) {
          const nb = grid.neighbors8[c * 8 + k];
          if (nb >= 0) touch(nb);
        }
    }
    out.push({
      id,
      kind,
      ...(kind === 'wonder' ? { wonder: WONDERS[f.measure[id]] } : {}),
      dir,
      importance: f.importance[id],
      // An ocean that reaches the point opposite its own middle has no extent there (acos below −1):
      // the cap that holds it is the whole globe. A file could not hold the NaN.
      extent: Number.isNaN(f.extent[id]) ? Math.PI * world.graph.radius : f.extent[id],
      height: f.height[id],
      // A river's regions in order from its first point; the rest by number.
      regions: kind === 'river' ? touched : touched.sort((a, b) => a - b),
    });
  }
  return out;
}

function finish(s: HistorySnapshot): HistorySnapshot {
  s.digest = snapshotDigest(s);
  return s;
}
