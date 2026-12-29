/**
 * Named relief on the final world (WP-2.87, D-427): the ranges, peaks, hills, plains and
 * plateaus found again after the global pass, on the eroded global grid with its landform gain,
 * so their heights are the world's and the highest summit carries a name. The coarse pass's
 * own relief features (found on its heights before the erosion, at most about 1.3 km) are
 * replaced; every other feature keeps its record and its name.
 *
 * - **The surface.** The global grid summarized on the coarse grid the feature layers live on
 *   (`finalReliefSurface`): per coarse cell its highest global cell (the summit candidates, the
 *   ranges' highest points and ridge lines, land where any global cell is land), the mean height
 *   (the classes, a record's mean) and the mean uplift; the classes read the mean's Earth-like
 *   elevation over the valley floor (`earthElevation`), as the biomes do, and its reference
 *   slope. So the classes and the peaks keep the coarse pass's thresholds in reference meters
 *   (`reliefClassesOf`), and a summit's height and position are its highest global cell's.
 * - **Peaks** by prominence over the cells' highest heights (`prominentPeaksOf`), with
 *   `FINAL_PEAKS`: prominence in physical meters, which above the valley floor are Earth-like
 *   since the landform gain.
 * - **The swap** (`replaceRelief`): the graph's feature list without the coarse relief, then
 *   the final relief appended, every reference to a feature id (parents, layers, nodes, salt
 *   flats, the chosen wonders) moved with it; the relief layer is the final one.
 * - **Names** from `rng(seed, "names").fork("relief")`, in id order, in the flavor of the
 *   feature's region (the land node nearest, from the land layer), never a name the graph
 *   already holds. The coarse relief's names were drawn first from the features' stream, so
 *   no other name changes.
 * - **On the tiles** (`peaksOnTiles`): each peak's top on the level-6 tiles' ground before any
 *   water, which is the same on every GPU (`TileSynthesizer.bare`, D-1010), within
 *   `SUMMIT_TILES.reach` of its highest global cell (`topOnTiles`, the summit's search of
 *   WP-2.85), the peak moved there with the tiles' height; a range's highest point follows.
 *
 * Deterministic: no randomness but the names' stream; ties break by cell index.
 */
import * as exact from '../../core/exact';
import { CubeGrid } from '../../core/cubeGrid';
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { earthElevation } from '../climate';
import { cellCenterDirection } from '../rivers';
import { highestSummit, peakSummit, topOnTiles, topsOnParts } from '../geology/landformSites';
import type { PartTiles, SightTiles, Summit } from '../geology/landformSites';
import { FEATURE_LAYER, FeatureKind } from '../graph/graph';
import type { FeatureLayer, FeatureList, WorldGraph } from '../graph/graph';
import { featureName } from '../names';
import type { WorldGiven } from '../graph/given';
import { CountryNames } from '../names/country';
import { LAND_FLAVORS } from '../names/flavors';
import { Toponymy } from '../names/toponymy';
import { FeatureBuilder } from './builder';
import { nearestSource } from './context';
import { extractReliefOn } from './relief';
import type { ReliefSurface } from './relief';

/** The kinds found on the final grid. */
export const FINAL_RELIEF_KINDS: readonly FeatureKind[] = [
  FeatureKind.Range,
  FeatureKind.Peak,
  FeatureKind.Hills,
  FeatureKind.Plain,
  FeatureKind.Plateau,
];

/**
 * A named peak on the final grid: at least `prominence` physical m over its key col and an
 * Earth-like elevation (reference m) of at least `height`.
 */
export const FINAL_PEAKS = { prominence: 500, height: 1000 };

export interface FinalReliefInput {
  /** The coarse graph: its grid's resolution, land layer, regions and names. */
  graph: WorldGraph;
  /** Global grid cells per face edge (a multiple of the graph's resolution). */
  n: number;
  /** Eroded physical height (m) per global cell. */
  height: Float32Array;
  /** Boundary uplift (reference m) per global cell. */
  uplift?: Float32Array;
  /** Mean valley floor (physical m) on any cube grid (the display maps'). */
  valleyFloor?: Float32Array;
  reliefScale: number;
  radius: number;
  seed: WorldSeed;
  /** The coarse grid, if the caller has one. */
  grid?: CubeGrid;
  /** What the world was given (P-059): its names for the relief. */
  given?: WorldGiven;
}

