/**
 * What a renderer or a game asks of the water, cell by cell (docs/water/water-data.md): where it
 * stands and how high, how deep it is, where it flows and how fast, how white and how muddy, how
 * far its edge lies and how much the tide moves it.
 *
 * `waterCells` fills the cells of any tile from the water plan's channels, the lakes and the sea.
 * The ground and the lakes' levels come from the caller through two functions, so the water fits
 * the ground that is drawn: a cell is wet only where its water stands over its ground, and its
 * depth is the difference. A channel's water ends where its section says (`channelSection.ts`).
 *
 * Every value is a pure function of the place and of the cells' size, so tiles of one level agree
 * where they meet. Each tile carries a border of its neighbors' cells for a renderer's filter.
 */
import * as exact from '../../core/exact';
import { CUBE_FACES, projectToCubeFace } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { RIVER_SEGMENT_FIELDS } from '../riverIndex';
import { CHANNEL_SECTION, hasSection, raggedEdge, rapidRock, threadDepth } from './channelSection';
import type { SectionSource } from './channelSection';
import { splineMapSampler } from './ground';
import { smoothstep } from './hydraulics';
import type { PoolFeature } from './poolSites';
import { ChannelType, channelTypeOf, EX, EX_FLAGS, EXTRA_FIELDS } from './types';
import type { WaterIndex } from './waterIndex';

/** `surface` and `level` where there is no water: a number a float holds exactly. */
export const NO_WATER = Math.fround(-1e30);

export const WaterKind = {
  Dry: 0,
  Sea: 1,
  Lake: 2,
  River: 3,
  Stream: 4,
  /** A cut-off loop: standing water. */
  Oxbow: 5,
  /** A pond, a crater lake or a hot spring (`pools.ts`). */
  Pool: 6,
  /** A desert's river bed: dry, but the water's own ground. */
  Wash: 7,
  /** Dry at the mean sea level and under water at the highest tide. */
  Intertidal: 8,
} as const;
export type WaterKind = (typeof WaterKind)[keyof typeof WaterKind];

export const WATER_DATA = {
  /** Cells per tile edge a renderer asks for by default. */
  size: 128,
  /** Cells of the neighbors round a tile's own. */
  border: 1,
  /** The shore's distance is known to this many cells. */
  shoreCells: 12,
  /** Cells read round a tile to find it: a cell is at least 0.707 of its nominal size. */
  pad: 18,
  /** The shallowest water over the ground that counts (m). */
  least: 0.01,
  /** `depth` on ground with no water near it (m, negative). */
  dryDepth: 50,
  /** Tide, ice and the sea's nearness are read at every so many cells. */
  node: 16,
  /** Speed across a channel: the greatest share of the section's mean. */
  fastest: 1.6,
  /** Speed left behind a bar or a boulder, and how far down it lasts (widths). */
  lee: 0.4,
  leeBar: 0.5,
  leeRock: 0.12,
  /** Suspended sediment (mg/l): the sea's and a lake's own, an ice-fed river's more. */
  sea: 1.5,
  lake: 2,
  ice: 150,
  /** Sediment (mg/l) the tide keeps up: in an estuary, and over the shallows per meter of range. */
  estuary: 160,
  shallows: 12,
  /** Over so many meters from a channel, ground the tide floods has the channel's sediment. */
  banks: 18,
  /**
   * A salt marsh's pools stand 0.25 m over the sea (`tileSynth.ts`). Water no higher than this (m)
   * is the sea's where its bed lies under the sea's level, and for so many cells on from there.
   */
  marsh: 0.3,
  joined: 16,
  /** A mouth's plume fades over this many meters per root of its flood (m³/s). */
  plume: 45,
  /** The sediment (mg/l) `turbidity` counts from and the one at which it is 1. */
  clear: 10,
  opaque: 4000,
};

/** A tile's cells. Arrays are `stride`² values, rows along v, each row along u; see `cellIndex`. */
export interface WaterCells {
  key: TileKey;
  /** Cells per tile edge, and the neighbors' cells on each side. */
  size: number;
  border: number;
  stride: number;
  /** The water's surface (m over the mean sea), `NO_WATER` where the cell is dry. */
  surface: Float32Array;
  /** `surface`, and on dry ground within `shoreCap` of water that water's level, for a filter. */
  level: Float32Array;
  /** Water over the ground (m); on dry ground how far it stands over `level`, negative. */
  depth: Float32Array;
  /** The flow (m/s) toward east and north. */
  flowEast: Float32Array;
  flowNorth: Float32Array;
  /** White water, 0 to 1. Runs on over dry ground beside the water, as `turbidity` does. */
  turbulence: Float32Array;
  /** 0 clear to 1 opaque mud: `sedimentOf` gives mg/l. */
  turbidity: Float32Array;
  /** Distance to the water's edge (m), positive in water, held within ± `shoreCap`. */
  shore: Float32Array;
  /** `WaterKind`. */
  kind: Uint8Array;
  shoreCap: number;
  /** The springs' tidal range (m) at the tile's corners: (0, 0), (1, 0), (0, 1), (1, 1) in (u, v). */
  range: Float32Array;
  /** Wet cells, the border's included. */
  wet: number;
}

export interface WaterDataInput {
  radius: number;
  /** The planned channels: `WaterIndex.source`. */
  source: SectionSource;
  /** The ground as it is drawn (m), through the one height function, sections included. */
  ground(d: Readonly<Vec3d>): number;
  /** A lake's level (m) at and near it; far below the ground elsewhere. */
  lake?(d: Readonly<Vec3d>): number;
  /** The small waters near a place (`WaterPools.near`), to tell ponds from lakes. */
  pools?(d: Readonly<Vec3d>, radius: number): readonly PoolFeature[];
  coast?: {
    tidalRange(d: Readonly<Vec3d>): number;
    heightAt(d: Readonly<Vec3d>): number;
  };
  /** How much ice feeds the rivers, 0 to 1. */
  ice?(d: Readonly<Vec3d>): number;
  /** Where rivers enter standing water (`waterMouths`). */
  mouths?: Float64Array;
  /** The tile's `waterNodes`, made elsewhere: `coast` and `ice` are then not asked. */
  nodes?: WaterNodes;
}

/** What a tile reads of the coast and the ice (`waterNodes`). */
export interface WaterNodes {
  /** Per node of a coarse lattice the tide's range (m), the ice's share and whether the sea is near. */
  values: Float64Array;
  /** The tide's range (m) at the tile's corners. */
  range: Float32Array;
  /** Whether the sea was looked for. */
  sea: boolean;
}

/** The input of a world's water, over a ground and its lakes. Make it once and keep it. */
export function waterDataInput(
  index: WaterIndex,
  radius: number,
  ground: (d: Readonly<Vec3d>) => number,
  lake?: (d: Readonly<Vec3d>) => number,
): WaterDataInput {
  const { coast, fields } = index.plan;
  const n = Math.round(Math.sqrt(fields.ice.length / 6));
  const ice = splineMapSampler(fields.ice, n);
  const { pools } = index;
  return {
    radius,
    source: index.source,
    ground,
    lake,
    pools: pools ? (d, r) => pools.near(d, r) : undefined,
    coast,
    ice,
    mouths: waterMouths(index.source, index.segments.count, coast, ice),
  };
}

/** `turbidity` of water with `c` mg/l of sediment. */
export function turbidityOf(c: number): number {
  const s = WATER_DATA;
  return Math.min(1, exact.log1p(Math.max(0, c) / s.clear) / exact.log1p(s.opaque / s.clear));
}

