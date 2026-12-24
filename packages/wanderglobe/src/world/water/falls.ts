/**
 * Waterfalls and rapids along a finished line. Both only lower the water: a fall gathers part of
 * the descent below its lip into one drop and leaves a gorge that closes where the old profile
 * comes down to it, as a knickpoint that works upstream leaves one; a rapid gathers the descent of
 * a few widths at its head and leaves a pool below. Falls form
 *
 * - where the bed passes from hard rock onto soft, read from the rock function;
 * - at a fault, where the bed's rock changes with its domain;
 * - where a small valley hangs over a glacial trough or a deeper river.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import type { RockSample } from '../geology/rockAt';
import { RockFunction } from '../geology/rockAt';
import { ROCK_PROFILES } from '../geology/rocks';
import { hash3 } from './hash';
import { smoothstep } from './hydraulics';
import type { FallCause } from './features';
import { hypot as hypot3 } from '../../core/exact';
import { ChannelType, EX_FLAGS } from './types';
import { LP, LP_FIELDS } from './lines';

export const FALL_TUNING = {
  /** Least and greatest drop (m), and the least descent per distance round a fall. */
  drop: [3, 90] as [number, number],
  /** The greatest drop from a hanging valley (m). */
  tallest: 144,
  slope: 0.0025,
  /** The bed is read this often (m), and the rock below it at these depths (m). */
  step: 160,
  below: [8, 22] as [number, number],
  /** The share of the erodibility a hard rock stays under, and how much softer the rock below is. */
  hard: 0.75,
  contrast: 1.7,
  /** The gorge below a fall runs this far (m) at the most, on this slope. */
  gorge: [500, 3200] as [number, number],
  grade: 0.0012,
  /** A fall's face: meters along the stream per meter of drop, and the least (m). */
  face: 0.2,
  faceMin: 2,
  /** The plunge pool: width and depth against the reach's, its length in widths. */
  poolWidth: 1.45,
  poolDepth: [0.28, 7] as [number, number],
  poolLength: 1.3,
};

export const RAPID_TUNING = {
  /** A rapid and its pool: this many widths long; the share of it that falls. */
  spacing: 8,
  share: 0.2,
  /** Slopes over which rapids form (m/m), and those over which they run into one cascade. */
  slope: [0.002, 0.005] as [number, number],
  steep: [0.03, 0.06] as [number, number],
  /** The most one rapid falls (m). */
  drop: 3.2,
  /** Rapids kept in the record: least drop of one (m), least flood (m³/s), and the pool (m) that parts two. */
  record: [0.9, 25, 700] as [number, number, number],
};

/** A fall chosen on a line: where its lip stands and what it drops. */
export interface FallSite {
  /** Distance along the line (m). */
  s: number;
  drop: number;
  cause: FallCause;
  /** `RockKind` of the lip. */
  rock: number;
}

/** A fall or rapid as it was put on a line. */
export interface FallMark {
  /** Index of the lip's point in the line. */
  point: number;
  drop: number;
  width: number;
  qbf: number;
  /** Depth of the plunge pool (m). */
  pool: number;
  cause: FallCause;
  rock: number;
}

const SAMPLE = {} as RockSample;

interface BedRock {
  k: number;
  rock: number;
  domain: number;
  intrusion: number;
}

function bedAt(rock: RockFunction, d: Readonly<Vec3d>, h: number, out: BedRock): BedRock {
  rock.sample(d, h, SAMPLE);
  out.k = ROCK_PROFILES[SAMPLE.bedrock]!.k / Math.max(0.1, SAMPLE.hardness);
  out.rock = SAMPLE.bedrock;
  out.domain = SAMPLE.domain;
  out.intrusion = SAMPLE.intrusion;
  return out;
}

const st = (L: Float64Array, i: number) => L[i * LP_FIELDS + LP.station]!;
const surf = (L: Float64Array, i: number) => L[i * LP_FIELDS + LP.surf]!;

/** The first point at or past station `s` from `i` on. */
function pointPast(L: Float64Array, s: number, i = 0): number {
  const m = L.length / LP_FIELDS;
  while (i < m - 1 && st(L, i) < s) i++;
  return i;
}

/** The line's water at station `s`. */
export function levelAt(L: Float64Array, s: number): number {
  const j = pointPast(L, s);
  if (j === 0) return surf(L, 0);
  const a = st(L, j - 1);
  const b = st(L, j);
  const f = Math.min(1, Math.max(0, (s - a) / Math.max(1e-9, b - a)));
  return surf(L, j - 1) + (surf(L, j) - surf(L, j - 1)) * f;
}

/**
 * The falls of a line from its rock: at every passage from hard rock onto rock at least `contrast`
 * times as erodible, with a drop from the descent the gorge below it has to close in.
 */