/** The final grid summarized on the coarse grid, and each coarse cell's highest global cell. */
export function finalReliefSurface(
  input: FinalReliefInput,
  grid: CubeGrid,
): { surface: ReliefSurface; topCell: Int32Array } {
  const m = grid.n;
  const n = input.n;
  if (n % m !== 0) throw new RangeError(`Global grid ${n} is no multiple of the coarse ${m}`);
  const k = n / m;
  const M = grid.cellCount;
  const top = new Float32Array(M).fill(-Infinity);
  const topCell = new Int32Array(M).fill(-1);
  const sum = new Float64Array(M);
  const lift = new Float64Array(M);
  const h = input.height;
  for (let f = 0; f < 6; f++)
    for (let j = 0; j < n; j++) {
      const row = (f * m + Math.floor(j / k)) * m;
      for (let i = 0; i < n; i++) {
        const g = (f * n + j) * n + i;
        const c = row + Math.floor(i / k);
        const z = h[g]!;
        sum[c] += z;
        if (input.uplift) lift[c] += input.uplift[g]!;
        // Ties keep the lowest global cell.
        if (z > top[c]!) {
          top[c] = z;
          topCell[c] = g;
        }
      }
    }
  const w = 1 / (k * k);
  const mean = new Float32Array(M);
  const uplift = input.uplift ? new Float32Array(M) : undefined;
  for (let c = 0; c < M; c++) {
    mean[c] = sum[c]! * w;
    if (uplift) uplift[c] = lift[c]! * w;
  }
  // The valley floor at each coarse cell's middle.
  const floor = new Float32Array(M);
  const vf = input.valleyFloor;
  const fn = vf ? Math.round(Math.sqrt(vf.length / 6)) : 0;
  if (vf && fn > 0)
    for (let c = 0; c < M; c++) {
      const f = grid.faceOf(c);
      const fi = Math.min(fn - 1, Math.floor(((grid.iOf(c) + 0.5) * fn) / m));
      const fj = Math.min(fn - 1, Math.floor(((grid.jOf(c) + 0.5) * fn) / m));
      floor[c] = vf[(f * fn + fj) * fn + fi]!;
    }
  const rs = input.reliefScale;
  // The classes' reference height: the mean's Earth-like elevation over the valley floor.
  const ref = new Float64Array(M);
  for (let c = 0; c < M; c++)
    ref[c] = vf ? earthElevation(mean[c]!, floor[c]!, rs) : Math.max(0, mean[c]!) / rs;
  // Reference slope: the steepest step to a 4-neighbor over the cell's size (landmasses.ts).
  const slope = new Float32Array(M);
  for (let c = 0; c < M; c++) {
    const run = Math.sqrt(grid.areas[c]!) * input.radius;
    let s = 0;
    for (let q = 0; q < 4; q++)
      s = Math.max(s, Math.abs(ref[grid.neighbors4[c * 4 + q]!]! - ref[c]!));
    slope[c] = s / run;
  }
  return {
    surface: {
      grid,
      radius: input.radius,
      height: top,
      mean,
      refAt: (c) => ref[c]!,
      slope,
      uplift,
      land: (c) => mean[c]! > 0,
      prominenceRef: (p) => p,
    },
    topCell,
  };
}

/** The land node nearest each coarse cell, from the graph's land layer and its features' regions. */
export function regionFromGraph(graph: WorldGraph, grid: CubeGrid): Int32Array {
  const f = graph.features;
  const land = f.layers.land;
  const src = new Int32Array(grid.cellCount).fill(-1);
  for (let c = 0; c < grid.cellCount; c++) {
    const id = land[c]!;
    if (id >= 0 && f.region[id]! >= 0) src[c] = f.region[id]!;
  }
  return nearestSource(grid, src, graph.radius).value;
}

export interface FinalRelief {
  /** The new relief features' ids in the graph's list. */
  ids: number[];
  /** Feature id of each peak's highest global cell: [feature, global cell]. */
  peaks: { feature: number; cell: number }[];
  /** How many relief features the coarse pass had, by kind. */
  replaced: number;
  timings: { stage: string; ms: number }[];
}

/**
 * Finds the relief on the final grid and swaps it into `graph` in place (see the module
 * comment). Peaks keep their global grid's heights until `peaksOnTiles`.
 */