/** The sediment (mg/l) of a `turbidity`. */
export function sedimentOf(turbidity: number): number {
  const s = WATER_DATA;
  return s.clear * exact.expm1(turbidity * exact.log1p(s.opaque / s.clear));
}

/** Index of cell (i, j), each from −`border` to `size` + `border` − 1. */
export function cellIndex(c: Pick<WaterCells, 'border' | 'stride'>, i: number, j: number): number {
  return (j + c.border) * c.stride + i + c.border;
}

/** Unit direction of cell (i, j)'s center in a tile of `n` cells per edge. */
export function cellDirection(
  k: TileKey,
  n: number,
  i: number,
  j: number,
  out = new Vec3d(),
): Vec3d {
  const total = n * exact.pow(2, k.level);
  const f = CUBE_FACES[k.face]!;
  const su = exact.tan((Math.PI / 4) * ((2 * (k.x * n + i) + 1) / total - 1));
  const sv = exact.tan((Math.PI / 4) * ((2 * (k.y * n + j) + 1) / total - 1));
  return out.copy(f.normal).addScaled(f.uAxis, su).addScaled(f.vAxis, sv).normalize();
}

/** An empty set of cells for tile `k`. */
export function makeWaterCells(k: TileKey, n: number = WATER_DATA.size): WaterCells {
  const { border } = WATER_DATA;
  const stride = n + 2 * border;
  const make = () => new Float32Array(stride * stride);
  return {
    key: k,
    size: n,
    border,
    stride,
    surface: make(),
    level: make(),
    depth: make(),
    flowEast: make(),
    flowNorth: make(),
    turbulence: make(),
    turbidity: make(),
    shore: make(),
    kind: new Uint8Array(stride * stride),
    shoreCap: 0,
    range: new Float32Array(4),
    wet: 0,
  };
}

/** Words of a mouth: where a river enters standing water, its heading, and what it brings. */
const MO = {
  x: 0,
  y: 1,
  z: 2,
  tx: 3,
  ty: 4,
  tz: 5,
  level: 6,
  half: 7,
  speed: 8,
  /** Sediment (mg/l), and how far it reaches (m). */
  silt: 9,
  reach: 10,
} as const;
const MO_FIELDS = 11;

/** Whether segment `b` carries segment `a` on. */
function follows(d: Float64Array, a: number, b: number): boolean {
  const o = a * RIVER_SEGMENT_FIELDS;
  const q = b * RIVER_SEGMENT_FIELDS;
  return d[o + 3] === d[q] && d[o + 4] === d[q + 1] && d[o + 5] === d[q + 2];
}

/** The sediment (mg/l) the tide keeps up in a channel whose water stands at `level` m. */
function tidalMud(range: number, level: number): number {
  const share = 1 - Math.max(0, level) / (0.5 * range + 0.5);
  return share > 0 ? WATER_DATA.estuary * smoothstep(1, 3, range) * share : 0;
}

/**
 * The mouths of the first `count` segments of `source`, the global rivers: the ends of reaches at
 * the sea's level or at a lake. `waterCells` lets their water run on into it.
 */
export function waterMouths(
  source: SectionSource,
  count: number,
  coast?: WaterDataInput['coast'],
  ice?: WaterDataInput['ice'],
): Float64Array {
  const d = source.segments.data;
  const e = source.extra;
  const out: number[] = [];
  const p = new Vec3d();
  for (let id = 0; id < count; id++) {
    const type = e[id * EXTRA_FIELDS + EX.type]!;
    if (type & (EX_FLAGS.drowned | EX_FLAGS.dry | EX_FLAGS.stream)) continue;
    if (channelTypeOf(type) === ChannelType.Oxbow) continue;
    const o = id * RIVER_SEGMENT_FIELDS;
    const x = id * EXTRA_FIELDS;
    const on = id + 1 < count && follows(d, id, id + 1);
    p.set(d[o + 3]!, d[o + 4]!, d[o + 5]!);
    const level = d[o + 11]!;
    if (on ? hasSection(e, id + 1) : level > 0.5 || (coast && coast.heightAt(p) > 1)) continue;
    const t = new Vec3d(p.x - d[o]!, p.y - d[o + 1]!, p.z - d[o + 2]!).normalize();
    const silt =
      e[x + EX.silt]! +
      WATER_DATA.ice * smoothstep(0.5, 0.9, ice?.(p) ?? 0) +
      (level < 3 && coast ? tidalMud(coast.tidalRange(p), level) : 0);
    out.push(p.x, p.y, p.z, t.x, t.y, t.z, level, 0.5 * d[o + 7]!, e[x + EX.speed]!, silt);
    out.push(WATER_DATA.plume * Math.sqrt(e[x + EX.flood]!));
  }
  return Float64Array.from(out);
}

/** Words of a channel's segment as the cells read it. */
const CH = {
  a: 0,
  u: 3,
  len2: 6,
  /** Half-width, surface, depth, pattern clock, white water and sediment at both ends. */
  half: 7,
  surf: 9,
  depth: 11,
  turns: 13,
  white: 15,
  silt: 17,
  /** Speed at the upstream end, the middle and the downstream end. */
  speed: 19,
  phase: 22,
  braid: 23,
  /** Unit tangents at both ends. */
  ta: 24,
  tb: 27,
  type: 30,
  /** Which run of joined segments it belongs to. */
  chain: 31,
  /** 1 where nothing carries it on. */
  last: 32,
  /** The part of the lattice it lies in: columns and rows, first and last. */
  box: 33,
} as const;
const CH_FIELDS = 37;
const BLOCK = 4;
/** Cells past a channel's edge that read it. */
const BESIDE = 2.5;
/** The most channels told apart at a cell. */
const MOST = 24;

/** Working arrays, kept between tiles. */
class Work {
  readonly dir: Float64Array;
  readonly ground: Float32Array;
  readonly level: Float32Array;
  /** Distance past the edge of the nearest channel's water (m). */
  readonly past: Float32Array;
  readonly east: Float32Array;
  readonly north: Float32Array;
  readonly turb: Float32Array;
  readonly silt: Float32Array;
  /** The sediment of the tide's water over ground it may flood. */
  readonly tidal: Float32Array;
  readonly kind: Uint8Array;
  /** 1 where standing water is the sea's (`joinSea`). */
  readonly salt: Uint8Array;
  readonly near2: Float64Array;
  readonly nearest: Int32Array;
  readonly blocks: number[][];

  constructor(readonly width: number) {
    const n = width * width;
    const make = () => new Float32Array(n);
    this.dir = new Float64Array(3 * n);
    this.ground = make();
    this.level = make();
    this.past = make();
    this.east = make();
    this.north = make();
    this.turb = make();
    this.silt = make();
    this.tidal = make();
    this.kind = new Uint8Array(n);
    this.salt = new Uint8Array(n);
    this.near2 = new Float64Array(n);
    this.nearest = new Int32Array(n);
    this.blocks = Array.from({ length: exact.pow(Math.ceil(width / BLOCK), 2) }, () => []);
  }
}
let kept: Work | null = null;

/** Values at the nodes of a coarse lattice, fixed to the face: tide, ice, nearness of the sea. */
interface Nodes {
  at(field: number, c: number): number;
}

/**
 * The water in the `n`² cells of tile `k` and in the border round them. `out` is filled again when
 * it has the same size. Calls `input.ground` and `input.lake` for (n + 36)² directions.
 */
