/**
 * The world snapshot: everything the historian reads of the physical world, in one file.
 *
 * The world is cut into **regions** of about 500 km², grown over the coarse grid so that their
 * borders follow ridges and rivers. The historian simulates on them and on the edges between
 * them, and never asks the engine for anything else, so it runs in Node, in a worker and in the
 * viewer from the same file, and a new world (a new seed, new rivers) needs only a new file.
 *
 * The file is JSON with its typed arrays in base64. It is read-only: `decodeSnapshot` checks the
 * format, the version and the digest and freezes what can be frozen, and the simulation's tests
 * check that a run leaves the arrays as they were. `SNAPSHOT_VERSION` moves when the meaning of a
 * field does; a reader refuses a version it does not know.
 *
 * Units are SI but for the packed bytes, which say what they hold. Directions are unit vectors
 * from the planet's center (+Y north), as in the engine.
 */

export const SNAPSHOT_FORMAT = 'nornir-history-snapshot';
export const SNAPSHOT_VERSION = 1;

/** The coarse grid the regions were grown on: for drawing maps and finding a place's region. */
export interface SnapshotGrid {
  /** Cells per cube-face edge; the grid is `new CubeGrid(n)` of the engine's core. */
  n: number;
  /** Height above the sea (m). */
  height: Int16Array;
  /** Index into `BIOMES`. */
  biome: Uint8Array;
  /** Index into `ROCKS`: what the ground is made of, loose covers included. */
  rock: Uint8Array;
  /** River discharge, 8 × log2(1 + m³/s), at most 255. */
  river: Uint8Array;
  /** The region of each land cell, −1 at sea. */
  region: Int16Array;
}

/** Struct-of-arrays over the regions. */
export interface SnapshotRegions {
  count: number;
  /** The grid cell the region was grown from: its best-watered, most habitable ground. */
  seat: Int32Array;
  /** Unit direction of the seat, xyz interleaved. */
  dir: Float32Array;
  /** Area (km²). */
  area: Float32Array;
  /** Land node of the world graph: the landmass the region lies on. −1 for islets. */
  node: Int16Array;
  /** Mean and highest height (m). */
  height: Float32Array;
  top: Float32Array;
  /** Mean height difference between neighboring cells (m). */
  relief: Float32Array;
  /** Annual mean temperature and the half-range between seasons (°C). */
  temperature: Float32Array;
  season: Float32Array;
  /** Precipitation (mm a year) and relative moisture 0..1. */
  rain: Float32Array;
  moisture: Float32Array;
  /** The commonest biome and its share 0..1. */
  biome: Uint8Array;
  biomeShare: Float32Array;
  /** The commonest building stone (an index into `ROCKS`, never a loose cover). */
  stone: Uint8Array;
  /** The commonest loose cover, 0 where bare rock is commoner. */
  cover: Uint8Array;
  /** Index into `PROVINCES`. */
  province: Uint8Array;
  /** Share of the region under forest, 0..1. */
  forest: Float32Array;
  /** Largest river (m³/s). */
  river: Float32Array;
  /** Share of cells with a lake. */
  lake: Float32Array;
  /** Share of cells on the sea. */
  coast: Float32Array;
  /** How good its best harbor is, 0..1; 0 inland. */
  harbor: Float32Array;
  /** The engine's habitability, mean over the region, 0..1. */
  habitability: Float32Array;
  /** Salt from a flat of a closed basin, and the promise of ore from rock and province, 0..1. */
  salt: Float32Array;
  ore: Float32Array;
  /** People of the engine's present-day settlements here, hamlets included. */
  people: Float32Array;
}

/** Two regions that touch, a < b, sorted by a then b. */
export interface SnapshotEdges {
  count: number;
  a: Int16Array;
  b: Int16Array;
  /** Distance between the seats (m). */
  distance: Float32Array;
  /** Length of the shared border (m). */
  border: Float32Array;
  /** Lowest height on the shared border: the pass between them (m). */
  pass: Float32Array;
  /** Largest river along or across the border (m³/s). */
  river: Float32Array;
  /** Best road of the engine's network over the border: 0 none, 1 local, 2 main. */
  road: Uint8Array;
}

/** Coastal regions that face each other over water. */
export interface SnapshotCrossings {
  count: number;
  a: Int16Array;
  b: Int16Array;
  /** Distance by sea (m). */
  distance: Float32Array;
}

/** The engine's settlements of at least 100 people, by their index in the world graph. */
export interface SnapshotSites {
  count: number;
  dir: Float32Array;
  region: Int16Array;
  population: Float32Array;
  /** `SITE_PORT | SITE_RIVER | SITE_COAST`. */
  flags: Uint8Array;
}