export function rockFalls(
  L: Float64Array,
  rock: RockFunction,
  salt: number,
  key: number,
): FallSite[] {
  const t = FALL_TUNING;
  const m = L.length / LP_FIELDS;
  const s0 = st(L, 0);
  const s1 = st(L, m - 1);
  const found: FallSite[] = [];
  const d = new Vec3d();
  const up: BedRock = { k: 1, rock: 0, domain: -1, intrusion: -1 };
  const down: BedRock = { k: 1, rock: 0, domain: -1, intrusion: -1 };
  const deep: BedRock = { k: 1, rock: 0, domain: -1, intrusion: -1 };
  let i = 0;
  let have = false;
  const put = (s: number) => {
    i = pointPast(L, s, i);
    const o = i * LP_FIELDS;
    d.set(L[o]!, L[o + 1]!, L[o + 2]!);
    return o;
  };
  for (let s = s0 + 100; s < s1 - t.gorge[0]; s += t.step) {
    const o = put(s);
    if ((L[o + LP.type]! & EX_FLAGS.drowned) !== 0) {
      have = false;
      continue;
    }
    const w = L[o + LP.surf]!;
    const next = bedAt(rock, d, w - L[o + LP.depth]!, down);
    if (have && up.k <= t.hard) {
      let ratio = next.k / up.k;
      if (ratio < t.contrast && next.k <= t.hard) {
        // A hard bed over soft rock not yet reached: the fall undercuts it.
        for (const h of t.below) ratio = Math.max(ratio, bedAt(rock, d, w - h, deep).k / next.k);
        if (hash3(key, found.length + Math.round(s), salt ^ 0x51f) > 0.3) ratio = 0;
      }
      if (ratio >= t.contrast) {
        const q = L[o + LP.qbf]!;
        const h1 = hash3(key, Math.round(s), salt ^ 0x9e1);
        const h2 = hash3(key, Math.round(s), salt ^ 0x2b7);
        const run = Math.min(s1 - s, t.gorge[0] + (t.gorge[1] - t.gorge[0]) * h1 * h1);
        const fell = w - levelAt(L, s + run) - t.grade * run;
        const most = t.drop[1];
        const want = fell * (0.2 + 0.7 * h2 * h2) * smoothstep(1.2, 3, ratio + 0.6);
        const drop = want > 0 ? most * (1 - exact.exp(-want / most)) : 0;
        if (drop >= t.drop[0] && fell / run >= t.slope && q > 1)
          found.push({
            s,
            drop,
            cause: next.domain !== up.domain ? 'fault' : 'caprock',
            rock: up.rock,
          });
      }
    }
    up.k = next.k;
    up.rock = next.rock;
    up.domain = next.domain;
    up.intrusion = next.intrusion;
    have = true;
  }
  return found;
}

/** Of the sites, the tallest first, those whose gorges do not run into each other. */
export function chooseFalls(L: Float64Array, sites: FallSite[]): FallSite[] {
  const kept: { site: FallSite; end: number }[] = [];
  const order = [...sites].sort((a, b) => b.drop - a.drop || a.s - b.s);
  for (const f of order) {
    const end = gorgeEnd(L, f);
    if (kept.every((k) => end < k.site.s - 60 || f.s > k.end + 60)) kept.push({ site: f, end });
  }
  return kept.map((k) => k.site).sort((a, b) => a.s - b.s);
}

/** Where the gorge below fall `f` comes out: the station from which the line lies below it. */
function gorgeEnd(L: Float64Array, f: FallSite): number {
  const m = L.length / LP_FIELDS;
  const foot = levelAt(L, f.s) - f.drop;
  for (let i = pointPast(L, f.s); i < m; i++)
    if (surf(L, i) <= foot - FALL_TUNING.grade * (st(L, i) - f.s)) return st(L, i);
  return st(L, m - 1);
}

/** The values between points `i − 1` and `i` of a line at station `s`, as a row. */
function rowAt(L: Float64Array, i: number, s: number): Float64Array {
  const a = (i - 1) * LP_FIELDS;
  const b = i * LP_FIELDS;
  const f = Math.min(
    1,
    Math.max(0, (s - L[a + LP.station]!) / Math.max(1e-9, L[b + LP.station]! - L[a + LP.station]!)),
  );
  const row = new Float64Array(LP_FIELDS);
  for (let k = 0; k < LP_FIELDS; k++) row[k] = L[a + k]! + (L[b + k]! - L[a + k]!) * f;
  row[LP.type] = L[a + LP.type]!;
  const l = hypot3(row[0]!, row[1]!, row[2]!);
  row[0]! /= l;
  row[1]! /= l;
  row[2]! /= l;
  row[LP.station] = s;
  return row;
}

/** How much of a line a fall takes from its lip (m): its face and its plunge pool. */
export function fallRoom(width: number, drop: number): number {
  const t = FALL_TUNING;
  return Math.max(t.faceMin, t.face * drop) + Math.max(8, t.poolLength * width) + 4;
}