export function waterCells(
  k: TileKey,
  n: number,
  input: WaterDataInput,
  out: WaterCells = makeWaterCells(k, n),
): WaterCells {
  if (out.size !== n) throw new RangeError(`Cells for ${out.size}², not ${n}²`);
  const s = WATER_DATA;
  const R = input.radius;
  const W = n + 2 * s.pad;
  const w = (kept = kept?.width === W ? kept : new Work(W));
  const total = n * exact.pow(2, k.level);
  const cell = ((Math.PI / 2) * R) / total;
  const cap = s.shoreCells * cell;
  const X0 = k.x * n - s.pad;
  const Y0 = k.y * n - s.pad;
  const face = CUBE_FACES[k.face]!;
  const d = new Vec3d();

  // The cells' directions, the ground and the lakes.
  const tan = (g: number) => exact.tan((Math.PI / 4) * ((2 * g + 1) / total - 1));
  const tu = Float64Array.from({ length: W }, (_, i) => tan(X0 + i));
  let lowest = Infinity;
  for (let j = 0, c = 0; j < W; j++) {
    const tv = tan(Y0 + j);
    for (let i = 0; i < W; i++, c++) {
      const u = tu[i]!;
      d.x = face.normal.x + u * face.uAxis.x + tv * face.vAxis.x;
      d.y = face.normal.y + u * face.uAxis.y + tv * face.vAxis.y;
      d.z = face.normal.z + u * face.uAxis.z + tv * face.vAxis.z;
      d.scale(1 / Math.sqrt(1 + u * u + tv * tv));
      w.dir[3 * c] = d.x;
      w.dir[3 * c + 1] = d.y;
      w.dir[3 * c + 2] = d.z;
      const g = (w.ground[c] = input.ground(d));
      w.level[c] = input.lake ? input.lake(d) : NO_WATER;
      if (g < lowest) lowest = g;
    }
  }
  const made = input.nodes ?? waterNodes(k, n, input, lowest <= SEA_NEAR);
  const nodes = coarseNodes(made, X0, Y0, W, lowest);
  out.range.set(made.range);

  const channels = listChannels(k, input, w, W, cell, X0, Y0, total);
  const mouths = mouthsNear(k, n, input, cell);
  joinSea(w, W);
  readWater(input, w, W, channels, mouths, nodes, k, cell);
  const edge = shoreline(w, W, R, cap, cell, n);
  narrowChannels(w, W, R, channels, cap, cell, n);
  finish(out, k, w, W, cap, edge, nodes);
  return out;
}

/** The tidal range at the tile's corners. */
function corners(k: TileKey, input: Pick<WaterDataInput, 'coast'>, out: Float32Array): void {
  const f = CUBE_FACES[k.face]!;
  const size = exact.pow(2, k.level);
  const d = new Vec3d();
  for (let q = 0; q < 4; q++) {
    const su = exact.tan((Math.PI / 4) * ((2 * (k.x + (q & 1))) / size - 1));
    const sv = exact.tan((Math.PI / 4) * ((2 * (k.y + (q >> 1))) / size - 1));
    d.copy(f.normal).addScaled(f.uAxis, su).addScaled(f.vAxis, sv).normalize();
    out[q] = input.coast ? input.coast.tidalRange(d) : 0;
  }
}

/** Fields of the nodes. */
const NODE = { range: 0, ice: 1, sea: 2 } as const;

/** Only a tile with ground this low (m) asks whether the sea is near. */
const SEA_NEAR = 5;

/** The first node and the number of nodes of the working square's lattice, along one edge. */
function nodeSpan(X0: number, W: number): [number, number] {
  const first = Math.floor(X0 / WATER_DATA.node);
  return [first, Math.floor((X0 + W) / WATER_DATA.node) - first + 2];
}

/**
 * What tile `k`'s cells read of the coast and the ice; with `sea`, whether the sea is near each
 * node, which asks the coast's ground up to nine times a node.
 */
export function waterNodes(
  k: TileKey,
  n: number,
  input: Pick<WaterDataInput, 'coast' | 'ice' | 'radius'>,
  sea: boolean,
): WaterNodes {
  const step = WATER_DATA.node;
  const W = n + 2 * WATER_DATA.pad;
  const [gx, m] = nodeSpan(k.x * n - WATER_DATA.pad, W);
  const [gy] = nodeSpan(k.y * n - WATER_DATA.pad, W);
  const v = new Float64Array(3 * m * m);
  const d = new Vec3d();
  const p = new Vec3d();
  const { coast, ice, radius } = input;
  for (let b = 0; b < m; b++)
    for (let a = 0; a < m; a++) {
      const o = 3 * (b * m + a);
      cellDirection(k, n, (gx + a) * step - 0.5 - k.x * n, (gy + b) * step - 0.5 - k.y * n, d);
      v[o + NODE.range] = coast ? coast.tidalRange(d) : 0;
      v[o + NODE.ice] = ice ? ice(d) : 0;
      if (!coast || !sea) continue;
      // The tide reaches ground within 1.5 km of the sea.
      const side = new Vec3d(d.y, d.z, d.x).cross(d).normalize();
      const up = side.clone().cross(d);
      for (let q = 0; q < 9 && v[o + NODE.sea] === 0; q++) {
        const t = (Math.PI / 4) * q;
        const r = q === 8 ? 0 : 1500 / radius;
        p.copy(d)
          .addScaled(side, r * exact.cos(t))
          .addScaled(up, r * exact.sin(t));
        if (coast.heightAt(p.normalize()) < 0) v[o + NODE.sea] = 1;
      }
    }
  const range = new Float32Array(4);
  corners(k, input, range);
  return { values: v, range, sea };
}

/** The nodes' values at the cells of a working square whose ground is at least `lowest` m high. */
function coarseNodes(made: WaterNodes, X0: number, Y0: number, W: number, lowest: number): Nodes {
  const step = WATER_DATA.node;
  const [gx, m] = nodeSpan(X0, W);
  const [gy] = nodeSpan(Y0, W);
  const v = made.values;
  const low = lowest <= SEA_NEAR;
  if (low && !made.sea) throw new Error('The nodes of a tile by the sea came without the sea');
  return {
    at(field, c) {
      if (field === NODE.sea && !low) return 0;
      const x = (X0 + (c % W) + 0.5) / step - gx;
      const y = (Y0 + Math.floor(c / W) + 0.5) / step - gy;
      const a = Math.floor(x);
      const b = Math.floor(y);
      const o = 3 * (b * m + a) + field;
      const fx = x - a;
      const lo = v[o]! + (v[o + 3]! - v[o]!) * fx;
      const hi = v[o + 3 * m]! + (v[o + 3 * m + 3]! - v[o + 3 * m]!) * fx;
      return lo + (hi - lo) * (y - b);
    },
  };
}

/** How far from a tile `waterCells` asks for channels (m), with cells of `cell` m. */
export const channelMargin = (cell: number): number =>
  (WATER_DATA.pad + 1) * cell + CHANNEL_SECTION.widest;
/** How far from a tile's middle it asks for ponds (m). */
export const pondMargin = (n: number, cell: number): number =>
  0.82 * (n + 2 * WATER_DATA.pad) * cell + 1500;

