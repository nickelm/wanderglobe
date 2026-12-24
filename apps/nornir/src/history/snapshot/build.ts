/**
 * Cuts a world into the regions of a history snapshot (format.ts).
 *
 * It reads the engine through the contract alone: the coarse fields the graph was built from and
 * the graph itself. Everything here is a pure function of that world; the only random numbers are
 * the noise that spreads ore, from `rng(seed, "history-snapshot")`.
 */
import type { BuiltWorld } from '@nickelm/wanderglobe/contract';
import { GENERATOR_VERSION } from '@nickelm/wanderglobe/contract';
import { CubeGrid, MinHeap, Noise3, rng } from '@nickelm/wanderglobe/core';
import { arc, clamp01, log, ramp } from '../maths';
import { SNAPSHOT_FORMAT, SNAPSHOT_VERSION, snapshotDigest } from './format';
import type {
  HistorySnapshot,
  SnapshotCrossings,
  SnapshotEdges,
  SnapshotFeature,
  SnapshotOldSites,
  SnapshotRegions,
  SnapshotRoads,
  SnapshotSites,
} from './format';
import {
  BIOMES,
  FEATURES,
  FIRST_COVER,
  LITHOLOGY_OF_ROCK,
  PROVINCES,
  ROCK_OF_LITHOLOGY,
  ROCKS,
  SITE_PORT,
  WONDERS,
} from './tables';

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
  /** Settlements smaller than this are counted but not listed (`VILLAGE_MIN_POPULATION`). */
  site: 100,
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

/** The ground of each cell and the bedrock beneath it, as indices into `ROCKS`. */
function rocksOf(world: BuiltWorld): { ground: Uint8Array; bedrock: Uint8Array } {
  const { lithology, height } = world.world.maps;
  const g = world.world.info.geology;
  const n = lithology.length;
  const ground = new Uint8Array(n);
  const bedrock = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    if (height[c] <= 0) continue;
    const byte = lithology[c] & 0x7f;
    ground[c] = ROCK_OF_LITHOLOGY[byte];
    bedrock[c] = ground[c] >= FIRST_COVER ? 0 : ground[c];
    if (!g) continue;
    if (g.cover[c]) ground[c] = g.cover[c];
    const column = g.domainColumn[g.domain[c]];
    const first = g.columnStart[column];
    // The highest unit of the column whose rock the byte names; under a cover, the highest at all.
    for (let u = first; u < first + g.columnLength[column]; u++) {
      const kind = g.unitRock[u];
      if (bedrock[c] !== 0 && LITHOLOGY_OF_ROCK[kind] !== byte) continue;
      bedrock[c] = kind;
      break;
    }
    if (bedrock[c] === 0) bedrock[c] = rock('gneiss');
    if (ground[c] < FIRST_COVER) ground[c] = bedrock[c];
  }
  return { ground, bedrock };
}

