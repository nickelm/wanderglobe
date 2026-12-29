/**
 * The drawn ground and the water plan as the browser's cache keeps them (WP-2.175): what a world is
 * opened from without reading its bare ground or planning its rivers again. Some 190 MB of numbers
 * go into about 50, without losing a bit:
 *
 * - every large array is stored by its bytes' places (all first bytes, then all second ones …),
 *   where neighbors are alike, and deflated (`CompressionStream`, which every browser with WebGPU
 *   has);
 * - a segment ends where the next one begins, so its lower end is stored as the bits that differ
 *   from the next one's upper end: nearly always none;
 * - a sample of the drawn ground as what it differs from the plane through the three before it.
 *
 * `unpackGround` compares what it made with the fingerprints taken before, and gives null where they
 * differ: the caller then makes the ground and the plan as for a new world.
 */
import { TILE_TEXELS } from '../../core/tiles';
import { RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { DrawnGround } from './drawnGround';
import { fingerprintOf, riverFingerprint } from './fingerprint';
import { STREAM_ROOM } from './pool';
import { EXTRA_FIELDS } from './types';
import type { FinishedWater } from './waterIndex';

/** Counts up with every change of the packed form. */
export const PACKED_WATER_VERSION = 1;

const ARRAYS = {
  Uint8Array,
  Int16Array,
  Uint16Array,
  Int32Array,
  Uint32Array,
  Float32Array,
  Float64Array,
};
type ArrayName = keyof typeof ARRAYS;
type Numbers = InstanceType<(typeof ARRAYS)[ArrayName]>;

/** A typed array, deflated. */
export interface PackedArray {
  packed: ArrayName;
  length: number;
  bytes: Uint8Array<ArrayBuffer>;
}

/** The drawn ground and the plan, packed, with their fingerprints. */
export interface PackedGround {
  version: number;
  ground: (PackedArray | null)[];
  groundPrint: string;
  /** The plan but its segments: plain data whose large arrays are packed. */
  plan: unknown;
  count: number;
  data: PackedArray[];
  extra: PackedArray[];
  /** `riverFingerprint` of the plan. */
  print: string;
}

/** Arrays under this many bytes are kept as they are. */
const SMALL = 4096;

/** `bytes` through a compressor or its inverse; `most` is the length to expect. */
async function through(
  bytes: Uint8Array<ArrayBuffer>,
  stream: CompressionStream | DecompressionStream,
  length?: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = stream.writable.getWriter();
  // What goes wrong is told by the reader below.
  void writer.write(bytes).catch(() => undefined);
  void writer.close().catch(() => undefined);
  const parts: Uint8Array[] = [];
  const out = length === undefined ? null : new Uint8Array(length);
  let at = 0;
  const reader = (stream.readable as ReadableStream<Uint8Array>).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (out) {
      if (at + value.length > out.length) throw new RangeError('More bytes than were packed');
      out.set(value, at);
    } else parts.push(value);
    at += value.length;
  }
  if (out) {
    if (at !== out.length) throw new RangeError('Fewer bytes than were packed');
    return out;
  }
  const all = new Uint8Array(at);
  at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

async function packArray(a: Numbers): Promise<PackedArray> {
  const width = a.BYTES_PER_ELEMENT;
  const from = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const by = new Uint8Array(from.length);
  const n = a.length;
  for (let b = 0; b < width; b++)
    for (let i = 0, o = b * n, p = b; i < n; i++, p += width) by[o + i] = from[p]!;
  return {
    packed: a.constructor.name as ArrayName,
    length: n,
    bytes: await through(by, new CompressionStream('deflate-raw')),
  };
}

async function unpackArray({ packed, length, bytes }: PackedArray): Promise<Numbers> {
  const a = new ARRAYS[packed](length);
  const width = a.BYTES_PER_ELEMENT;
  const by = await through(bytes, new DecompressionStream('deflate-raw'), a.byteLength);
  const to = new Uint8Array(a.buffer);
  for (let b = 0; b < width; b++)
    for (let i = 0, o = b * length, p = b; i < length; i++, p += width) to[p] = by[o + i]!;
  return a;
}

const isPacked = (v: object): v is PackedArray => 'packed' in v && 'bytes' in v;

/** Plain data with its large arrays packed. */
async function packTree(v: unknown): Promise<unknown> {
  if (typeof v !== 'object' || v === null) return v;
  // Copied: the packed form is handed over while the plan stays whole.
  if (ArrayBuffer.isView(v))
    return v.byteLength < SMALL ? (v as Numbers).slice() : packArray(v as Numbers);
  // The lists hold features and forms of a few numbers each.
  if (Array.isArray(v)) return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) out[k] = await packTree(x);
  return out;
}

async function unpackTree(v: unknown): Promise<unknown> {
  if (typeof v !== 'object' || v === null || ArrayBuffer.isView(v) || Array.isArray(v)) return v;
  if (isPacked(v)) return unpackArray(v);
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) out[k] = await unpackTree(x);
  return out;
}

/** Per field of a segment's record the one whose next row it is told by; the others stand alone. */
const DATA_FROM: Readonly<Record<number, number>> = { 3: 0, 4: 1, 5: 2, 7: 6, 9: 8, 11: 10 };
const EXTRA_FROM: Readonly<Record<number, number>> = {
  1: 0,
  3: 2,
  5: 4,
  7: 6,
  9: 8,
  11: 10,
  18: 17,
  21: 20,
  27: 26,
  31: 30,
};

/** The 32-bit words of a record's array, and how many a field has. */
const wordsOf = (a: Float32Array | Float64Array) => ({
  words: new Uint32Array(a.buffer, a.byteOffset, a.byteLength / 4),
  per: a.BYTES_PER_ELEMENT / 4,
});