/** The channels near the tile, joined end to end, and which of them each block of cells reads. */
function listChannels(
  k: TileKey,
  input: WaterDataInput,
  w: Work,
  W: number,
  cell: number,
  X0: number,
  Y0: number,
  total: number,
): Float64Array {
  const ids = input.source.forTile(k, channelMargin(cell), input.radius);
  // Read after the listing, which may build streams.
  const data = input.source.segments.data;
  const count = input.source.segments.count;
  const e = input.source.extra;
  const R = input.radius;
  for (const b of w.blocks) b.length = 0;
  const list = ids.filter((id) => hasSection(e, id));
  const v = new Float64Array(list.length * CH_FIELDS);
  const B = Math.ceil(W / BLOCK);
  const uv: CubeFaceUv = { face: k.face, u: 0, v: 0 };
  const p = new Vec3d();
  const normal = CUBE_FACES[k.face]!.normal;
  const tangent = (id: number, out: Vec3d) => {
    const o = id * RIVER_SEGMENT_FIELDS;
    out.set(data[o + 3]! - data[o]!, data[o + 4]! - data[o + 1]!, data[o + 5]! - data[o + 2]!);
    return out.scale(1 / (out.length() || 1));
  };
  const t0 = new Vec3d();
  const t1 = new Vec3d();
  let chain = -1;
  // The reaches a stream's link runs on from and into are found by where they meet: its neighbors
  // by id are whichever links were built before and after it.
  const run = (id: number) => input.source.run?.(id) ?? null;
  const upper = new Map<string, number>();
  const lower = new Map<string, number>();
  const place = (o: number) => `${data[o]},${data[o + 1]},${data[o + 2]}`;
  for (const id of list) {
    const r = run(id);
    if (!r) continue;
    const o = id * RIVER_SEGMENT_FIELDS;
    if (id === r[0]) lower.set(place(o), id);
    if (id !== r[1] - 1) continue;
    // Where streams meet, the widest runs on.
    const w = upper.get(place(o + 3));
    if (w === undefined || data[w * RIVER_SEGMENT_FIELDS + 7]! < data[o + 7]!)
      upper.set(place(o + 3), id);
  }
  list.forEach((id, q) => {
    const o = id * RIVER_SEGMENT_FIELDS;
    const x = id * EXTRA_FIELDS;
    const f = q * CH_FIELDS;
    const link = run(id);
    const prior =
      link?.[0] === id
        ? (upper.get(place(o)) ?? -1)
        : id > 0 && hasSection(e, id - 1) && follows(data, id - 1, id)
          ? id - 1
          : -1;
    const next =
      link && link[1] - 1 === id
        ? (lower.get(place(o + 3)) ?? -1)
        : id + 1 < count && hasSection(e, id + 1) && follows(data, id, id + 1)
          ? id + 1
          : -1;
    const before = prior >= 0;
    const after = next >= 0;
    if (link?.[0] === id || !before || list[q - 1] !== id - 1) chain++;
    let len2 = 0;
    for (let a = 0; a < 3; a++) {
      v[f + CH.a + a] = data[o + a]!;
      const u = data[o + 3 + a]! - data[o + a]!;
      v[f + CH.u + a] = u;
      len2 += u * u;
    }
    v[f + CH.len2] = Math.max(1e-30, len2);
    for (let a = 0; a < 2; a++) {
      v[f + CH.half + a] = 0.5 * data[o + 6 + a]!;
      v[f + CH.surf + a] = data[o + 10 + a]!;
      v[f + CH.depth + a] = e[x + EX.depthA + a]!;
      v[f + CH.turns + a] = e[x + EX.turnsA + a]!;
      v[f + CH.white + a] = e[x + EX.whiteA + a]!;
    }
    v[f + CH.phase] = e[x + EX.phase]!;
    v[f + CH.braid] = smoothstep(0.3, 0.6, e[x + EX.braid]!);
    v[f + CH.type] = e[x + EX.type]!;
    v[f + CH.chain] = chain;
    v[f + CH.last] = after ? 0 : 1;
    // The records give a segment's means: its ends take them halfway to the next one's.
    const ends = (field: number, mean: number, other: number) =>
      0.5 * (mean + e[other * EXTRA_FIELDS + field]!);
    const speed = e[x + EX.speed]!;
    v[f + CH.speed] = before ? ends(EX.speed, speed, prior) : speed;
    v[f + CH.speed + 1] = speed;
    v[f + CH.speed + 2] = after ? ends(EX.speed, speed, next) : speed;
    const silt = e[x + EX.silt]!;
    v[f + CH.silt] = before ? ends(EX.silt, silt, prior) : silt;
    v[f + CH.silt + 1] = after ? ends(EX.silt, silt, next) : silt;
    tangent(id, t0);
    for (const [side, joined, other] of [
      [CH.ta, before, prior],
      [CH.tb, after, next],
    ] as const) {
      if (joined) tangent(other, t1).add(t0);
      else t1.copy(t0);
      t1.scale(1 / (t1.length() || 1));
      v[f + side] = t1.x;
      v[f + side + 1] = t1.y;
      v[f + side + 2] = t1.z;
    }

    // The blocks of cells within reach of its edge.
    const reach = 1.16 * Math.max(v[f + CH.half]!, v[f + CH.half + 1]!) + BESIDE * cell;
    const r = reach / (0.707 * cell) + 1;
    let i0 = Infinity;
    let i1 = -Infinity;
    let j0 = Infinity;
    let j1 = -Infinity;
    for (let a = 0; a < 6; a += 3) {
      p.set(data[o + a]!, data[o + a + 1]!, data[o + a + 2]!);
      if (p.dot(normal) <= 0.05) {
        i0 = j0 = 0;
        i1 = j1 = W;
        break;
      }
      projectToCubeFace(p, k.face, uv);
      const i = uv.u * total - 0.5 - X0;
      const j = uv.v * total - 0.5 - Y0;
      i0 = Math.min(i0, i);
      i1 = Math.max(i1, i);
      j0 = Math.min(j0, j);
      j1 = Math.max(j1, j);
    }
    v[f + CH.box] = i0;
    v[f + CH.box + 1] = i1;
    v[f + CH.box + 2] = j0;
    v[f + CH.box + 3] = j1;
    i0 -= r;
    i1 += r;
    j0 -= r;
    j1 += r;
    const near = reach + 0.84 * BLOCK * cell;
    for (let b = Math.max(0, Math.floor(j0 / BLOCK)); b < B && b * BLOCK <= j1; b++)
      for (let a = Math.max(0, Math.floor(i0 / BLOCK)); a < B && a * BLOCK <= i1; a++) {
        const c =
          3 * (Math.min(W - 1, b * BLOCK + BLOCK / 2) * W + Math.min(W - 1, a * BLOCK + BLOCK / 2));
        const px = w.dir[c]! - v[f]!;
        const py = w.dir[c + 1]! - v[f + 1]!;
        const pz = w.dir[c + 2]! - v[f + 2]!;
        const ux = v[f + 3]!;
        const uy = v[f + 4]!;
        const uz = v[f + 5]!;
        const t = Math.min(1, Math.max(0, (px * ux + py * uy + pz * uz) / v[f + CH.len2]!));
        if (exact.hypot(px - t * ux, py - t * uy, pz - t * uz) * R <= near)
          w.blocks[b * B + a]!.push(f);
      }
  });
  return v;
}

/** The mouths whose water reaches the tile, as offsets into `input.mouths`. */
function mouthsNear(k: TileKey, n: number, input: WaterDataInput, cell: number): number[] {
  const m = input.mouths;
  if (!m) return [];
  const c = cellDirection(k, n, n / 2 - 0.5, n / 2 - 0.5);
  const around = 0.82 * (n + 2 * WATER_DATA.pad) * cell;
  const out: number[] = [];
  for (let o = 0; o < m.length; o += MO_FIELDS) {
    const far = around + 4 * m[o + MO.reach]! + 12 * m[o + MO.half]!;
    const q = exact.hypot(m[o]! - c.x, m[o + 1]! - c.y, m[o + 2]! - c.z) * input.radius;
    if (q <= far) out.push(o);
  }
  return out;
}

