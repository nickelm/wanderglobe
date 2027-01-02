/**
 * Reads a `ParchmentSheet` from a world as it is at hand (WP-2.295): the finest data tiles, the
 * river index, the graph, the laid roads and paths, the fields and the settlements' plans. In steps,
 * so that whoever runs it holds the page for a few milliseconds at a time; it waits for nothing, and
 * notes in `lacks` what was not there.
 */
import { directionToCubeFace } from '../../../core/coords';
import type { CubeFaceUv } from '../../../core/coords';
import type { WorldSeed } from '../../../core/rng';
import {
  tileForDirection,
  tileKeyString,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { Biome } from '../../../world/biomes';
import {
  canopySeed,
  coniferShare,
  fieldAt,
  forestCover,
  treeStandAt,
  tropicalShare,
} from '../../../world/canopy';
import { earthElevation, LAPSE_RATE } from '../../../world/climate';
import {
  boundedCell,
  cellKey,
  cellPolygon,
  coarseCellOf,
  fieldSite,
  furlongRecord,
} from '../../../world/farmland';
import type { BoundedCell, FarmlandWorld } from '../../../world/farmland';
import { frameAt, toDir } from '../../../world/farmland/terraces';
import { MAX_BAKED_LEVEL } from '../../../world/gpu/tileSynth';
import type { TileData } from '../../../world/gpu/tileSynth';
import { FeatureKind, RoadClass } from '../../../world/graph/graph';
import type { WorldGraph } from '../../../world/graph/graph';
import { builtUpRadius } from '../../../world/graph/urban';
import type { Alignments } from '../../../world/networks/alignments';
import { STRUCTURE } from '../../../world/networks/alignment';
import { CLASS_KEYS, NETWORK } from '../../../world/networks/link';
import { lakeAt } from '../../../world/query/ground';
import { RIVER_SEGMENT_FIELDS } from '../../../world/riverIndex';
import { SettlementFrame } from '../../../world/settlements/frame';
import type { PackedPlan } from '../../../world/settlements/pack';
import { dataHeight } from '../../../world/tileSurface';
import { EX, EX_FLAGS, EXTRA_FIELDS } from '../../../world/water/types';
import { HouseSign, LineList, MarkSign, OpenSign, TreeSign, WayForm, WaySign } from './sheet';
import type { ParchmentLack, ParchmentSheet, PlaceSign, SheetName, SheetPlace } from './sheet';

/** What the map reads of a world. Everything answers at once with what there is. */
export interface ParchmentSources {
  radius: number;
  seed: WorldSeed;
  /** The physical relief's share of Earth's (the climate's lapse with height). */
  reliefScale: number;
  graph: WorldGraph;
  /** A finest data tile (level `MAX_BAKED_LEVEL`), or undefined where it is not loaded. */
  tile(key: TileKey): TileData | undefined;
  /** The coarse ground (m) where a tile is not loaded. */
  coarse(d: Readonly<Vec3d>): number;
  /** The ids of the rivers' and the streams' segments that reach a tile, and their two records. */
  riversOf(key: TileKey): readonly number[];
  segments(): { data: Float64Array; extra: Float32Array | null };
  /** (sea-level °C, half-range K, moisture, valley floor m) at a direction. */
  climate: ((d: Readonly<Vec3d>, out: Float32Array) => Float32Array) | null;
  /** The laid roads, tracks, paths and old ways. */
  ways: readonly Alignments[];
  /** More than 0 where ways near the middle are still to be laid. */
  unlaid(center: Readonly<Vec3d>, reach: number): number;
  farmland: FarmlandWorld | null;
  plan(settlement: number): PackedPlan | null;
  /** Old stones that are laid near the middle: a unit direction and a height (m) each. */
  stones(
    center: Readonly<Vec3d>,
    reach: number,
  ): readonly { dir: readonly number[]; height: number }[];
}

/** The ground's samples across the framed side, and how many more lie past it on each side. */
const GRID = 236;
const PAST = 6;
/** How far past the frame lines and places are read, as a share of its half side. */
const OVER = 1.1;
/** Fences, trees and the small things of a settlement are read on sheets up to this side (m). */
export const CLOSE_SIDE = 1800;

/** The length of a fence's, a hedge's or a dry wall's part (m). */
const FENCE_BAY = 2.4;

const cos = Math.cos;
const sin = Math.sin;

const WAY_OF: readonly WaySign[] = CLASS_KEYS.map((k) =>
  k === 'main'
    ? WaySign.Main
    : k === 'local' || k === 'mountainRoad'
      ? WaySign.Local
      : k === 'track'
        ? WaySign.Track
        : k === 'footpath'
          ? WaySign.Path
          : WaySign.Trail,
);

const HOUSE_SIGN: Record<string, HouseSign> = {
  shed: HouseSign.Shed,
  barn: HouseSign.Barn,
  storehouse: HouseSign.Barn,
  workshop: HouseSign.Craft,
  shop: HouseSign.Craft,
  inn: HouseSign.Inn,
  smithy: HouseSign.Smithy,
  mill: HouseSign.Mill,
  hall: HouseSign.Hall,
  guildhall: HouseSign.Hall,
  temple: HouseSign.Temple,
  shrine: HouseSign.Temple,
};
/** What is written beside a house without a name of its own, how much it matters, and its sign. */
const HOUSE_WORD: Record<string, [string, number, PlaceSign]> = {
  smithy: ['Smithy', 0.8, 'smithy'],
  inn: ['Inn', 0.85, 'inn'],
  guildhall: ['Guild House', 1, 'hall'],
  hall: ['Hall', 0.9, 'hall'],
  temple: ['Temple', 0.95, 'temple'],
  shrine: ['Shrine', 0.75, 'shrine'],
  mill: ['Mill', 0.7, 'mill'],
};
const MARK_OF: [RegExp, MarkSign][] = [
  [/^well/, MarkSign.Well],
  [/^fire-ring/, MarkSign.Fire],
  [/^market-stall/, MarkSign.Market],
  [/^tree:/, MarkSign.Tree],
  [/^practice-post/, MarkSign.Practice],
];

function openSignOf(biome: number): OpenSign {
  switch (biome) {
    case Biome.HotDesert:
    case Biome.FogDesert:
    case Biome.ColdDesert:
    case Biome.RedRockDesert:
    case Biome.RockyDesert:
      return OpenSign.Sand;
    case Biome.Wetland:
    case Biome.Mangrove:
      return OpenSign.Marsh;
    case Biome.IceSheet:
      return OpenSign.Ice;
    case Biome.Moorland:
    case Biome.Shrubland:
    case Biome.Tundra:
      return OpenSign.Heath;
    default:
      return OpenSign.None;
  }
}

export interface GatherAsk {
  /** A unit direction. */
  center: Readonly<Vec3d>;
  /** The framed side (m). */
  side: number;
}

/** Gathers the sheet; yields often, a fraction of a millisecond to a few apart. */
export function* gatherSheet(
  w: ParchmentSources,
  ask: GatherAsk,
  lacks: Set<ParchmentLack> = new Set(),
): Generator<void, ParchmentSheet> {
  const { side } = ask;
  const R = w.radius;
  const c = ask.center;
  const frame = new SettlementFrame([c.x, c.y, c.z], R);
  const half = side / 2;
  const reach = half * OVER;
  const inside = (x: number, y: number) => Math.abs(x) < reach && Math.abs(y) < reach;
  const at: [number, number, number] = [0, 0, 0];
  const d = new Vec3d();
  const dirOf = (x: number, y: number): Vec3d => {
    frame.toSphere(x, y, at);
    return d.set(at[0], at[1], at[2]);
  };

  // The ground and the water.
  const cell = side / GRID;
  const n = GRID + 1 + 2 * PAST;
  const height = new Float32Array(n * n);
  const depth = new Float32Array(n * n);
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const tiles = new Map<string, TileData | null>();
  const keys = new Map<string, TileKey>();
  const size = TILE_TEXELS << MAX_BAKED_LEVEL;
  let held: TileData | null = null;
  /** The tile under `q`, and its sample coordinates in `fx`, `fy`. */
  let fx = 0;
  let fy = 0;
  const tileAt = (q: Readonly<Vec3d>): TileData | null => {
    directionToCubeFace(q, uv);
    const tx = Math.min(size - 1, Math.floor(uv.u * size)) >> 8;
    const ty = Math.min(size - 1, Math.floor(uv.v * size)) >> 8;
    if (!held || held.key.face !== uv.face || held.key.x !== tx || held.key.y !== ty) {
      const k = tileForDirection(q, MAX_BAKED_LEVEL);
      const s = tileKeyString(k);
      let t = tiles.get(s);
      if (t === undefined) {
        t = w.tile(k) ?? null;
        tiles.set(s, t);
        keys.set(s, k);
        if (!t) lacks.add('ground');
      }
      held = t;
    }
    if (!held) return null;
    fx = uv.u * size - held.key.x * TILE_TEXELS;
    fy = uv.v * size - held.key.y * TILE_TEXELS;
    return held;
  };
  const lakeDepth = (t: TileData): number => {
    // Bilinear between the samples that have a lake; its shore is where the depth crosses zero.
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    let sum = 0;
    let wet = false;
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 2; i++) {
        const o =
          (Math.min(TILE_TEXELS + TILE_BORDER, y0 + j) + TILE_BORDER) * TILE_STRIDE +
          Math.min(TILE_TEXELS + TILE_BORDER, x0 + i) +
          TILE_BORDER;
        const l = lakeAt(t, x0 + i, y0 + j);
        const deep = l === null ? -2 : Math.max(-4, l - t.height[o]!);
        if (l !== null) wet = true;
        sum += deep * (i ? fx - x0 : 1 - fx + x0) * (j ? fy - y0 : 1 - fy + y0);
      }
    return wet ? sum : -2;
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const q = dirOf((i - (n - 1) / 2) * cell, (j - (n - 1) / 2) * cell);
      const t = tileAt(q);
      const h = t ? dataHeight(t, fx, fy) : w.coarse(q);
      const o = j * n + i;
      height[o] = h;
      depth[o] = Math.max(-h, t ? lakeDepth(t) : -2);
    }
    yield;
  }

  // Woods and open ground.
  const coverN = (n + 1) >> 1;
  const cover = new Float32Array(coverN * coverN);
  const treeSign = new Uint8Array(coverN * coverN);
  const openSign = new Uint8Array(coverN * coverN);
  const cSeed = canopySeed(w.seed);
  const climate = new Float32Array(4);
  let meanT = 9;
  for (let j = 0; j < coverN; j++) {
    for (let i = 0; i < coverN; i++) {
      const g = 2 * j * n + 2 * i;
      const o = j * coverN + i;
      if (depth[g]! > 0) continue;
      const q = dirOf((2 * i - (n - 1) / 2) * cell, (2 * j - (n - 1) / 2) * cell);
      const t = tileAt(q);
      if (!t) continue;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const m = (a: number, b: number) =>
        t.material[(y0 + b + TILE_BORDER) * TILE_STRIDE + x0 + a + TILE_BORDER]!;
      const tx = fx - x0;
      const ty = fy - y0;
      const wood =
        ((m(0, 0) >>> 24) * (1 - tx) + (m(1, 0) >>> 24) * tx) * (1 - ty) +
        ((m(0, 1) >>> 24) * (1 - tx) + (m(1, 1) >>> 24) * tx) * ty;
      const biome = m(tx < 0.5 ? 0 : 1, ty < 0.5 ? 0 : 1) & 255;
      openSign[o] = openSignOf(biome);
      if (wood < 30) continue;
      const e = Math.min(n - 1, 2 * i + 1);
      const f = Math.min(n - 1, 2 * j + 1);
      const gx =
        (height[2 * j * n + e]! - height[2 * j * n + Math.max(0, 2 * i - 1)]!) / (2 * cell);
      const gy =
        (height[f * n + 2 * i]! - height[Math.max(0, 2 * j - 1) * n + 2 * i]!) / (2 * cell);
      const [px, py, pz] = [q.x * R, q.y * R, q.z * R];
      cover[o] = forestCover(px, py, pz, wood / 255, Math.sqrt(gx * gx + gy * gy), cSeed);
      if (cover[o]! <= 0.2) continue;
      if (w.climate && (i & 7) === 0) {
        w.climate(q, climate);
        meanT = climate[0]! - earthElevation(height[g]!, climate[3]!, w.reliefScale) * LAPSE_RATE;
      }
      const tropical = tropicalShare(meanT);
      treeSign[o] =
        biome === Biome.Savanna
          ? TreeSign.Acacia
          : treeStandAt(px, py, pz, coniferShare(meanT), tropical, cSeed, 0.5).conifer
            ? TreeSign.Conifer
            : tropical > 0.5
              ? TreeSign.Palm
              : TreeSign.Broadleaf;
    }
    yield;
  }

  // Rivers and streams, chained from their segments.
  const rivers = new LineList();
  const riverWidth: number[] = [];
  const riverDry: number[] = [];
  const falls: number[] = [];
  const ids = new Set<number>();
  for (const [s, k] of keys) {
    if (!tiles.get(s)) lacks.add('streams');
    for (const id of w.riversOf(k)) ids.add(id);
    yield;
  }
  {
    const { data, extra } = w.segments();
    const F = RIVER_SEGMENT_FIELDS;
    let last = -1;
    let dry = 0;
    let widths: number[] = [];
    const end = () => {
      if (rivers.open === 0) return;
      if (rivers.end()) {
        riverWidth.push(...widths);
        riverDry.push(dry);
      }
      widths = [];
      last = -1;
    };
    let seen = 0;
    for (const id of [...ids].sort((a, b) => a - b)) {
      if (++seen % 500 === 0) yield;
      const o = id * F;
      const [ax, ay] = frame.toPlane(data[o]!, data[o + 1]!, data[o + 2]!);
      const [bx, by] = frame.toPlane(data[o + 3]!, data[o + 4]!, data[o + 5]!);
      const flags = extra ? extra[id * EXTRA_FIELDS + EX.type]! : 0;
      const far =
        Math.max(ax, bx) < -reach ||
        Math.min(ax, bx) > reach ||
        Math.max(ay, by) < -reach ||
        Math.min(ay, by) > reach;
      if (far || (flags & EX_FLAGS.drowned) !== 0) {
        end();
        continue;
      }
      if ((flags & EX_FLAGS.fall) !== 0 && inside(ax, ay))
        falls.push(ax, ay, Math.max(0, data[o + 10]! - data[o + 11]!));
      const joined =
        last === id - 1 &&
        data[o] === data[o - F + 3] &&
        data[o + 1] === data[o - F + 4] &&
        data[o + 2] === data[o - F + 5];
      if (!joined) {
        end();
        rivers.point(ax, ay);
        widths.push(data[o + 6]!);
        dry = (flags & EX_FLAGS.dry) !== 0 ? 1 : 0;
      }
      rivers.point(bx, by);
      widths.push(data[o + 7]!);
      last = id;
    }
    end();
  }
  yield;

  // The ways as they are laid.
  const ways = new LineList();
  const waySign: number[] = [];
  const wayForm: number[] = [];
  const exits: WayExit[] = [];
  const endWay = (sign: number, form: number) => {
    if (ways.end()) {
      waySign.push(sign);
      wayForm.push(form);
    }
  };
  let laidRoads = 0;
  const far2 = ((reach * 1.5 + 400) / R) ** 2;
  for (const al of w.ways) {
    for (let k = 0; k < al.count; k++) {
      if ((k & 255) === 255) yield;
      if (al.network[k] === NETWORK.Road) laidRoads++;
      const from = al.offsets[k]!;
      const to = al.offsets[k + 1]!;
      // A look at every 24th point first: points lie some 10 to 30 m apart.
      const [ox, oy, oz] = [al.origin[k * 3]!, al.origin[k * 3 + 1]!, al.origin[k * 3 + 2]!];
      const off2 = (i: number) => {
        const x = (ox + al.offset[i * 3]!) / al.radius - c.x;
        const y = (oy + al.offset[i * 3 + 1]!) / al.radius - c.y;
        const z = (oz + al.offset[i * 3 + 2]!) / al.radius - c.z;
        return x * x + y * y + z * z;
      };
      let near = false;
      for (let i = from; i < to && !near; i += 24) near = off2(i) < far2;
      if (!near && to > from) near = off2(to - 1) < far2;
      if (!near) continue;
      let sign = -1;
      let form: number = WayForm.Ground;
      let px = 0;
      let py = 0;
      const exit: { in: number[] | null; out: number[] | null } = { in: null, out: null };
      let first = true;
      let framed = false;
      for (let i = from; i < to; i++) {
        const [x, y] = frame.toPlane(
          ox + al.offset[i * 3]!,
          oy + al.offset[i * 3 + 1]!,
          oz + al.offset[i * 3 + 2]!,
        );
        const st = al.structure[i]!;
        const drawn = inside(x, y);
        const s2 =
          al.network[k] === NETWORK.Old ? WaySign.Old : (WAY_OF[al.cls[i]!] ?? WaySign.Path);
        const f2 =
          st === STRUCTURE.Tunnel
            ? WayForm.Tunnel
            : st === STRUCTURE.Bridge || st === STRUCTURE.Arches
              ? WayForm.Bridge
              : st === STRUCTURE.Sea
                ? WayForm.Water
                : WayForm.Ground;
        if (ways.open > 0 && (!drawn || s2 !== sign || f2 !== form)) {
          if (drawn) ways.point(x, y);
          endWay(sign, form);
          if (drawn) ways.point(px, py);
        }
        if (drawn) {
          ways.point(x, y);
          sign = s2;
          form = f2;
        }
        const now = Math.abs(x) < half && Math.abs(y) < half;
        if (now && !framed && !first && !exit.in) exit.in = [x, y];
        if (!now && framed) exit.out = [px, py];
        if (now) exit.out = null;
        framed = now;
        first = false;
        px = x;
        py = y;
      }
      if (ways.open > 0) endWay(sign, form);
      const net = al.network[k]!;
      if (net === NETWORK.Road || net === NETWORK.Track) {
        const line = al.line[k]!;
        if (exit.in) exits.push({ x: exit.in[0]!, y: exit.in[1]!, net, line, on: false });
        if (exit.out) exits.push({ x: exit.out[0]!, y: exit.out[1]!, net, line, on: true });
      }
      yield;
    }
  }
  if (laidRoads === 0 && w.graph.roads.offsets.length > 1) {
    // No road is laid: the graph's coarse lines stand in.
    lacks.add('roads');
    const g = w.graph.roads;
    for (let k = 0; k + 1 < g.offsets.length; k++) {
      if ((k & 255) === 255) yield;
      for (let i = g.offsets[k]!; i < g.offsets[k + 1]!; i++) {
        d.set(g.points[i * 3]!, g.points[i * 3 + 1]!, g.points[i * 3 + 2]!);
        if (d.distanceTo(c) * R > side + 6000) {
          if (ways.open)
            endWay(g.roadClass[k] === RoadClass.Main ? WaySign.Main : WaySign.Local, 0);
          continue;
        }
        const [x, y] = frame.toPlane(d.x, d.y, d.z);
        ways.point(x, y);
      }
      if (ways.open) endWay(g.roadClass[k] === RoadClass.Main ? WaySign.Main : WaySign.Local, 0);
    }
  }
  if (w.unlaid(c, reach) > 0) lacks.add('paths');
  yield;

  // The settlements.
  const s = w.graph.settlements;
  const places: SheetPlace[] = [];
  const close = side <= CLOSE_SIDE;
  const near2 = ((reach * 1.45 + 900) / R) ** 2;
  for (let i = 0; i < s.names.length; i++) {
    if ((i & 4095) === 4095) yield;
    const [x, y, z] = [s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!];
    if ((x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2 > near2) continue;
    const people = s.population[i]!;
    const radius = builtUpRadius(people);
    const [px, py] = frame.toPlane(x, y, z);
    if (Math.abs(px) > reach + radius || Math.abs(py) > reach + radius) continue;
    const plan = w.plan(i);
    if (!plan) lacks.add('plans');
    const tier = people > 10_000 ? 0 : people > 1000 ? 1 : people >= 100 ? 2 : 3;
    places.push(placeOf({ name: s.names[i]!, tier, x: px, y: py, radius }, plan, frame, R, close));
    yield;
  }

  // The fields round them.
  const fields = new LineList();
  const furrows: number[] = [];
  const fieldEdge: number[] = [];
  if (w.farmland && places.length > 0) {
    const farm = w.farmland;
    const cells = new Map<string, [number, number, number]>();
    const step = 110;
    const m = Math.ceil(reach / step);
    let count = 0;
    for (let j = -m; j <= m; j++)
      for (let i = -m; i <= m; i++) {
        const [x, y] = [i * step, j * step];
        if (!places.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < 1900 ** 2)) continue;
        const q = dirOf(x, y);
        const f = fieldAt(q.x * R, q.y * R, q.z * R, farm.fieldSeed);
        cells.set(cellKey(f.cell), f.cell);
        if (++count % 64 === 0) yield;
      }
    const kept = new Map<string, BoundedCell | null>();
    for (const f of cells.values()) {
      yield;
      const bound = boundedCell(f, farm, kept);
      const open = bound ? null : furlongRecord(f, farm);
      if (!bound && (!open || open === 'pending')) continue;
      const site = new Vec3d(...centerOf(f, farm.fieldSeed));
      const local = frameAt(site);
      const poly = cellPolygon(f, farm.fieldSeed, local, R);
      if (poly.length < 6) continue;
      for (let k = 0; k < poly.length; k += 2) {
        const q = toDir(local, poly[k]!, poly[k + 1]!, R, d);
        const [x, y] = frame.toPlane(q.x, q.y, q.z);
        fields.point(x, y);
      }
      if (!fields.end(3)) continue;
      if (open && open !== 'pending') {
        const [ex, ey] = [frame.east, frame.north];
        const e = open.e2;
        furrows.push(
          Math.atan2(
            e.x * ey[0] + e.y * ey[1] + e.z * ey[2],
            e.x * ex[0] + e.y * ex[1] + e.z * ex[2],
          ),
        );
        fieldEdge.push(0);
      } else {
        furrows.push(NaN);
        fieldEdge.push(bound!.style === 1 ? 1 : 2);
      }
    }
  }
  yield;

  // Old stones, and the names.
  const stones: number[] = [];
  for (const k of w.stones(c, reach * 1.5)) {
    const [x, y] = frame.toPlane(k.dir[0]!, k.dir[1]!, k.dir[2]!);
    if (inside(x, y)) stones.push(x, y, k.height);
  }
  const names = featureNames(w.graph, frame, c, R, half);
  yield;
  names.push(
    ...areaNames(w.graph, dirOf, half, (x, y) => {
      const i = Math.round(x / cell + (n - 1) / 2);
      const j = Math.round(y / cell + (n - 1) / 2);
      return depth[j * n + i]!;
    }),
  );
  yield;
  names.push(...wayNames(w.graph, exits, frame, half));
  return {
    seed: String(w.seed),
    side,
    n,
    cell,
    height,
    depth,
    coverN,
    cover,
    treeSign,
    openSign,
    rivers: rivers.done(),
    riverWidth: Float32Array.from(riverWidth),
    riverDry: Uint8Array.from(riverDry),
    falls: Float32Array.from(falls),
    ways: ways.done(),
    waySign: Uint8Array.from(waySign),
    wayForm: Uint8Array.from(wayForm),
    fields: fields.done(),
    furrows: Float32Array.from(furrows),
    fieldEdge: Uint8Array.from(fieldEdge),
    places,
    stones: Float32Array.from(stones),
    names,
    // The caller's; `parchmentMap` sets them.
    marks: [],
  };
}