export function applyFinalRelief(input: FinalReliefInput): FinalRelief {
  const timings: { stage: string; ms: number }[] = [];
  let t0 = performance.now();
  const lap = (stage: string) => {
    const now = performance.now();
    timings.push({ stage: `final relief: ${stage}`, ms: now - t0 });
    t0 = now;
  };
  const graph = input.graph;
  const grid =
    input.grid && input.grid.n === graph.resolution ? input.grid : new CubeGrid(graph.resolution);
  lap('coarse grid');
  const { surface, topCell } = finalReliefSurface(input, grid);
  const region = regionFromGraph(graph, grid);
  lap('surface');
  const fb = new FeatureBuilder(grid.cellCount);
  const peakCells = extractReliefOn(surface, fb, region, FINAL_PEAKS);
  lap('features');
  const before = graph.features;
  let replaced = 0;
  for (let i = 0; i < before.count; i++)
    if (FINAL_RELIEF_KINDS.includes(before.kind[i] as FeatureKind)) replaced++;
  const relief = fb.pack();
  const known = input.given && knownRelief(before, input.given);
  const offset = replaceRelief(graph, relief);
  nameRelief(graph, offset, input.seed, input.given, known);
  lap('swap and names');
  const peaks: { feature: number; cell: number }[] = [];
  let p = 0;
  for (let i = 0; i < relief.count; i++)
    if (relief.kind[i] === FeatureKind.Peak)
      peaks.push({ feature: offset + i, cell: topCell[peakCells[p++]!]! });
  // A peak stands on its highest global cell.
  const n = input.n;
  const f = graph.features;
  const d = new Vec3d();
  for (const pk of peaks) {
    cellCenterDirection(n, pk.cell, d);
    f.anchor[pk.feature * 3] = d.x;
    f.anchor[pk.feature * 3 + 1] = d.y;
    f.anchor[pk.feature * 3 + 2] = d.z;
    f.height[pk.feature] = input.height[pk.cell]!;
  }
  return {
    ids: Array.from({ length: relief.count }, (_, i) => offset + i),
    peaks,
    replaced,
    timings,
  };
}

/**
 * Swaps `relief` (records over the same coarse grid, ids from 0) for the graph's relief
 * features: the others keep their order, then the relief follows. Every feature id the graph
 * holds moves with its feature. Returns the first relief id.
 */
export function replaceRelief(graph: WorldGraph, relief: FeatureList): number {
  const old = graph.features;
  const keep: number[] = [];
  const map = new Int32Array(old.count).fill(-1);
  for (let i = 0; i < old.count; i++) {
    if (FINAL_RELIEF_KINDS.includes(old.kind[i] as FeatureKind)) continue;
    map[i] = keep.length;
    keep.push(i);
  }
  const offset = keep.length;
  const count = offset + relief.count;
  const move = (id: number) => (id >= 0 ? map[id]! : -1);
  const points = (f: FeatureList, i: number) => f.offsets[i + 1]! - f.offsets[i]!;
  let total = 0;
  for (const i of keep) total += points(old, i);
  for (let i = 0; i < relief.count; i++) total += points(relief, i);
  const out: FeatureList = {
    count,
    kind: new Uint8Array(count),
    importance: new Float32Array(count),
    anchor: new Float64Array(count * 3),
    extent: new Float32Array(count),
    size: new Float32Array(count),
    height: new Float32Array(count),
    measure: new Float32Array(count),
    parent: new Int32Array(count),
    region: new Int32Array(count),
    offsets: new Uint32Array(count + 1),
    points: new Float64Array(total * 3),
    layers: {
      land: old.layers.land.map(move) as Int16Array,
      water: old.layers.water.map(move) as Int16Array,
      relief: relief.layers.relief.map((id) => (id >= 0 ? id + offset : -1)) as Int16Array,
      cover: old.layers.cover.map(move) as Int16Array,
    },
    names: new Array<string>(count).fill(''),
  };
  let p = 0;
  const copy = (src: FeatureList, i: number, to: number, parent: number) => {
    out.kind[to] = src.kind[i]!;
    out.importance[to] = src.importance[i]!;
    out.anchor.set(src.anchor.subarray(i * 3, i * 3 + 3), to * 3);
    out.extent[to] = src.extent[i]!;
    out.size[to] = src.size[i]!;
    out.height[to] = src.height[i]!;
    out.measure[to] = src.measure[i]!;
    out.parent[to] = parent;
    out.region[to] = src.region[i]!;
    out.names[to] = src.names[i] ?? '';
    out.offsets[to] = p;
    const a = src.offsets[i]!;
    const b = src.offsets[i + 1]!;
    out.points.set(src.points.subarray(a * 3, b * 3), p * 3);
    p += b - a;
  };
  keep.forEach((i, to) => copy(old, i, to, move(old.parent[i]!)));
  for (let i = 0; i < relief.count; i++) {
    const parent = relief.parent[i]!;
    copy(relief, i, offset + i, parent >= 0 ? parent + offset : -1);
  }
  out.offsets[count] = p;
  // Layers of no relief kind hold no relief id.
  for (const layer of ['land', 'water', 'cover'] as FeatureLayer[])
    if (FINAL_RELIEF_KINDS.some((k) => FEATURE_LAYER[k] === layer))
      throw new Error(`relief in the ${layer} layer`);
  graph.features = out;
  for (const node of graph.nodes) node.feature = move(node.feature);
  for (const s of graph.saltFlats ?? []) s.feature = move(s.feature);
  graph.wonders = graph.wonders.map(move);
  return offset;
}