/** What a mouth's plume adds, longer ahead of it (`ahead`, m) than beside it, `far` m from it. */
function plumeOf(m: Float64Array, o: number, far: number, ahead: number): number {
  const e = (far * 1.2 - 0.45 * ahead) / m[o + MO.reach]!;
  if (e >= 4) return 0;
  const fade = 1 - e / 4;
  return m[o + MO.silt]! * exact.exp(-e) * fade * fade;
}

/**
 * The sediment over ground the tide may flood, at (x, y, z) of radius 1: the sea's at a depth of
 * 0, as it is at the edge of the mean tide's water, whichever cells that lies in.
 */
function floodSilt(
  m: Float64Array,
  mouths: readonly number[],
  R: number,
  range: number,
  x: number,
  y: number,
  z: number,
): number {
  let silt = WATER_DATA.sea + WATER_DATA.shallows * range;
  let most = silt;
  for (const o of mouths) {
    if (Math.abs(m[o + MO.level]!) > 1) continue;
    const px = (x - m[o]!) * R;
    const py = (y - m[o + 1]!) * R;
    const pz = (z - m[o + 2]!) * R;
    const far = Math.sqrt(px * px + py * py + pz * pz);
    if (far >= 5.4 * m[o + MO.reach]!) continue;
    const mud = plumeOf(m, o, far, px * m[o + MO.tx]! + py * m[o + MO.ty]! + pz * m[o + MO.tz]!);
    silt += mud;
    if (mud > 0) most = Math.max(most, m[o + MO.silt]!);
  }
  return Math.min(silt, most);
}

/** Ground the highest tide covers, though its water may lie farther off than the shore's cap. */
const floods = (g: number, nodes: Nodes, c: number): boolean =>
  g < 4.5 && g >= 0 && g < 0.5 * nodes.at(NODE.range, c) && nodes.at(NODE.sea, c) > 0;

/** A marsh's level (m) where its water is the sea's, over the bed at `g`: down to the sea's as it deepens. */
const marshLevel = (lake: number, g: number): number => lake * (1 - smoothstep(0, 2 * lake, -g));

/**
 * The level (m) of standing water at `lake` over a bed at `g` where a salt marsh's water is the
 * sea's by its bed alone, or null where it is a lake's: `joinSea` for one place.
 */
export function seaOverMarsh(lake: number, g: number): number | null {
  return g < 0 && lake > 0 && lake <= WATER_DATA.marsh ? marshLevel(lake, g) : null;
}

/**
 * Marks the water of salt marshes that is the sea's. The terrain's data gives a marsh's level to
 * whole samples, 24 m and more wide, so at the shore the level runs out over the sea to a sample's
 * straight edge; as a lake's that water had another color than the sea beside it. The marsh's own
 * pools stay standing water unless their bed lies as deep as the sea's level, where the terrain
 * paints the sea too. The steps end within the lattice's margin, so tiles agree.
 */
function joinSea(w: Work, W: number): void {
  const { ground, level, salt } = w;
  const s = WATER_DATA;
  salt.fill(0);
  const low = (c: number) => level[c]! > 0 && level[c]! <= s.marsh && level[c]! > ground[c]!;
  let any = false;
  for (let c = 0; c < W * W && !any; c++) any = low(c);
  if (!any) return;
  let ring: number[] = [];
  for (let c = 0; c < W * W; c++)
    if (ground[c]! < 0 && !(level[c]! > s.marsh)) {
      salt[c] = 1;
      ring.push(c);
    }
  for (let step = 0; step < s.joined && ring.length > 0; step++) {
    const next: number[] = [];
    for (const c of ring) {
      const i = c % W;
      for (const o of [
        i > 0 ? c - 1 : c,
        i < W - 1 ? c + 1 : c,
        Math.max(c - W, i),
        c + W < W * W ? c + W : c,
      ])
        if (salt[o] === 0 && low(o)) {
          salt[o] = 1;
          next.push(o);
        }
    }
    ring = next;
  }
}