/** A place good for a settlement where the engine has none today: ruins and lost towns stand here. */
export interface SnapshotOldSites {
  count: number;
  dir: Float32Array;
  region: Int16Array;
  /** 0 hilltop, 1 river bank, 2 cove, 3 open ground. */
  kind: Uint8Array;
}
export const OLD_SITE_KINDS = ['hilltop', 'river bank', 'cove', 'open ground'] as const;

export interface SnapshotRoads {
  count: number;
  /** Points of road k: [offsets[k], offsets[k + 1]). */
  offsets: Uint32Array;
  points: Float32Array;
  /** 0 main, 1 local. */
  roadClass: Uint8Array;
}

/** A named thing of the engine's geography. Its engine name is left out: the peoples name it. */
export interface SnapshotFeature {
  /** Index in the world graph's features. */
  id: number;
  /** One of `FEATURES`. */
  kind: string;
  /** For a wonder, which (`WONDERS`). */
  wonder?: string;
  dir: [number, number, number];
  importance: number;
  /** Radius of the cap that holds it (m). */
  extent: number;
  /** Highest ground, or 0 (m). */
  height: number;
  /** Regions it touches: its cells', or those along a river from source to mouth. */
  regions: number[];
}

export interface SnapshotSource {
  seed: string;
  /** The engine's `GENERATOR_VERSION`. */
  generator: number;
  /** Planet radius (m). */
  radius: number;
}

export interface HistorySnapshot {
  format: typeof SNAPSHOT_FORMAT;
  version: typeof SNAPSHOT_VERSION;
  source: SnapshotSource;
  /** FNV-1a over every array and record, in the order of the file. */
  digest: string;
  grid: SnapshotGrid;
  regions: SnapshotRegions;
  edges: SnapshotEdges;
  crossings: SnapshotCrossings;
  sites: SnapshotSites;
  oldSites: SnapshotOldSites;
  roads: SnapshotRoads;
  features: SnapshotFeature[];
}

const ARRAYS = {
  Int8Array,
  Uint8Array,
  Int16Array,
  Uint16Array,
  Int32Array,
  Uint32Array,
  Float32Array,
  Float64Array,
} as const;
type Packed = InstanceType<(typeof ARRAYS)[keyof typeof ARRAYS]>;

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** FNV-1a, 53 bits kept in two halves, over a snapshot's contents but for its digest. */
export function snapshotDigest(snapshot: object): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9747b28c;
  const byte = (b: number): void => {
    h1 = Math.imul(h1 ^ b, 0x01000193);
    h2 = Math.imul(h2 ^ b, 0x5bd1e995);
    h2 ^= h2 >>> 13;
  };
  const visit = (v: unknown): void => {
    if (ArrayBuffer.isView(v)) {
      const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      for (let i = 0; i < bytes.length; i++) byte(bytes[i]);
    } else if (v !== null && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (k === 'digest') continue;
        visit(k);
        visit(x);
      }
    } else {
      const s = String(v);
      for (let i = 0; i < s.length; i++) byte(s.charCodeAt(i) & 0xff);
      byte(0xff);
    }
  };
  visit(snapshot);
  const hex = (x: number): string => (x >>> 0).toString(16).padStart(8, '0');
  return hex(h1) + hex(h2);
}

export function encodeSnapshot(snapshot: HistorySnapshot): string {
  return JSON.stringify(snapshot, (_key, v: unknown) =>
    ArrayBuffer.isView(v)
      ? {
          $: v.constructor.name,
          b: toBase64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)),
        }
      : v,
  );
}

function freeze(v: unknown): void {
  if (v === null || typeof v !== 'object' || ArrayBuffer.isView(v)) return;
  Object.values(v).forEach(freeze);
  Object.freeze(v);
}

/** Reads a snapshot file. Throws on another format, another version or a changed file. */
export function decodeSnapshot(text: string): Readonly<HistorySnapshot> {
  const s = JSON.parse(text, (_key, v: unknown) => {
    if (v && typeof v === 'object' && '$' in v && 'b' in v) {
      const Kind = ARRAYS[v.$ as keyof typeof ARRAYS];
      return new Kind(fromBase64(v.b as string).buffer) as Packed;
    }
    return v;
  }) as HistorySnapshot;
  if (s.format !== SNAPSHOT_FORMAT) throw new Error(`Not a history snapshot: ${String(s.format)}`);
  if (s.version !== SNAPSHOT_VERSION)
    throw new Error(`Snapshot version ${String(s.version)}; this reader knows ${SNAPSHOT_VERSION}`);
  const digest = snapshotDigest(s);
  if (digest !== s.digest) throw new Error(`Snapshot digest ${digest}, the file says ${s.digest}`);
  freeze(s);
  return s;
}