function centerOf(cell: readonly number[], seed: number): [number, number, number] {
  const p = fieldSite(cell, seed).normalize();
  return [p.x, p.y, p.z];
}

const NAME_SIGN: Partial<Record<number, SheetName['sign']>> = {
  [FeatureKind.River]: 'river',
  [FeatureKind.Lake]: 'water',
  [FeatureKind.Bay]: 'water',
  [FeatureKind.Strait]: 'water',
  [FeatureKind.Peak]: 'peak',
  [FeatureKind.Hills]: 'land',
  [FeatureKind.Range]: 'land',
  [FeatureKind.Forest]: 'land',
  [FeatureKind.Wetland]: 'land',
  [FeatureKind.Island]: 'land',
  [FeatureKind.SaltFlat]: 'land',
  [FeatureKind.Wonder]: 'sign',
};

/** The named things of the land within the frame. */
function featureNames(
  graph: WorldGraph,
  frame: SettlementFrame,
  c: Readonly<Vec3d>,
  R: number,
  half: number,
): SheetName[] {
  const out: SheetName[] = [];
  const f = graph.features;
  for (let k = 0; k < f.count; k++) {
    const sign = NAME_SIGN[f.kind[k]!];
    const text = f.names[k];
    if (!sign || !text) continue;
    const weight = f.importance[k]!;
    if (sign === 'river') {
      let line: number[] = [];
      let best: number[] = [];
      const end = () => {
        if (line.length > best.length) best = line;
        line = [];
      };
      for (let i = f.offsets[k]!; i < f.offsets[k + 1]!; i++) {
        const [px, py, pz] = [f.points[i * 3]!, f.points[i * 3 + 1]!, f.points[i * 3 + 2]!];
        if (px * c.x + py * c.y + pz * c.z < 0.99) {
          end();
          continue;
        }
        const [x, y] = frame.toPlane(px, py, pz);
        if (Math.abs(x) > half + 2500 || Math.abs(y) > half + 2500) end();
        else line.push(x, y);
      }
      end();
      if (best.length >= 4) {
        const mid = Math.floor(best.length / 4) * 2;
        out.push({
          text,
          sign,
          x: best[mid]!,
          y: best[mid + 1]!,
          weight,
          line: Float32Array.from(best),
        });
      }
      continue;
    }
    const [ax, ay, az] = [f.anchor[k * 3]!, f.anchor[k * 3 + 1]!, f.anchor[k * 3 + 2]!];
    if (ax * c.x + ay * c.y + az * c.z < 1 - (half * half * 2.2) / (2 * R * R)) continue;
    const [x, y] = frame.toPlane(ax, ay, az);
    if (Math.abs(x) < half * 0.94 && Math.abs(y) < half * 0.94)
      out.push({ text, sign, x, y, weight });
  }
  return out;
}

