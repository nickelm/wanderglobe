/**
 * The world snapshot: everything the historian reads of the physical world, in one file.
 *
 * The world is cut into **regions** of about 500 km², grown over the coarse grid so that their
 * borders follow ridges and rivers. The historian simulates on them and on the edges between
 * them, and never asks the engine for anything else, so it runs in Node, in a worker and in the
 * viewer from the same file, and a new world (a new seed, new rivers) needs only a new file.
 *
 * It holds geography alone (D-1126): where a settlement could stand and how good the place is, never
 * where the engine has put one, nor its roads. Which towns there are is the history's to decide.
 * Since version 3 it also says where a people could live under the ground, where there may be caves,
 * where two seas lie close to each other, and where a valley could hold a dam: possible sites only,
 * never a wish that somebody use them.
 *
 * The file is JSON with its typed arrays in base64. It is read-only: `decodeSnapshot` checks the
 * format, the version and the digest and freezes what can be frozen, and the simulation's tests
 * check that a run leaves the arrays as they were. `SNAPSHOT_VERSION` moves when the meaning of a
 * field does; a reader refuses a version it does not know.
 *
 * **Heights.** The builder reads the coarse pass, whose heights are those before erosion. `grid`,
 * `regions` and `edges` give them as they are (but `regions.rise`): good for telling high land from
 * low, and on the finished ground about six times as much. What version 3 added (`regions.rise`,
 * `overhead`, `deep`, a neck's `top`, a dam's `height` and `water`) is an estimate of the finished
 * ground in meters (`GAIN` in ground.ts). An estimate is all it is: over a cell of 6 km the finished
 * ground can lie far above or below it, so the engine must confirm a site before it builds there.
 *
 * Units are SI but for the packed bytes, which say what they hold. Directions are unit vectors
 * from the planet's center (+Y north), as in the engine.
 */

export const SNAPSHOT_FORMAT = 'nornir-history-snapshot';
export const SNAPSHOT_VERSION = 3;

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
  /** The landmass the region lies on, the largest 0; −1 for islets. */
  landmass: Int16Array;
  /** Mean and highest height (m). */
  height: Float32Array;
  top: Float32Array;
  /** Mean height difference between neighboring cells (m). */
  relief: Float32Array;
  /** The most the finished ground rises within 12 km of any place in it (m), estimated: its steepest side. */
  rise: Float32Array;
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
  /** Share of cells that are marsh: wetland and mangrove. */
  marsh: Float32Array;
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
}

/** Coastal regions that face each other over water. */
export interface SnapshotCrossings {
  count: number;
  a: Int16Array;
  b: Int16Array;
  /** Distance by sea (m). */
  distance: Float32Array;
}

/** What makes a place good to settle. */
export const PLACE_KINDS = [
  'hilltop',
  'river bank',
  'cove',
  'open ground',
  'harbor',
  'ford',
  // Under the ground, since version 3.
  'mountain hall',
  'low hill',
  'cave',
] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];
/**
 * Places to live under the ground: into a mountain, under a bank or low hill, in a cave. A `low hill`
 * is dry, farmed ground that rises a little within a few kilometers, enough for a bank to dig into:
 * most farmland has one, and the engine finds the bank.
 */
export const UNDER_KINDS: ReadonlySet<PlaceKind> = new Set(['mountain hall', 'low hill', 'cave']);

/** The places where a settlement could stand, a few in every region, some kilometers apart. */
export interface SnapshotPlaces {
  count: number;
  dir: Float32Array;
  region: Int16Array;
  /** Index into `PLACE_KINDS`. */
  kind: Uint8Array;
  /** The engine's habitability of the ground there, 0..1: soil, slope, water, harbor and ford. */
  quality: Float32Array;
  /** `PLACE_PORT | PLACE_RIVER | PLACE_COAST`. */
  flags: Uint8Array;
  /** The rock beneath, an index into `ROCKS`, never a loose cover. */
  bedrock: Uint8Array;
  /**
   * Rock and earth over a room dug level into the slope (m), estimated: half the rise near it. 0 for
   * places above ground.
   */
  overhead: Float32Array;
  /**
   * How far down from the door people could dig (m), estimated: through rock that stands, and not
   * below the sea. 0 for places above ground.
   */
  deep: Float32Array;
  /** The cave that opens there, an index into `caves`; −1 for none. */
  cave: Int16Array;
}

export const CAVE_KINDS = ['karst cave', 'lava tube', 'sea cave'] as const;
export type CaveKind = (typeof CAVE_KINDS)[number];

/**
 * Caves there may be, by their mouths. An estimate from rock, climate and relief (`caves.ts`), until
 * the engine names its own potential caves (D-322).
 */
export interface SnapshotCaves {
  count: number;
  dir: Float32Array;
  region: Int16Array;
  /** Index into `CAVE_KINDS`, and the rock it lies in, into `ROCKS`. */
  kind: Uint8Array;
  rock: Uint8Array;
  /** Length of its passages (m), its levels, and the ground above its deepest part (m). */
  length: Float32Array;
  levels: Uint8Array;
  overhead: Float32Array;
  /** How much water runs or stands in it, 0..1. */
  water: Float32Array;
}

/** Columns a neck has for regions on its line, and for coasts each mouth looks out on. */
export const NECK_WIDTH = 4;
export const NECK_COASTS = 8;

/** Where two seas, or two shores of one sea that are far apart by ship, have little land between them. */
export interface SnapshotNecks {
  count: number;
  /** Unit directions of the two shores, `from` and `to`, each between the last cell of land and its water. */
  from: Float32Array;
  to: Float32Array;
  /** The regions its line crosses, from the first shore, `NECK_WIDTH` a neck, −1 for none. */
  regions: Int16Array;
  /** Length over land from shore to shore, and the highest ground on the line (m), estimated. */
  length: Float32Array;
  top: Float32Array;
  /** Largest river on the line (m³/s). */
  river: Float32Array;
  /** The length of the way round by sea (m), −1 where no ship can go round. A ship keeps out of the ice where it can. */
  detour: Float32Array;
  /** Coasts that lie nearest by sea off each shore, `NECK_COASTS` a neck, −1 for none; and how far (m). */
  fromCoasts: Int16Array;
  fromDistance: Float32Array;
  toCoasts: Int16Array;
  toDistance: Float32Array;
}

/** Columns a dam site has for the regions along the river above and below it. */
export const DAM_REACH = 4;

/** Where a river passes between two slopes, one on each bank, that could hold a dam; candidates only. */
export interface SnapshotDams {
  count: number;
  dir: Float32Array;
  region: Int16Array;
  /** The river there (m³/s), and the greatest height the slopes would bear (m), estimated. */
  river: Float32Array;
  height: Float32Array;
  /**
   * How far up the river the water would stand at that height (m), estimated: to where its bed is as
   * high. Often a few kilometers, less than a cell, and then in the dam's own region alone.
   */
  water: Float32Array;
  /** Regions along the river: those the water would stand in, then those below, nearest first; −1 for none. */
  above: Int16Array;
  below: Int16Array;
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
  places: SnapshotPlaces;
  caves: SnapshotCaves;
  necks: SnapshotNecks;
  dams: SnapshotDams;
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