/** The records of `count` segments, a packed array per field. */
async function packRecords(
  a: Float32Array | Float64Array,
  count: number,
  fields: number,
  from: Readonly<Record<number, number>>,
): Promise<PackedArray[]> {
  const { words, per } = wordsOf(a);
  const row = fields * per;
  const out: PackedArray[] = [];
  for (let f = 0; f < fields; f++) {
    const column = a instanceof Float64Array ? new Float64Array(count) : new Float32Array(count);
    const w = new Uint32Array(column.buffer);
    for (let i = 0; i < count; i++)
      for (let q = 0; q < per; q++) w[i * per + q] = words[i * row + f * per + q]!;
    const next = from[f];
    if (next !== undefined)
      for (let i = 0; i + 1 < count; i++)
        for (let q = 0; q < per; q++) w[i * per + q]! ^= words[(i + 1) * row + next * per + q]!;
    out.push(await packArray(column));
  }
  return out;
}

async function unpackRecords(
  columns: readonly PackedArray[],
  a: Float32Array | Float64Array,
  count: number,
  from: Readonly<Record<number, number>>,
): Promise<void> {
  const { words, per } = wordsOf(a);
  const row = columns.length * per;
  // A field told by another comes after it.
  for (let f = 0; f < columns.length; f++) {
    const column = await unpackArray(columns[f]!);
    const w = new Uint32Array(column.buffer);
    const next = from[f];
    for (let i = 0; i < count; i++)
      for (let q = 0; q < per; q++) {
        const told =
          next === undefined || i + 1 === count ? 0 : words[(i + 1) * row + next * per + q]!;
        words[i * row + f * per + q] = w[i * per + q]! ^ told;
      }
  }
}

const N = TILE_TEXELS;

/** A tile of the drawn ground as its samples' steps off the plane through those before. */
function steps(t: Int16Array): Int16Array<ArrayBuffer> {
  const out = new Int16Array(t.length);
  for (let y = 0, i = 0; y < N; y++)
    for (let x = 0; x < N; x++, i++) {
      const west = x > 0 ? t[i - 1]! : 0;
      const north = y > 0 ? t[i - N]! : 0;
      // Whole numbers, whose lowest sixteen bits are kept: the way back is exact.
      out[i] = t[i]! - (x > 0 && y > 0 ? west + north - t[i - N - 1]! : west + north);
    }
  return out;
}

/** `steps` undone, in place. */
function levels(t: Int16Array): Int16Array {
  for (let y = 0, i = 0; y < N; y++)
    for (let x = 0; x < N; x++, i++) {
      const west = x > 0 ? t[i - 1]! : 0;
      const north = y > 0 ? t[i - N]! : 0;
      t[i] = t[i]! + (x > 0 && y > 0 ? west + north - t[i - N - 1]! : west + north);
    }
  return t;
}

/** Packs a world's drawn ground and its plan (as `WaterIndex.finished` gives it), whose fingerprint is `print`. */
export async function packGround(
  tiles: DrawnGround['tiles'],
  water: FinishedWater,
  print: string,
): Promise<PackedGround> {
  const { count, data, extra, ...plan } = water;
  const ground: (PackedArray | null)[] = [];
  for (const t of tiles) ground.push(t && (await packArray(steps(t))));
  return {
    version: PACKED_WATER_VERSION,
    ground,
    groundPrint: fingerprintOf(tiles),
    plan: await packTree(plan),
    count,
    data: await packRecords(data, count, RIVER_SEGMENT_FIELDS, DATA_FROM),
    extra: await packRecords(extra, count, EXTRA_FIELDS, EXTRA_FROM),
    print,
  };
}

/** What a stored ground opens a world with. */
export interface UnpackedGround {
  tiles: (Int16Array | null)[];
  water: FinishedWater;
  print: string;
}

/** The ground and the plan of a packed one; null where it is of another form or not what was packed. */
export async function unpackGround(p: PackedGround): Promise<UnpackedGround | null> {
  if (p.version !== PACKED_WATER_VERSION) return null;
  const tiles: (Int16Array | null)[] = [];
  for (const t of p.ground) tiles.push(t && levels((await unpackArray(t)) as Int16Array));
  if (fingerprintOf(tiles) !== p.groundPrint) return null;
  // As `SegmentPool` leaves a plan: with room for the first streams.
  const room = p.count + STREAM_ROOM;
  const data = new Float64Array(room * RIVER_SEGMENT_FIELDS);
  const extra = new Float32Array(room * EXTRA_FIELDS);
  await unpackRecords(p.data, data, p.count, DATA_FROM);
  await unpackRecords(p.extra, extra, p.count, EXTRA_FROM);
  const plan = (await unpackTree(p.plan)) as Omit<FinishedWater, 'count' | 'data' | 'extra'>;
  const water: FinishedWater = { ...plan, count: p.count, data, extra };
  return riverFingerprint(water) === p.print ? { tiles, water, print: p.print } : null;
}

/** The bytes of a packed ground (its arrays'). */
export function packedBytes(p: PackedGround): number {
  let bytes = 0;
  const seen = (v: unknown): void => {
    if (ArrayBuffer.isView(v)) bytes += v.byteLength;
    else if (typeof v === 'object' && v !== null) Object.values(v).forEach(seen);
  };
  seen(p);
  return bytes;
}

/** The arrays of packed or unpacked data, to hand over without a copy. */
export function buffersOf(v: unknown, out = new Set<ArrayBuffer>()): ArrayBuffer[] {
  if (ArrayBuffer.isView(v)) out.add(v.buffer as ArrayBuffer);
  else if (typeof v === 'object' && v !== null) for (const x of Object.values(v)) buffersOf(x, out);
  return [...out];
}