/** A settlement in the sheet's plane. */
function placeOf(
  p: Pick<SheetPlace, 'name' | 'tier' | 'x' | 'y' | 'radius'>,
  plan: PackedPlan | null,
  frame: SettlementFrame,
  R: number,
  close: boolean,
): SheetPlace {
  const streets = new LineList();
  const half: number[] = [];
  const plots = new LineList();
  const use: number[] = [];
  const walls = new LineList();
  const houses: number[] = [];
  const fences: number[] = [];
  const towers: number[] = [];
  const gates: number[] = [];
  const jetties: number[] = [];
  const marks: number[] = [];
  const words: SheetPlace['words'] = [];
  const g = plan?.grown?.grown ?? null;
  let palisade = false;
  let radius = p.radius;
  if (plan) {
    const own = new SettlementFrame(plan.center, R);
    const at: [number, number, number] = [0, 0, 0];
    const to = (x: number, y: number): [number, number] => {
      own.toSphere(x, y, at);
      return frame.toPlane(at[0], at[1], at[2]);
    };
    // The two planes' norths differ by the meridians' convergence between them.
    const [nx, ny] = to(0, 1000);
    const [zx, zy] = to(0, 0);
    const turn = Math.atan2(ny - zy, nx - zx) - Math.PI / 2;
    const add = (l: LineList, pts: ArrayLike<number>, least = 2): boolean => {
      for (let i = 0; i + 1 < pts.length; i += 2) l.point(...to(pts[i]!, pts[i + 1]!));
      return l.end(least);
    };
    const roof = (x: number, y: number, a: number, hl: number, hw: number, sign: number) => {
      const [X, Y] = to(x, y);
      houses.push(X, Y, cos(a + turn), sin(a + turn), hl, hw, sign);
    };
    if (g) {
      g.houses.forEach((h) => {
        if (h.state === 'burnt' || h.state === 'ruined') return;
        const sign = HOUSE_SIGN[h.type] ?? HouseSign.House;
        const across = h.gableFront ? Math.PI / 2 : 0;
        const [hl, hw] = h.gableFront ? [h.halfWidth, h.halfLength] : [h.halfLength, h.halfWidth];
        if (h.wing) {
          const wing = h.wing;
          const ca = cos(h.angle);
          const sa = sin(h.angle);
          roof(
            h.x + wing.u * ca - wing.v * sa,
            h.y + wing.u * sa + wing.v * ca,
            h.angle + across + Math.PI / 2,
            wing.halfLength,
            wing.halfWidth,
            sign,
          );
        }
        roof(h.x, h.y, h.angle + across, hl, hw, sign);
        const word = HOUSE_WORD[h.type];
        if (word) {
          const [x, y] = to(h.x, h.y);
          const text = h.name ? h.name.replace(/^the /, 'The ') : word[0];
          words.push({ x, y, text, weight: word[1], sign: word[2] });
        }
      });
      g.plots.forEach((q) => {
        if (q.use === 'burnt') return;
        const ring = Array.isArray(q.polygon) ? (q.polygon as ArrayLike<number>) : [];
        if (add(plots, ring, 3))
          use.push(
            q.use === 'garden' || q.use === 'orchard'
              ? 1
              : q.use === 'market' || q.use === 'quay'
                ? 2
                : 0,
          );
      });
      palisade = g.palisade ?? false;
      for (const j of g.harbor?.jetties ?? []) {
        const a = to(j.x0, j.y0);
        const b = to(j.x1, j.y1);
        jetties.push(a[0], a[1], b[0], b[1], j.halfWidth);
      }
      for (const q of g.props) {
        const mark = MARK_OF.find(([re]) => re.test(q.part));
        if (mark && (close || mark[1] === MarkSign.Well)) marks.push(...to(q.x, q.y), mark[1]);
        else if (close && /^(fence-|hedge-bay|dry-wall)/.test(q.part)) {
          const kind = q.part === 'hedge-bay' ? 1 : q.part.startsWith('dry') ? 2 : 0;
          const long = (FENCE_BAY * q.stretch) / 2;
          const [ux, uy] = [cos(q.angle) * long, sin(q.angle) * long];
          const a = to(q.x - ux, q.y - uy);
          const b = to(q.x + ux, q.y + uy);
          fences.push(a[0], a[1], b[0], b[1], kind);
        }
      }
    } else {
      const b = plan.buildings;
      for (let i = 0; i + 15 < b.length; i += 16)
        roof(
          b[i]!,
          b[i + 1]!,
          b[i + 2]!,
          b[i + 3]!,
          b[i + 4]!,
          b[i + 12]! >= 0 && b[i + 11] === 6 ? HouseSign.Hall : HouseSign.House,
        );
    }
    for (let i = 0; i + 1 < plan.streetOffsets.length; i++) {
      const a = plan.streetOffsets[i]!;
      const e = plan.streetOffsets[i + 1]!;
      // The offsets count values of `streetPoints`.
      if (add(streets, plan.streetPoints.subarray(a, e)))
        half.push(g?.streets[i]?.halfWidth ?? [7, 6, 4, 3, 1.5, 1.5][plan.streetKinds[i]!] ?? 3);
    }
    if (plan.wall) {
      for (const k of plan.wall.sections) add(walls, k.points);
      for (const t of plan.wall.towers) towers.push(...to(t.x, t.y), t.size);
      for (const t of plan.wall.gates) gates.push(...to(t.x, t.y), t.angle + turn, t.halfLength);
    }
    for (const l of plan.landmarks) {
      if (!g && l.kind === 7) marks.push(...to(l.x, l.y), MarkSign.Well);
      if (!g && l.name) {
        const [x, y] = to(l.x, l.y);
        words.push({ x, y, text: l.name.replace(/^the /, ''), weight: 0.6, sign: null });
      }
    }
    for (let i = 0; i < houses.length; i += 7)
      radius = Math.max(radius, Math.hypot(houses[i]! - p.x, houses[i + 1]! - p.y) + 8);
  }
  return {
    ...p,
    radius,
    planned: plan !== null,
    houses: Float32Array.from(houses),
    streets: streets.done(),
    streetHalf: Float32Array.from(half),
    plots: plots.done(),
    plotUse: Uint8Array.from(use),
    fences: Float32Array.from(fences),
    walls: walls.done(),
    palisade,
    towers: Float32Array.from(towers),
    gates: Float32Array.from(gates),
    jetties: Float32Array.from(jetties),
    marks: Float32Array.from(marks),
    words,
  };
}