/**
 * Puts the falls on a line: a lip, a face and a plunge pool for each, and the gorge below it.
 * Returns the new line and the marks of its falls.
 */
export function placeFalls(
  L: Float64Array,
  falls: readonly FallSite[],
): { line: Float64Array; marks: FallMark[] } {
  if (falls.length === 0) return { line: L, marks: [] };
  const t = FALL_TUNING;
  const m = L.length / LP_FIELDS;
  /** The new line's points: a row of its own, or the number of the old line's that stays as it is. */
  const rows: (Float64Array | number)[] = [];
  const marks: FallMark[] = [];
  const row = (i: number) => L.slice(i * LP_FIELDS, (i + 1) * LP_FIELDS);
  let i = 0;
  for (const f of falls) {
    const j = Math.max(1, pointPast(L, f.s, i));
    while (i < j) rows.push(i++);
    const lip = rowAt(L, j, f.s);
    const level = lip[LP.surf]!;
    const width = lip[LP.width]!;
    const face = Math.max(t.faceMin, t.face * f.drop);
    const length = Math.max(8, t.poolLength * width);
    if (f.s + fallRoom(width, f.drop) >= st(L, m - 1)) continue;
    // The face runs straight on from the reach above it.
    const before = rows[rows.length - 1]!;
    const last = typeof before === 'number' ? st(L, before) : before[LP.station]!;
    if (lip[LP.station]! - last < 1.5 && rows.length > 1) rows.pop();
    const pool = Math.min(t.poolDepth[1], t.poolDepth[0] * f.drop);
    const foot = (s: number) => level - f.drop - t.grade * Math.max(0, s - f.s - face);
    const close = (r: Float64Array): boolean => {
      // The gorge at a row: deeper, narrower and steeper than the valley it is cut into.
      const w = foot(r[LP.station]!);
      const old = r[LP.surf]!;
      if (old <= w) return false;
      const deep = old - w;
      r[LP.surf] = r[LP.step] = w;
      r[LP.cut]! += deep;
      const k = smoothstep(0, 10, deep);
      const floor = 0.35 * r[LP.width]! + 3;
      r[LP.floor] = Math.min(r[LP.floor]!, r[LP.floor]! + (floor - r[LP.floor]!) * k);
      r[LP.floorRight] = Math.min(
        r[LP.floorRight]!,
        r[LP.floorRight]! + (floor - r[LP.floorRight]!) * k,
      );
      r[LP.wall] = Math.max(r[LP.wall]!, r[LP.wall]! + (1.35 - r[LP.wall]!) * k);
      r[LP.trough]! *= 1 - k;
      r[LP.levee]! *= 1 - k;
      r[LP.terrace]! *= 1 - k;
      r[LP.braid]! *= 1 - k;
      return true;
    };
    lip[LP.type] = (lip[LP.type]! & ~(EX_FLAGS.fall | EX_FLAGS.foot)) | EX_FLAGS.fall;
    lip[LP.width]! *= 0.92;
    marks.push({
      point: rows.length,
      drop: f.drop,
      width: lip[LP.width]!,
      qbf: lip[LP.qbf]!,
      pool: pool + lip[LP.depth]!,
      cause: f.cause,
      rock: f.rock,
    });
    rows.push(lip);
    const at = (s: number) => {
      let q = j;
      while (q < m - 1 && st(L, q) < s) q++;
      return rowAt(L, q, s);
    };
    const base = at(f.s + face);
    close(base);
    base[LP.surf] = base[LP.step] = level - f.drop;
    const basin = at(f.s + face + 0.45 * length);
    close(basin);
    const out = at(f.s + face + length);
    close(out);
    base[LP.type] = (base[LP.type]! & ~EX_FLAGS.fall) | EX_FLAGS.foot;
    base[LP.width]! *= 1.2;
    base[LP.depth]! += 0.8 * pool;
    basin[LP.width]! *= t.poolWidth;
    basin[LP.depth]! += pool;
    rows.push(base, basin, out);
    // On down the gorge until the old profile lies lower.
    i = j;
    while (i < m && st(L, i) < f.s + face + length + 1) i++;
    while (i < m) {
      const r = row(i);
      if (!close(r)) break;
      rows.push(r);
      i++;
    }
  }
  while (i < m) rows.push(i++);
  const line = new Float64Array(rows.length * LP_FIELDS);
  for (let k = 0; k < rows.length;) {
    const r = rows[k]!;
    if (typeof r !== 'number') {
      line.set(r, k++ * LP_FIELDS);
      continue;
    }
    // The old line's points in one piece, as far as they follow on each other.
    let run = 1;
    while (rows[k + run] === r + run) run++;
    line.set(L.subarray(r * LP_FIELDS, (r + run) * LP_FIELDS), k * LP_FIELDS);
    k += run;
  }
  // Nothing rises at the seams.
  let prev = Infinity;
  for (let k = 0; k < rows.length; k++) {
    const o = k * LP_FIELDS;
    prev = Math.min(prev, line[o + LP.surf]!);
    line[o + LP.surf] = line[o + LP.step] = prev;
  }
  return { line, marks };
}