export function buildSnapshot(world: BuiltWorld): HistorySnapshot {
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
    node: new Int16Array(count).fill(-1),
    height: f32(),
    top: f32(),
    relief: f32(),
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
    lake: f32(),
    coast: f32(),
    harbor: f32(),
    habitability: f32(),
    salt: f32(),
    ore: f32(),
    people: f32(),
  };
  const { ground, bedrock } = rocksOf(world);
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
  const nodeOfCell = new Map<number, number>();
  graph.nodes.forEach((node) => {
    node.ports.cells.forEach((c, i) => {
      const r = region[c];
      if (r < 0) return;
      regions.harbor[r] = Math.max(regions.harbor[r], node.ports.scores[i]);
    });
  });

  // ---- Settlements of today, and the empty places of old ones ----
  const S = graph.settlements;
  const settled = new Uint8Array(N);
  let listed = 0;
  for (let i = 0; i < S.population.length; i++) {
    const r = region[S.cells[i]];
    if (S.population[i] >= T.site) {
      listed = i + 1;
      settled[S.cells[i]] = 1;
    }
    if (r < 0) continue;
    regions.people[r] += S.population[i];
    if (S.flags[i] & SITE_PORT) regions.harbor[r] = Math.max(regions.harbor[r], 0.6);
    if (S.node[i] >= 0) nodeOfCell.set(piece[S.cells[i]], S.node[i]);
  }
  for (let r = 0; r < count; r++) regions.node[r] = nodeOfCell.get(piece[seats[r]]) ?? -1;
  const sites: SnapshotSites = {
    count: listed,
    dir: Float32Array.from(S.points.subarray(0, listed * 3)),
    region: Int16Array.from(S.cells.subarray(0, listed), (c) => region[c]),
    population: S.population.slice(0, listed),
    flags: S.flags.slice(0, listed),
  };
  const old: { c: number; kind: number }[] = [];
  for (let r = 0; r < count; r++) {
    const free = cells[r].filter(
      (c) => !settled[c] && m.biome[c] !== biome('ice sheet') && m.lakeDepth[c] <= 0,
    );
    const best = (score: (c: number) => number): number => {
      let at = -1;
      let top = 0;
      for (const c of free) {
        const v = score(c);
        if (v > top) [at, top] = [c, v];
      }
      return at;
    };
    const found = [
      best((c) => {
        const around = neighbors(c).filter(land);
        const mean = around.reduce((sum, nb) => sum + m.height[nb], 0) / Math.max(1, around.length);
        return m.height[c] - mean > 12 && m.height[c] < 1400 ? m.height[c] - mean : 0;
      }),
      best((c) => (m.discharge[c] > 8 ? m.discharge[c] : 0)),
      best((c) => (neighbors(c).some((nb) => !land(nb)) ? 1 + graph.habitability[c] : 0)),
      best((c) => graph.habitability[c]),
    ];
    const used = new Set<number>();
    found.forEach((c, kind) => {
      if (c < 0 || used.has(c) || used.size >= 3) return;
      used.add(c);
      old.push({ c, kind });
    });
  }
  const oldSites: SnapshotOldSites = {
    count: old.length,
    dir: Float32Array.from(old.flatMap(({ c }) => [P[c * 3], P[c * 3 + 1], P[c * 3 + 2]])),
    region: Int16Array.from(old, ({ c }) => region[c]),
    kind: Uint8Array.from(old, ({ kind }) => kind),
  };

  // ---- Edges between regions ----
  interface Edge {
    border: number;
    pass: number;
    river: number;
    road: number;
  }
  const edgeOf = new Map<number, Edge>();
  const key = (a: number, b: number): number => Math.min(a, b) * count + Math.max(a, b);
  for (const c of landCells)
    for (let k = 0; k < 4; k++) {
      const nb = grid.neighbors4[c * 4 + k];
      if (nb < 0 || !land(nb) || region[nb] <= region[c]) continue;
      const id = key(region[c], region[nb]);
      let e = edgeOf.get(id);
      if (!e) edgeOf.set(id, (e = { border: 0, pass: Infinity, river: 0, road: 0 }));
      e.border += cellSize;
      e.pass = Math.min(e.pass, Math.max(m.height[c], m.height[nb]));
      e.river = Math.max(e.river, Math.min(m.discharge[c], m.discharge[nb]));
    }
  const roadCells = graph.roads.cells;
  for (let k = 0; k < graph.roads.count; k++)
    for (let i = graph.roads.offsets[k] + 1; i < graph.roads.offsets[k + 1]; i++) {
      const a = region[roadCells[i - 1]];
      const b = region[roadCells[i]];
      if (a < 0 || b < 0 || a === b) continue;
      const e = edgeOf.get(key(a, b));
      if (e) e.road = Math.max(e.road, graph.roads.roadClass[k] === 0 ? 2 : 1);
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
    road: Uint8Array.from(edgeList, (e) => e.road),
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

  const roads: SnapshotRoads = {
    count: graph.roads.count,
    offsets: graph.roads.offsets.slice(),
    points: Float32Array.from(graph.roads.points),
    roadClass: graph.roads.roadClass.slice(),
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
    sites,
    oldSites,
    roads,
    features: featuresOf(world, grid, region),
  });
}

/** Regions of a feature: those of its cells, on the shore for water, along the course for a river. */
function featuresOf(world: BuiltWorld, grid: CubeGrid, region: Int16Array): SnapshotFeature[] {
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
      extent: f.extent[id],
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