/** The wood, the plain or the hills most of the sheet lies in, and the sea or lake it looks on. */
function areaNames(
  graph: WorldGraph,
  dirOf: (x: number, y: number) => Vec3d,
  half: number,
  depth: (x: number, y: number) => number,
): SheetName[] {
  const f = graph.features;
  const N = graph.resolution;
  const M = 5;
  const wet: [number, number][] = [];
  const found = new Map<number, { x: number; y: number; n: number }>();
  let dry = 0;
  for (let j = -M; j <= M; j++)
    for (let i = -M; i <= M; i++) {
      const [x, y] = [(i / (M + 0.6)) * half, (j / (M + 0.6)) * half];
      if (depth(x, y) > 0) {
        wet.push([x, y]);
        continue;
      }
      dry++;
      const at = coarseCellOf(dirOf(x, y), N);
      for (const layer of ['relief', 'cover'] as const) {
        const id = f.layers[layer][at]!;
        if (id < 0) continue;
        const e = found.get(id) ?? { x: 0, y: 0, n: 0 };
        found.set(id, { x: e.x + x, y: e.y + y, n: e.n + 1 });
      }
    }
  const out: SheetName[] = [];
  for (const [id, e] of [...found].sort((a, b) => b[1].n - a[1].n).slice(0, 1))
    if (e.n > 0.3 * dry && f.names[id])
      out.push({ text: f.names[id]!, sign: 'area', x: e.x / e.n, y: e.y / e.n, weight: 0.2 });
  // The water's name stands where the water is widest.
  if (wet.length > 12) {
    let best: [number, number] = wet[0]!;
    let most = -1;
    for (const [x, y] of wet) {
      let room = half - Math.max(Math.abs(x), Math.abs(y)) * 0.6;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * 2 * Math.PI;
        for (let d = half / 8; d < room; d += half / 10) {
          const [qx, qy] = [x + d * cos(a), y + d * sin(a)];
          if (Math.abs(qx) < half && Math.abs(qy) < half && depth(qx, qy) <= 0) room = d;
        }
      }
      if (room > most) {
        most = room;
        best = [x, y];
      }
    }
    for (let d = 0; d <= 12_000; d += 2000) {
      let id = -1;
      for (let k = 0; k < (d ? 8 : 1) && id < 0; k++) {
        const a = (k / 8) * 2 * Math.PI;
        id = f.layers.water[coarseCellOf(dirOf(best[0] + d * cos(a), best[1] + d * sin(a)), N)]!;
      }
      if (id < 0) continue;
      if (f.names[id])
        out.push({ text: f.names[id]!, sign: 'sea', x: best[0], y: best[1], weight: 0.9 });
      break;
    }
  }
  return out;
}