/** A height of the coarse pass that its people have a name for. */
interface KnownRelief {
  kind: number;
  name: string;
  at: Vec3d;
}

/** How far the erosion may have moved a height that still bears its name (m). */
const RECOGNIZED = 40e3;

function knownRelief(f: FeatureList, given: WorldGiven): KnownRelief[] {
  const out: KnownRelief[] = [];
  given.featureNames?.forEach((name, i) => {
    if (name && FINAL_RELIEF_KINDS.includes(f.kind[i] as FeatureKind))
      out.push({
        kind: f.kind[i]!,
        name,
        at: new Vec3d(f.anchor[i * 3]!, f.anchor[i * 3 + 1]!, f.anchor[i * 3 + 2]!),
      });
  });
  return out;
}

/** Gives each known name to the nearest feature of its kind from `offset` on, if one is near. */
function recognize(
  f: FeatureList,
  offset: number,
  known: readonly KnownRelief[],
  radius: number,
): void {
  const least = exact.cos(RECOGNIZED / radius);
  const pairs: { dot: number; k: number; i: number }[] = [];
  known.forEach(({ kind, at }, k) => {
    for (let i = offset; i < f.count; i++) {
      if (f.kind[i] !== kind) continue;
      const dot =
        at.x * f.anchor[i * 3]! + at.y * f.anchor[i * 3 + 1]! + at.z * f.anchor[i * 3 + 2]!;
      if (dot >= least) pairs.push({ dot, k, i });
    }
  });
  pairs.sort((a, b) => b.dot - a.dot || a.k - b.k || a.i - b.i);
  const used = new Set<number>();
  for (const { k, i } of pairs) {
    if (used.has(k) || f.names[i]) continue;
    used.add(k);
    f.names[i] = known[k]!.name;
  }
}

/**
 * Names the relief features from `offset` on: `rng(seed, "names").fork("relief")` in id order,
 * in the flavor of each one's region, never a name the graph already holds. In a given world the
 * heights its peoples knew before the erosion (`known`) keep their names, and the others are called
 * after the country they lie in (`CountryNames`).
 */
export function nameRelief(
  graph: WorldGraph,
  offset: number,
  seed: WorldSeed,
  given?: WorldGiven,
  known: readonly KnownRelief[] = [],
): void {
  const f = graph.features;
  recognize(f, offset, known, graph.radius);
  const taken = new Set<string>([
    ...f.names,
    ...graph.settlements.names,
    ...graph.routes.names,
    ...graph.bridges.names,
  ]);
  taken.delete('');
  const t = new Toponymy(rng(seed, 'names').fork('relief'));
  const flavorOf = (region: number) =>
    region >= 0 ? (graph.nodes[region]?.flavor ?? LAND_FLAVORS[0]!) : LAND_FLAVORS[0]!;
  const country = given?.cultures && new CountryNames(given, graph);
  for (let i = offset; i < f.count; i++) {
    if (f.names[i]) continue;
    country?.serve(t, f.anchor, i * 3);
    const info = { size: f.size[i]!, measure: f.measure[i]!, parent: f.parent[i]! };
    let name = featureName(t, f.kind[i] as FeatureKind, flavorOf(f.region[i]!), info);
    while (taken.has(name))
      name = featureName(t, f.kind[i] as FeatureKind, flavorOf(f.region[i]!), info);
    taken.add(name);
    f.names[i] = name;
  }
}