/** What each cell of the working square holds: `kind`, `level`, the flow, `turb` and `silt`. */
function readWater(
  input: WaterDataInput,
  w: Work,
  W: number,
  ch: Float64Array,
  mouths: readonly number[],
  nodes: Nodes,
  k: TileKey,
  cell: number,
): void {
  const s = WATER_DATA;
  const R = input.radius;
  const B = Math.ceil(W / BLOCK);
  const beside = BESIDE * cell;
  const m = input.mouths ?? new Float64Array(0);
  const pools = new PoolList(input, k, W, cell);
  // The channels read at the cell: of each chain the nearest.
  const runF = new Int32Array(MOST);
  const runPast = new Float64Array(MOST);
  const runT = new Float64Array(MOST);
  for (let c = 0; c < W * W; c++) {
    const g = w.ground[c]!;
    const lake = w.level[c]!;
    const x = w.dir[3 * c]!;
    const y = w.dir[3 * c + 1]!;
    const z = w.dir[3 * c + 2]!;
    const i = c % W;
    const list = w.blocks[((Math.floor(c / W) / BLOCK) | 0) * B + ((i / BLOCK) | 0)]!;
    let runs = 0;
    let best = -1;
    let past = Infinity;
    let chain = -1;
    let wash = false;
    let open = false;
    for (const f of list) {
      const ux = ch[f + 3]!;
      const uy = ch[f + 4]!;
      const uz = ch[f + 5]!;
      const px = x - ch[f]!;
      const py = y - ch[f + 1]!;
      const pz = z - ch[f + 2]!;
      const along = (px * ux + py * uy + pz * uz) / ch[f + CH.len2]!;
      const type = ch[f + CH.type]!;
      if (along < 0 && (type & EX_FLAGS.foot) !== 0) continue;
      const t = along < 0 ? 0 : along > 1 ? 1 : along;
      const dx = px - t * ux;
      const dy = py - t * uy;
      const dz = pz - t * uz;
      const far = Math.sqrt(dx * dx + dy * dy + dz * dz) * R;
      const half = ch[f + CH.half]! + (ch[f + CH.half + 1]! - ch[f + CH.half]!) * t;
      const least = far - 1.16 * half;
      if (least >= beside || least >= past + half) continue;
      const turns = ch[f + CH.turns]! + (ch[f + CH.turns + 1]! - ch[f + CH.turns]!) * t;
      const q = far - half * raggedEdge(turns, ch[f + CH.phase]!);
      if ((type & EX_FLAGS.dry) !== 0) {
        if (q <= 0) wash = true;
        continue;
      }
      const run = ch[f + CH.chain]!;
      if (run !== chain) {
        if (runs === MOST) continue;
        chain = run;
        runPast[runs++] = Infinity;
      }
      if (q < runPast[runs - 1]!) {
        runPast[runs - 1] = q;
        runF[runs - 1] = f;
        runT[runs - 1] = t;
        if (q < past) {
          past = q;
          best = runs - 1;
          open = along > 1 && ch[f + CH.last] === 1;
        }
      }
    }

    let level = NO_WATER;
    let inside = false;
    let kind: number = wash ? WaterKind.Wash : WaterKind.Dry;
    let east = 0;
    let north = 0;
    let turb = 0;
    let silt = 0;
    w.past[c] = past;
    if (best >= 0) {
      const f = runF[best]!;
      const t = runT[best]!;
      const type = ch[f + CH.type]!;
      level = ch[f + CH.surf]! + (ch[f + CH.surf + 1]! - ch[f + CH.surf]!) * t;
      silt = ch[f + CH.silt]! + (ch[f + CH.silt + 1]! - ch[f + CH.silt]!) * t;
      const ice = nodes.at(NODE.ice, c);
      if (ice > 0.5) silt += s.ice * smoothstep(0.5, 0.9, ice);
      if (level < 3) silt += tidalMud(nodes.at(NODE.range, c), level);
      // Past the end of a reach that nothing carries on, standing water takes over.
      // So does the sea where it lies deeper than the channel's own bed ever does.
      const bed = 1.7 * Math.max(ch[f + CH.depth]!, ch[f + CH.depth + 1]!) + 0.5;
      const over = level - g - bed;
      const drowned = g < 0 && over > 0 && ((type & EX_FLAGS.stream) !== 0 || level > 0.15);
      inside = past <= 0 && level > g + s.least && !drowned && !(open && (g < 0 || lake > g));
      // Where a deeper channel's cut took the bed away, the water falls down the ground there.
      if (inside && g >= 0 && over > 0) level = g + bed;
      if (inside) {
        const what = channelTypeOf(type);
        kind =
          what === ChannelType.Oxbow
            ? WaterKind.Oxbow
            : (type & EX_FLAGS.stream) !== 0
              ? WaterKind.Stream
              : WaterKind.River;
        // The flow of every channel the cell lies in: near a confluence they mix.
        let sum = 0;
        let fx = 0;
        let fy = 0;
        let fz = 0;
        let v = 0;
        for (let r = 0; r < runs; r++) {
          const q = runPast[r]!;
          if (q > 0) continue;
          const h = runF[r]!;
          const rt = runT[r]!;
          const half = ch[h + CH.half]! + (ch[h + CH.half + 1]! - ch[h + CH.half]!) * rt;
          const near = 1 - (q - past) / (0.5 * half);
          if (near <= 0) continue;
          const weight = near * near * (Math.min(1, -q / (0.2 * half)) + 1e-4);
          sum += weight;
          flowAt(ch, h, rt, q, half, level - g, x, y, z, R);
          v += weight * FLOW.speed;
          turb += weight * FLOW.turb;
          for (let a = 0; a < 3; a++) {
            const ta = ch[h + CH.ta + a]!;
            const u = FLOW.speed * weight * (ta + (ch[h + CH.tb + a]! - ta) * rt);
            if (a === 0) fx += u;
            else if (a === 1) fy += u;
            else fz += u;
          }
        }
        turb /= sum;
        v /= sum;
        // Quick water over a shallow bed breaks.
        const froude = v / Math.sqrt(9.81 * Math.max(0.3, level - g));
        turb = Math.max(turb, 0.6 * smoothstep(0.55, 1.3, froude));
        if (g >= 0 && over > 0) turb = Math.max(turb, smoothstep(0, 2, over));
        turb = Math.min(1, turb);
        const flat = exact.hypot(x, z);
        if (flat > 1e-9 && v > 0) {
          const e = (fx * z - fz * x) / flat;
          const u = (fy * flat * flat - y * (fx * x + fz * z)) / flat;
          // The tangents of joined segments are not quite as long as one: keep the speed.
          const l = exact.hypot(e, u);
          east = l > 0 ? (e / l) * v : 0;
          north = l > 0 ? (u / l) * v : 0;
          const share = l / (sum * v);
          if (share < 0.9) {
            east *= share / 0.9;
            north *= share / 0.9;
          }
        }
      } else {
        turb = ch[f + CH.white]! + (ch[f + CH.white + 1]! - ch[f + CH.white]!) * t;
      }
      if (!inside) level = NO_WATER;
    }

    // Standing water, where it stands higher than the channel's.
    const filled = lake > g + s.least && lake >= level;
    const deep = filled && w.salt[c] === 0;
    if (filled || (g < 0 && !inside)) {
      // A marsh's level goes down to the sea's over the deepening bed.
      const still = !filled ? 0 : deep ? lake : marshLevel(lake, g);
      level = still;
      kind = deep ? (pools.has(x, y, z, lake) ? WaterKind.Pool : WaterKind.Lake) : WaterKind.Sea;
      east = north = turb = 0;
      const depth = still - g;
      silt = deep
        ? s.lake +
          4 * exact.exp(-depth / 1.5) +
          0.25 * s.ice * smoothstep(0.55, 0.9, nodes.at(NODE.ice, c))
        : s.sea + (depth < 15 ? s.shallows * nodes.at(NODE.range, c) * exact.exp(-depth / 2.5) : 0);
      let most = silt;
      const flat = exact.hypot(x, z) || 1;
      for (const o of mouths) {
        if (Math.abs(m[o + MO.level]! - still) > 1) continue;
        const px = (x - m[o]!) * R;
        const py = (y - m[o + 1]!) * R;
        const pz = (z - m[o + 2]!) * R;
        const far = Math.sqrt(px * px + py * py + pz * pz);
        const reach = m[o + MO.reach]!;
        const half = m[o + MO.half]!;
        const run = 12 * half;
        if (far >= Math.max(5.4 * reach, run)) continue;
        const ahead = px * m[o + MO.tx]! + py * m[o + MO.ty]! + pz * m[o + MO.tz]!;
        const mud = plumeOf(m, o, far, ahead);
        silt += mud;
        if (mud > 0) most = Math.max(most, m[o + MO.silt]!);
        // The jet: the river's own water runs on, widening and slowing.
        if (ahead > 0 && ahead < run) {
          const wide = half + 0.12 * ahead;
          const lat2 = Math.max(0, far * far - ahead * ahead);
          const slow = 1 - ahead / run;
          const v =
            1.3 *
            m[o + MO.speed]! *
            (half / wide) *
            slow *
            slow *
            exact.exp((-1.6 * lat2) / (wide * wide));
          east += (v * (m[o + MO.tx]! * z - m[o + MO.tz]! * x)) / flat;
          north +=
            v * (m[o + MO.ty]! * flat - (y * (m[o + MO.tx]! * x + m[o + MO.tz]! * z)) / flat);
        }
      }
      silt = Math.min(silt, most);
    }
    w.kind[c] = kind;
    w.level[c] = level;
    w.east[c] = east;
    w.north[c] = north;
    w.turb[c] = turb;
    w.silt[c] = silt;
    w.tidal[c] =
      !isWet(kind) && floods(g, nodes, c)
        ? floodSilt(m, mouths, R, nodes.at(NODE.range, c), x, y, z)
        : 0;
  }
}

/** The speed (m/s) and the white water of one channel at a cell. */
const FLOW = { speed: 0, turb: 0 };