/** Where a way leaves the framed ground, and its line in the graph; `on`: toward that line's end. */
interface WayExit {
  x: number;
  y: number;
  net: number;
  line: number;
  on: boolean;
}

/** Where the ways that leave the sheet lead: the first settlement along each. */
function wayNames(
  graph: WorldGraph,
  exits: readonly WayExit[],
  frame: SettlementFrame,
  half: number,
): SheetName[] {
  const s = graph.settlements;
  const towns = new Map<number, number>();
  s.cells.forEach((cell, i) => {
    const had = towns.get(cell);
    if (had === undefined || s.population[i]! > s.population[had]!) towns.set(cell, i);
  });
  const { roads, tracks } = graph;
  const lines = new Map<number, number[]>();
  if (exits.length > 0)
    for (let k = 0; k + 1 < roads.offsets.length; k++)
      for (let i = roads.offsets[k]!; i < roads.offsets[k + 1]!; i++) {
        const c = roads.cells[i]!;
        const l = lines.get(c);
        if (!l) lines.set(c, [k]);
        else if (l[l.length - 1] !== k) l.push(k);
      }
  const outside = (i: number) => {
    const [x, y] = frame.toPlane(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!);
    return Math.abs(x) > half || Math.abs(y) > half;
  };
  const townAt = (cell: number): number => {
    const i = towns.get(cell);
    return i !== undefined && outside(i) ? i : -1;
  };
  const out: SheetName[] = [];
  const said = new Set<string>();
  for (const e of exits) {
    const g = e.net === NETWORK.Road ? roads : tracks;
    const a = g.offsets[e.line];
    const b = g.offsets[e.line + 1];
    if (a === undefined || b === undefined) continue;
    // From the line's point nearest the sheet outward.
    let from = a;
    let near = Infinity;
    for (let i = a; i < b; i++) {
      const [x, y] = frame.toPlane(g.points[i * 3]!, g.points[i * 3 + 1]!, g.points[i * 3 + 2]!);
      const d = Math.hypot(x - e.x, y - e.y);
      if (d < near) {
        near = d;
        from = i;
      }
    }
    let town: number;
    const walk = (i: number, step: number, last: number, q: typeof roads): number => {
      for (; i !== last + step; i += step) {
        const t = townAt(q.cells[i]!);
        if (t >= 0) return t;
      }
      return -1;
    };
    town = e.on ? walk(from, 1, b - 1, g) : walk(from, -1, a, g);
    // Past the line's end: on along the roads from there, the fewest joints first.
    const end = g.cells[e.on ? b - 1 : a]!;
    const seen = new Set<number>(e.net === NETWORK.Road ? [e.line] : []);
    let cells = [end];
    for (let hop = 0; hop < 4 && town < 0 && cells.length > 0; hop++) {
      const next: number[] = [];
      for (const c of cells)
        for (const k of lines.get(c) ?? []) {
          if (town >= 0 || seen.has(k)) continue;
          seen.add(k);
          const [p, q] = [roads.offsets[k]!, roads.offsets[k + 1]!];
          let at = p;
          while (at < q && roads.cells[at] !== c) at++;
          const t1 = walk(at, 1, q - 1, roads);
          const t2 = t1 < 0 ? walk(at, -1, p, roads) : -1;
          town = Math.max(t1, t2);
          next.push(roads.cells[p]!, roads.cells[q - 1]!);
        }
      cells = next;
    }
    const text = town >= 0 ? `to ${s.names[town]}` : '';
    if (!text || said.has(text)) continue;
    said.add(text);
    out.push({ text, sign: 'way', x: e.x * 0.95, y: e.y * 0.95, weight: 1 });
  }
  return out;
}