/** The tiles a peak's top is read from: the synthesizer's bare ones where it has them, in parts. */
export interface PeakTiles extends SightTiles, Partial<PartTiles> {
  bare?(keys: readonly TileKey[]): Promise<readonly { key: TileKey; height: Float32Array }[]>;
}

/** Each named peak's top on the tiles, by feature id. */
export type PeakTops = ReadonlyMap<number, { at: Vec3d; height: number }>;

/**
 * Where the peaks of a graph have their tops on the level-6 tiles' ground (`topOnTiles`), round
 * their anchors. It changes nothing, so a build may look while it makes something else.
 */
export async function topsOfPeaks(
  { features: f }: Pick<WorldGraph, 'features'>,
  synth: PeakTiles,
  radius: number,
): Promise<PeakTops> {
  const ground: SightTiles = { generate: (keys) => synth.bare?.(keys) ?? synth.generate(keys) };
  const ids = Array.from({ length: f.count }, (_, i) => i).filter(
    (i) => f.kind[i] === FeatureKind.Peak,
  );
  const anchors = ids.map(
    (i) => new Vec3d(f.anchor[i * 3]!, f.anchor[i * 3 + 1]!, f.anchor[i * 3 + 2]!),
  );
  const some = synth.bareParts
    ? await topsOnParts({ bareParts: synth.bareParts.bind(synth) }, anchors, radius)
    : [];
  const tops = new Map<number, { at: Vec3d; height: number }>();
  for (const [k, i] of ids.entries())
    tops.set(i, some[k] ?? (await topOnTiles(ground, anchors[k]!, radius)));
  return tops;
}

/**
 * The peaks on the tiles: each peak moved to its top there (`topsOfPeaks`, or those found before)
 * with the tiles' height; a range's highest point is at least its peaks'. Returns the peaks' lift
 * over the global grid (m), by feature id.
 */
export async function peaksOnTiles(
  graph: WorldGraph,
  synth: PeakTiles,
  radius: number,
  found?: PeakTops,
): Promise<Map<number, number>> {
  const f = graph.features;
  const tops = found ?? (await topsOfPeaks(graph, synth, radius));
  const lift = new Map<number, number>();
  for (let i = 0; i < f.count; i++) {
    if (f.kind[i] !== FeatureKind.Peak) continue;
    const top = tops.get(i)!;
    lift.set(i, top.height - f.height[i]!);
    f.anchor[i * 3] = top.at.x;
    f.anchor[i * 3 + 1] = top.at.y;
    f.anchor[i * 3 + 2] = top.at.z;
    f.height[i] = top.height;
    const r = f.parent[i]!;
    if (r >= 0) f.height[r] = Math.max(f.height[r]!, top.height);
  }
  return lift;
}

/** The named peak whose height is greatest (the tiles' once `peaksOnTiles` ran), or −1. */
export function highestPeak(f: FeatureList): number {
  let best = -1;
  for (let i = 0; i < f.count; i++)
    if (f.kind[i] === FeatureKind.Peak && (best < 0 || f.height[i]! > f.height[best]!)) best = i;
  return best;
}

/** `applyFinalRelief` on a global world (the app's and the tools' call). */
export function finalReliefOf(
  graph: WorldGraph,
  global: {
    n: number;
    height: Float32Array;
    uplift: Float32Array;
    finish: { display: { valleyFloor?: Float32Array } };
  },
  params: { reliefScale: number; radius: number; seed: WorldSeed },
  given?: WorldGiven,
): FinalRelief {
  return applyFinalRelief({
    graph,
    n: global.n,
    height: global.height,
    uplift: global.uplift,
    valleyFloor: global.finish.display.valleyFloor,
    reliefScale: params.reliefScale,
    radius: params.radius,
    seed: params.seed,
    given,
  });
}

/**
 * The world's highest summit for the places list: its highest named peak (`peakSummit`), or
 * the global grid's highest cell (`highestSummit`) in a world without one.
 */
export function namedSummit(
  graph: Pick<WorldGraph, 'features'>,
  height: Float32Array,
  n: number,
  radius: number,
): Summit | null {
  const f = graph.features;
  const hp = highestPeak(f);
  if (hp < 0) return highestSummit(height, n, radius);
  const at = new Vec3d(f.anchor[hp * 3]!, f.anchor[hp * 3 + 1]!, f.anchor[hp * 3 + 2]!);
  return peakSummit({ at, height: f.height[hp]!, name: f.names[hp] ?? '' }, height, n, radius);
}
