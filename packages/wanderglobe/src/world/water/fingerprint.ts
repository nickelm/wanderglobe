/**
 * Fingerprints: 16 hexadecimal digits that stand for every bit of a stage's output, to tell
 * whether two browsers made the same world (D-1010). `riverFingerprint` takes a whole water plan,
 * `fingerprintOf` anything made of plain data, typed arrays first of all.
 *
 * Two 32-bit hashes run side by side over 32-bit words. Each step is a bijection of the state for
 * a given word, so one changed word always changes both; two different plans agree by chance once
 * in 2^64. Nothing is sampled.
 *
 * - Typed arrays are read as the machine's own words. Every machine that runs a browser stores
 *   them little end first; a big-endian one would give other fingerprints for the same numbers.
 * - A NaN counts as one value whatever its bits, which the language leaves to the engine. −0 and
 *   0 differ.
 * - The fields `timings` and `ms` are left out wherever they stand: they say how long a stage took.
 */
import { RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { StreamNetwork, StreamState } from './streams';
import { EXTRA_FIELDS } from './types';
import { WaterIndex } from './waterIndex';
import type { FinishedWater } from './waterIndex';

/** A NaN's word (`Float32Array`), and its two words, high and low (`Float64Array`). */
const NAN32 = 0x7fc00000;
const NAN64 = 0x7ff80000;

/** Tags that keep values of different kinds apart. */
const TAG = { null: 1, false: 2, true: 3, number: 4, text: 5, list: 6, record: 7, array: 8 };

/** Fields that hold times taken, which no two runs share. */
const TIMES = new Set(['timings', 'ms']);

const NUMBER = new Float64Array(1);
const NUMBER_WORDS = new Int32Array(NUMBER.buffer);

/** The finalizer of MurmurHash3: every bit of the state reaches every bit of the result. */
function finish(h: number): number {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return h ^ (h >>> 16);
}

const hex8 = (h: number): string => (h >>> 0).toString(16).padStart(8, '0');

/** A running fingerprint: feed it values in a fixed order, then read `hex`. */
export class Fingerprint {
  private a = 0x2f0b4c47;
  private b = 0x51ed270b;

  /** One 32-bit word. */
  word(w: number): this {
    const a = Math.imul(this.a ^ w, 0x9e3779b1);
    this.a = (a << 13) | (a >>> 19);
    const b = Math.imul(this.b ^ w, 0x5bd1e995);
    this.b = (b << 17) | (b >>> 15);
    return this;
  }

  /** A number, by its 64 bits. */
  number(x: number): this {
    NUMBER[0] = x;
    if (x !== x) return this.word(0).word(NAN64);
    return this.word(NUMBER_WORDS[0]!).word(NUMBER_WORDS[1]!);
  }

  text(s: string): this {
    this.word(s.length);
    for (let i = 0; i < s.length; i++) this.word(s.charCodeAt(i));
    return this;
  }

  /** Every element of a typed array, with its type and length. */
  bits(view: ArrayBufferView): this {
    this.text(Object.prototype.toString.call(view)).word(view.byteLength);
    // A stretch of bytes that starts off a word's edge is moved onto one.
    const v =
      view.byteOffset % 4 === 0
        ? view
        : new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice();
    const count = v.byteLength >>> 2;
    const words = new Int32Array(v.buffer, v.byteOffset, count);
    let { a, b } = this;
    const wide = view instanceof Float64Array;
    const float = view instanceof Float32Array;
    for (let i = 0; i < count; i++) {
      let w = words[i]!;
      if (float) {
        if ((w & 0x7fffffff) > 0x7f800000) w = NAN32;
      } else if (wide) {
        // The low word comes first; the high one tells a NaN, but for infinity's own.
        const high = words[i | 1]! & 0x7fffffff;
        if (high >= 0x7ff00000 && (high > 0x7ff00000 || words[i & ~1]! !== 0))
          w = (i & 1) === 0 ? 0 : NAN64;
      }
      a = Math.imul(a ^ w, 0x9e3779b1);
      a = (a << 13) | (a >>> 19);
      b = Math.imul(b ^ w, 0x5bd1e995);
      b = (b << 17) | (b >>> 15);
    }
    this.a = a;
    this.b = b;
    const rest = v.byteLength & 3;
    if (rest > 0) {
      const bytes = new Uint8Array(v.buffer, v.byteOffset + 4 * count, rest);
      let w = 0;
      for (let i = 0; i < rest; i++) w |= bytes[i]! << (8 * i);
      this.word(w);
    }
    return this;
  }

  /**
   * Plain data of any shape: records by their keys in alphabetical order, a field that is
   * undefined as if it were absent, times taken left out.
   */
  value(v: unknown): this {
    if (v === null || v === undefined) return this.word(TAG.null);
    if (typeof v === 'number') return this.word(TAG.number).number(v);
    if (typeof v === 'string') return this.word(TAG.text).text(v);
    if (typeof v === 'boolean') return this.word(v ? TAG.true : TAG.false);
    if (ArrayBuffer.isView(v)) return this.word(TAG.array).bits(v);
    if (Array.isArray(v)) {
      this.word(TAG.list).word(v.length);
      for (const x of v) this.value(x);
      return this;
    }
    if (typeof v !== 'object' || v instanceof Map || v instanceof Set || v instanceof ArrayBuffer)
      throw new TypeError(`No fingerprint for ${Object.prototype.toString.call(v)}`);
    this.word(TAG.record);
    const record = v as Record<string, unknown>;
    for (const key of Object.keys(record).sort())
      if (!TIMES.has(key) && record[key] !== undefined) this.text(key).value(record[key]);
    // Where the record ends: its last field could else pass for the next one's.
    return this.word(0);
  }

  get hex(): string {
    const a = finish(this.a);
    const b = finish(this.b ^ a);
    return hex8(finish(a ^ b)) + hex8(b);
  }
}

/** The fingerprint of any plain data: a typed array, or records and lists of them. */
export function fingerprintOf(value: unknown): string {
  return new Fingerprint().value(value).hex;
}

/** A network's state as `StreamNetwork.state` gives it, also once links have been built. */
function streamState(s: StreamNetwork): StreamState {
  // `joins` holds every stream that ends on a river from the start; building a link adds none.
  const { holds, fans } = s;
  return {
    holds,
    level: s['level'],
    donor: s['donor'],
    receiver: s['receiver'],
    flow: s['flow'],
    area: s['area'],
    joins: Float64Array.from(
      [...s['joins']].flatMap(([c, { p, level, width }]) => [c, p.x, p.y, p.z, level, width]),
    ),
    fans,
    fanCells: Int32Array.from(s['fanCells']),
  };
}

/** The index as a worker hands it over, its pool cut to the plan's own segments. */
function finishedOf(water: WaterIndex): FinishedWater {
  const { pool, coast, ...plan } = water.plan;
  const { streams } = water.source;
  return {
    plan: { ...plan, tide: coast.tide },
    // Streams built since stand behind the plan's segments in the pool.
    count: water.segments.count,
    data: pool.all.data as Float64Array<ArrayBuffer>,
    extra: pool.extra as Float32Array<ArrayBuffer>,
    bins: water['bins'].tables,
    streams: streams && streamState(streams),
    pools: water.pools && { sites: water.pools.sites, volcanicKm2: water.pools.volcanicKm2 },
    places: water.places,
  };
}

/**
 * The water plan's parts by name, each fit for `fingerprintOf`: everything a `FinishedWater`
 * carries but its timings and the room its arrays leave for streams.
 */
export function riverParts(water: FinishedWater | WaterIndex): Record<string, unknown> {
  const { plan, count, data, extra, ...rest } =
    water instanceof WaterIndex ? finishedOf(water) : water;
  const { timings: _, ...own } = plan;
  return {
    ...own,
    ...rest,
    segments: data.subarray(0, count * RIVER_SEGMENT_FIELDS),
    extra: extra.subarray(0, count * EXTRA_FIELDS),
  };
}

/**
 * The fingerprint of a world's whole water plan: every bit of its segments, lines, oxbows, arms,
 * fields, reaches, tide, bins, stream nodes and pools, and every number and name of its forms and
 * places. The same for what the worker hands over and for the index opened from it, at any time.
 */
export function riverFingerprint(water: FinishedWater | WaterIndex): string {
  return fingerprintOf(riverParts(water));
}