function flowAt(
  ch: Float64Array,
  f: number,
  t: number,
  past: number,
  half: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  R: number,
): void {
  const s = WATER_DATA;
  const mix = (o: number) => ch[f + o]! + (ch[f + o + 1]! - ch[f + o]!) * t;
  const mean =
    t < 0.5
      ? ch[f + CH.speed]! + (ch[f + CH.speed + 1]! - ch[f + CH.speed]!) * 2 * t
      : ch[f + CH.speed + 1]! + (ch[f + CH.speed + 2]! - ch[f + CH.speed + 1]!) * (2 * t - 1);
  // Across the bed the speed goes with the two-thirds power of the depth (Manning), over the
  // section's mean, two thirds of its deepest; the edge holds it where the bed is deep there too.
  const r = Math.min(1, Math.max(0, 1 + past / half));
  let share = Math.min(
    exact.cbrt(exact.pow(depth / (0.667 * mix(CH.depth)), 2)),
    s.fastest * Math.sqrt(1 - exact.pow(r, 4)),
  );
  const white = mix(CH.white);
  const braid = ch[f + CH.braid]!;
  let foam = 0;
  if (braid > 0 || white > 0.2) {
    const ux = ch[f + 3]!;
    const uy = ch[f + 4]!;
    const uz = ch[f + 5]!;
    const px = x - ch[f]!;
    const py = y - ch[f + 1]!;
    const pz = z - ch[f + 2]!;
    // Left of the flow is positive, as in the section.
    const left =
      ((px * (ch[f + 1]! * uz - ch[f + 2]! * uy) +
        py * (ch[f + 2]! * ux - ch[f]! * uz) +
        pz * (ch[f]! * uy - ch[f + 1]! * ux)) *
        R) /
      Math.sqrt(ch[f + CH.len2]!);
    const xi = Math.min(1, Math.max(-1, left / (0.3 * half))) * r;
    const turns = mix(CH.turns);
    const phase = ch[f + CH.phase]!;
    if (braid > 0) {
      const above = threadDepth(xi, turns - s.leeBar, phase);
      share *= 1 - (1 - s.lee) * braid * (1 - smoothstep(-0.3, 0.25, above));
    }
    if (white > 0.2 && braid < 1) {
      const rock = 1 + rapidRock(xi, turns - s.leeRock, half, -1, phase, white * (1 - braid));
      share *= 1 - (1 - s.lee) * Math.min(1, rock);
      foam = 0.35 * Math.min(1, rock);
    }
  }
  FLOW.speed = mean * share;
  let turb = white * (0.6 + 0.4 * Math.min(1, share)) + foam * white;
  const type = ch[f + CH.type]!;
  if ((type & EX_FLAGS.fall) !== 0) turb = 1;
  // The plunge pool calms toward its lower end.
  else if ((type & EX_FLAGS.foot) !== 0) turb = Math.max(turb, 1 - 0.6 * t);
  FLOW.turb = turb;
}

/** Tells the small waters from the lakes. */
class PoolList {
  private list: { x: number; y: number; z: number; r2: number; level: number }[] | null = null;

  constructor(
    private readonly input: WaterDataInput,
    private readonly k: TileKey,
    private readonly W: number,
    private readonly cell: number,
  ) {}

  has(x: number, y: number, z: number, level: number): boolean {
    this.list ??= this.read();
    for (const p of this.list) {
      const far = exact.pow(x - p.x, 2) + exact.pow(y - p.y, 2) + exact.pow(z - p.z, 2);
      if (far < p.r2 && !(Math.abs(level - p.level) > 1)) return true;
    }
    return false;
  }

  private read() {
    const { pools, radius: R } = this.input;
    if (!pools) return [];
    const c = cellDirection(this.k, 1, 0, 0);
    const near = pools(c, pondMargin(this.W - 2 * WATER_DATA.pad, this.cell));
    return near
      .flatMap((f) => (f.pools ? [...f.pools] : [f]))
      .map((p) => ({
        x: p.point[0],
        y: p.point[1],
        z: p.point[2],
        r2: exact.pow((1.5 * p.radius + 12) / R, 2),
        level: p.level,
      }));
  }
}

/** Water, as the shore's distance means it. */
const isWet = (kind: number) =>
  kind !== WaterKind.Dry && kind !== WaterKind.Wash && kind !== WaterKind.Intertidal;

/** Lengths through the lattice's cells, which are sheared squares: a step of `di`, `dj` cells is `(sx·di + shear·dj, sy·dj)` m. */
const LATTICE = { sx: 1, sy: 1, shear: 0 };

/** `LATTICE` at cell `c`, from its neighbors ahead. */
function latticeAt(D: Float64Array, W: number, R: number, c: number): void {
  const a = 3 * c;
  const ax = (D[a + 3]! - D[a]!) * R;
  const ay = (D[a + 4]! - D[a + 1]!) * R;
  const az = (D[a + 5]! - D[a + 2]!) * R;
  const b = a + 3 * W;
  const bx = (D[b]! - D[a]!) * R;
  const by = (D[b + 1]! - D[a + 1]!) * R;
  const bz = (D[b + 2]! - D[a + 2]!) * R;
  const sx = Math.sqrt(ax * ax + ay * ay + az * az);
  const shear = (ax * bx + ay * by + az * bz) / sx;
  LATTICE.sx = sx;
  LATTICE.shear = shear;
  LATTICE.sy = Math.sqrt(Math.max(1e-12, bx * bx + by * by + bz * bz - shear * shear));
}

/** `Work.nearest` where no water is near, and where a narrow channel wrote the cell's values. */
const NONE = -1;
const CHANNEL = -2;

/** The pieces of the water's edge: the level, the white water and the sediment on its wet side. */
interface Edge {
  level: number[];
  turb: number[];
  silt: number[];
}

/**
 * Finds the water's edge between the cells (marching squares over the depth, each piece straight
 * between two crossings) and every cell's nearest piece within `cap`: `near2` its squared distance
 * and `nearest` the piece.
 */
function shoreline(w: Work, W: number, R: number, cap: number, cell: number, n: number): Edge {
  const edge: Edge = { level: [], turb: [], silt: [] };
  const lo = WATER_DATA.pad - WATER_DATA.border;
  const hi = lo + n + 2 * WATER_DATA.border;
  w.near2.fill(Infinity);
  w.nearest.fill(NONE);
  const wet = (c: number) => isWet(w.kind[c]!);
  /** Where the edge crosses from the wet cell `a` to the dry cell `b`, 0 to 1. */
  const cross = (a: number, b: number): number => {
    const over = w.level[a]! - w.ground[a]!;
    const under = Math.max(0.02 * over + 1e-3, w.ground[b]! - w.level[a]!);
    let f = over / (over + under);
    // The section gives a channel's edge itself, unless a bar or a boulder comes first.
    const pa = w.past[a]!;
    const pb = w.past[b]!;
    if (pa <= 0 && pb > 0 && pb < 2 * cell) f = pa / (pa - pb);
    return Math.min(0.98, Math.max(0.02, f));
  };
  const corner = [0, 1, W + 1, W];
  const cx = [0, 1, 1, 0];
  const cy = [0, 0, 1, 1];
  const ex = [0, 0, 0, 0];
  const ey = [0, 0, 0, 0];
  const D = w.dir;
  for (let j = 0; j < W - 1; j++)
    for (let i = 0; i < W - 1; i++) {
      const c = j * W + i;
      const a0 = wet(c);
      if (a0 === wet(c + 1) && a0 === wet(c + W) && a0 === wet(c + W + 1)) continue;
      // The crossings on the square's sides, in turn round it.
      let bits = 0;
      let level = 0;
      let turb = 0;
      let silt = 0;
      let wets = 0;
      for (let q = 0; q < 4; q++) {
        const a = c + corner[q]!;
        const p = (q + 1) & 3;
        const b = c + corner[p]!;
        const wa = wet(a);
        if (wa) {
          bits |= 1 << q;
          wets++;
          level += w.level[a]!;
          turb += w.turb[a]!;
          silt += w.silt[a]!;
        }
        if (wa === wet(b)) continue;
        const f = wa ? cross(a, b) : 1 - cross(b, a);
        ex[q] = cx[q]! + (cx[p]! - cx[q]!) * f;
        ey[q] = cy[q]! + (cy[p]! - cy[q]!) * f;
      }
      latticeAt(D, W, R, c);
      const { sx, sy, shear } = LATTICE;
      const piece = (p: number, q: number) => {
        const id = edge.level.length;
        edge.level.push(level / wets);
        edge.turb.push(turb / wets);
        edge.silt.push(silt / wets);
        const y0 = sy * ey[p]!;
        const y1 = sy * ey[q]!;
        const x0 = sx * ex[p]! + shear * ey[p]!;
        const x1 = sx * ex[q]! + shear * ey[q]!;
        const lx = x1 - x0;
        const ly = y1 - y0;
        const l2 = Math.max(1e-12, lx * lx + ly * ly);
        const cap2 = cap * cap;
        const top = Math.min(hi - 1, j + Math.floor((Math.max(y0, y1) + cap) / sy));
        for (let r = Math.max(lo, j + Math.ceil((Math.min(y0, y1) - cap) / sy)); r <= top; r++) {
          const py = sy * (r - j) - y0;
          const at = shear * (r - j);
          // The row's part of the circle round the piece.
          const off = Math.max(0, py - Math.max(0, ly), Math.min(0, ly) - py);
          const wide = Math.sqrt(Math.max(0, cap2 - off * off));
          const last = Math.min(hi - 1, i + Math.floor((Math.max(x0, x1) + wide - at) / sx));
          let o = Math.max(lo, i + Math.ceil((Math.min(x0, x1) - wide - at) / sx));
          for (let u = r * W + o; o <= last; o++, u++) {
            const px = sx * (o - i) + at - x0;
            const t = (px * lx + py * ly) / l2;
            const h = t < 0 ? 0 : t > 1 ? 1 : t;
            const qx = px - h * lx;
            const qy = py - h * ly;
            const far = qx * qx + qy * qy;
            if (far < w.near2[u]! && far <= cap2) {
              w.near2[u] = far;
              w.nearest[u] = id;
            }
          }
        }
      };
      if (bits === 5) {
        piece(3, 0);
        piece(1, 2);
      } else if (bits === 10) {
        piece(0, 1);
        piece(2, 3);
      } else {
        let first = -1;
        for (let q = 0; q < 4; q++) {
          if (((bits >> q) & 1) === ((bits >> ((q + 1) & 3)) & 1)) continue;
          if (first < 0) first = q;
          else piece(first, q);
        }
      }
    }
  return edge;
}