/** A run of rapids: from the point where it begins, its descent, length and highest single drop. */
export interface RapidMark {
  point: number;
  drop: number;
  highest: number;
  width: number;
  qbf: number;
  length: number;
}

/**
 * Gathers the descent of steep reaches into rapids: over each `spacing` widths the water falls at
 * the head and stands nearly level behind. Returns the runs of rapids worth recording.
 */
export function stepRapids(L: Float64Array, salt: number, key: number): RapidMark[] {
  const t = RAPID_TUNING;
  const m = L.length / LP_FIELDS;
  const out: RapidMark[] = [];
  const old = new Float64Array(m);
  for (let i = 0; i < m; i++) old[i] = surf(L, i);
  const skip = EX_FLAGS.drowned | EX_FLAGS.dry | EX_FLAGS.fall | EX_FLAGS.foot;
  let i = 0;
  let cell = 0;
  let ended = -Infinity;
  while (i < m - 2) {
    const o = i * LP_FIELDS;
    const width = Math.max(3, L[o + LP.width]!);
    let span = width * t.spacing * (0.65 + 0.7 * hash3(key, cell++, salt ^ 0x77d1));
    const ahead = pointPast(L, st(L, i) + span, i);
    const slope = (old[i]! - old[ahead]!) / Math.max(1, st(L, ahead) - st(L, i));
    if (slope * span > t.drop) span = t.drop / slope;
    let j = i + 1;
    let whole = (L[o + LP.type]! & skip) === 0;
    while (j < m - 1 && st(L, j) - st(L, i) < span) {
      if ((L[j * LP_FIELDS + LP.type]! & skip) !== 0) {
        whole = false;
        break;
      }
      j++;
    }
    const length = st(L, j) - st(L, i);
    const drop = old[i]! - old[j]!;
    const g = drop / Math.max(1, length);
    const much =
      smoothstep(t.slope[0], t.slope[1], g) * (1 - smoothstep(t.steep[0], t.steep[1], g));
    if (whole && j - i >= 2 && drop > 0.15 && length > 0.4 * span && much > 0) {
      const head = Math.max(st(L, i + 1) - st(L, i), t.share * length);
      let last = i;
      for (let q = i + 1; q < j; q++) {
        const x = st(L, q) - st(L, i);
        const f = x / length;
        // Nine tenths of the fall over the head, the rest along the pool.
        const stepped =
          x <= head ? (0.9 * x) / head : 0.9 + (0.1 * (x - head)) / Math.max(1, length - head);
        const w = old[i]! - drop * (f + (Math.max(f, stepped) - f) * much);
        L[q * LP_FIELDS + LP.surf] = Math.max(old[j]!, w);
        if (x <= head + 1) last = q;
      }
      const made = old[i]! - surf(L, last);
      const q = L[o + LP.qbf]!;
      if (made >= t.record[0] && q >= t.record[1] && much > 0.4) {
        const run = out[out.length - 1];
        if (run && st(L, i) - ended < t.record[2]) {
          run.length = st(L, last) - st(L, run.point);
          run.drop = old[run.point]! - surf(L, last);
          run.highest = Math.max(run.highest, made);
        } else out.push({ point: i, drop: made, highest: made, width, qbf: q, length: head });
        ended = st(L, last);
      }
    }
    i = j;
  }
  let prev = Infinity;
  for (let k = 0; k < m; k++) {
    const o = k * LP_FIELDS;
    prev = Math.min(prev, L[o + LP.surf]!);
    L[o + LP.surf] = L[o + LP.step] = prev;
  }
  return out;
}

/**
 * The fall by which a small valley drops onto the floor of the one it joins: the descent of the
 * line's last stretch, from `reach` m before its end, or null where it is not worth one.
 */
export function hangingFall(
  L: Float64Array,
  reach: number,
  end: number,
  rock: number,
  least = FALL_TUNING.drop[0],
): FallSite | null {
  const m = L.length / LP_FIELDS;
  const s1 = st(L, m - 1);
  const s = s1 - reach;
  if (s < st(L, 0) + 40) return null;
  const lip = levelAt(L, s);
  const drop = Math.min(FALL_TUNING.tallest, lip - end - FALL_TUNING.grade * reach - 0.05);
  if (!(drop >= least)) return null;
  return { s, drop, cause: 'hanging', rock };
}

export function isWashType(type: number): boolean {
  return (type & 15) === ChannelType.Wash;
}