/**
 * The channels too narrow for the cells to show: the dry ground near one takes its distance from
 * the channel itself, with the channel's level, white water and sediment there.
 */
function narrowChannels(
  w: Work,
  W: number,
  R: number,
  ch: Float64Array,
  cap: number,
  cell: number,
  n: number,
): void {
  const lo = WATER_DATA.pad - WATER_DATA.border;
  const hi = lo + n + 2 * WATER_DATA.border;
  for (let f = 0; f < ch.length; f += CH_FIELDS) {
    const h0 = ch[f + CH.half]!;
    const h1 = ch[f + CH.half + 1]!;
    if (Math.max(h0, h1) > 1.5 * cell || (ch[f + CH.type]! & EX_FLAGS.dry) !== 0) continue;
    // The cells round it: a little more than the circle of `reach` along it.
    const reach = 1.05 * (cap + Math.max(h0, h1));
    const i0 = ch[f + CH.box]!;
    const i1 = ch[f + CH.box + 1]!;
    const j0 = ch[f + CH.box + 2]!;
    const j1 = ch[f + CH.box + 3]!;
    const inside = (x: number) => Math.min(W - 2, Math.max(0, Math.round(x)));
    latticeAt(w.dir, W, R, inside((j0 + j1) / 2) * W + inside((i0 + i1) / 2));
    const { sx, sy, shear } = LATTICE;
    const top = Math.min(hi - 1, Math.floor(j1 + reach / sy));
    const ax = ch[f]!;
    const ay = ch[f + 1]!;
    const az = ch[f + 2]!;
    const ux = ch[f + 3]!;
    const uy = ch[f + 4]!;
    const uz = ch[f + 5]!;
    const len2 = ch[f + CH.len2]!;
    for (let j = Math.max(lo, Math.ceil(j0 - reach / sy)); j <= top; j++) {
      const off = Math.max(0, j0 - j, j - j1);
      const wide =
        (Math.sqrt(Math.max(0, reach * reach - exact.pow(off * sy, 2))) +
          Math.abs(shear) * (off + j1 - j0)) /
          sx +
        1;
      const last = Math.min(hi - 1, Math.floor(i1 + wide));
      let i = Math.max(lo, Math.ceil(i0 - wide));
      for (let c = j * W + i; i <= last; i++, c++) {
        const px = w.dir[3 * c]! - ax;
        const py = w.dir[3 * c + 1]! - ay;
        const pz = w.dir[3 * c + 2]! - az;
        const along = (px * ux + py * uy + pz * uz) / len2;
        const t = along < 0 ? 0 : along > 1 ? 1 : along;
        const dx = px - t * ux;
        const dy = py - t * uy;
        const dz = pz - t * uz;
        const far = Math.max(0, Math.sqrt(dx * dx + dy * dy + dz * dz) * R - h0 - (h1 - h0) * t);
        if (far > cap || far * far >= w.near2[c]! || isWet(w.kind[c]!)) continue;
        w.near2[c] = far * far;
        w.nearest[c] = CHANNEL;
        const mix = (o: number) => ch[f + o]! + (ch[f + o + 1]! - ch[f + o]!) * t;
        w.level[c] = mix(CH.surf);
        w.turb[c] = mix(CH.white);
        w.silt[c] = mix(CH.silt);
      }
    }
  }
}

/** Writes the tile's cells, with the water run on over the dry ground beside it. */
function finish(
  out: WaterCells,
  k: TileKey,
  w: Work,
  W: number,
  cap: number,
  edge: Edge,
  nodes: Nodes,
): void {
  const s = WATER_DATA;
  out.key = k;
  out.shoreCap = cap;
  out.wet = 0;
  const lo = s.pad - s.border;
  for (let j = 0, q = 0; j < out.stride; j++)
    for (let i = 0; i < out.stride; i++, q++) {
      const c = (j + lo) * W + i + lo;
      const g = w.ground[c]!;
      const past = w.past[c]!;
      let kind = w.kind[c]!;
      let shore = Math.min(cap, Math.sqrt(w.near2[c]!));
      let level = w.level[c]!;
      let turb = w.turb[c]!;
      let silt = w.silt[c]!;
      let depth: number;
      if (isWet(kind)) {
        out.wet++;
        const channel =
          kind === WaterKind.River || kind === WaterKind.Stream || kind === WaterKind.Oxbow;
        // A channel narrower than a cell has its edge from its section.
        if (channel && past <= 0) shore = Math.min(shore, -past);
        depth = level - g;
        out.surface[q] = level;
      } else {
        const piece = w.nearest[c]!;
        if (piece >= 0) {
          level = edge.level[piece]!;
          turb = edge.turb[piece]!;
          silt = edge.silt[piece]!;
        } else if (piece === NONE) level = NO_WATER;
        depth =
          level === NO_WATER
            ? -s.dryDepth
            : -Math.max(g - level, 0.005 + 0.05 * Math.min(2, shore));
        if (floods(g, nodes, c)) {
          kind = WaterKind.Intertidal;
          // Ground that this water stands over by less than counts (`least`) is still its shore: at
          // the sea's level such a cell left a hole in the sheet at the water's edge.
          if (level === NO_WATER || level > g + s.least) {
            level = 0;
            depth = Math.min(-1e-3, -g);
          }
          const own = piece === NONE ? 0 : 1 - smoothstep(0, s.banks, shore);
          silt = w.tidal[c]! + (silt - w.tidal[c]!) * own;
        }
        depth = Math.max(-s.dryDepth, depth);
        shore = -shore;
        out.surface[q] = NO_WATER;
      }
      out.kind[q] = kind;
      out.level[q] = level;
      out.depth[q] = depth;
      out.flowEast[q] = w.east[c]!;
      out.flowNorth[q] = w.north[c]!;
      out.turbulence[q] = Math.min(1, turb);
      out.turbidity[q] = silt > 0 ? turbidityOf(silt) : 0;
      out.shore[q] = shore;
    }
}
