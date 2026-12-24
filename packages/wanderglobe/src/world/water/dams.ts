/**
 * Dams: what holds a river back, and the water behind it. A dam is a point on a line and a height;
 * the water behind it stands level from there up to where the river first reaches that level, as
 * wide as the valley lies at that height, and leaves over the dam in one drop. The body of the dam
 * is the ground the channel section holds round the water's lower end (`channelSection.ts`).
 *
 * - **Landslides** block rivers in steep valleys; the river leaves in rapids over the debris.
 * - **Moraines** are ridges a glacier left at the lower end of its lake (`moraine`).
 * - **Beavers** dam small streams of temperate and boreal country, often several in a row.
 * - **Built** dams come from outside: `WaterPlanInput.dams`, for the history simulation. The plan
 *   makes their water, the edit stack their walls (`damWalls.ts`).
 */
import * as exact from '../../core/exact';
import { DEG } from '../../core/units';
import { Vec3d } from '../../core/vec3d';
import { Biome } from '../biomes';
import type { WaterForm } from './forms';
import { hash3 } from './hash';
import { smoothstep } from './hydraulics';
import { LP, LP_FIELDS } from './lines';
import { levelAt } from './falls';
import { ChannelType, EX_FLAGS } from './types';

export type DamKind = 'landslide' | 'moraine' | 'beaver' | 'built';

/** A dam somebody builds: the historian's order to the water plan. */
export interface BuiltDam {
  /** Any place near the river; the dam stands at the river's nearest point. */
  at: { x: number; y: number; z: number };
  /** How high it holds the water over the river's old level (m). */
  height: number;
  /** A name or id of the caller's, given back with the feature. */
  tag?: string;
}

export const DAM_TUNING = {
  landslide: {
    /** One site in so many meters of steep valley. */
    apart: 60_000,
    flood: [4, 320] as [number, number],
    slope: [0.004, 0.035] as [number, number],
    height: [5, 20] as [number, number],
    /** Meters along the river the debris takes per meter of height. */
    face: 5,
  },
  beaver: {
    biomes: [
      Biome.Taiga,
      Biome.TemperateGrassland,
      Biome.TemperateForest,
      Biome.TemperateRainforest,
      Biome.Moorland,
      Biome.Wetland,
    ] as number[],
    /** Beavers live poleward of this: the wetlands and moors nearer the equator have none. */
    latitude: 30 * DEG,
    /** Share of the streams that suit them where they live. */
    share: 0.3,
    flood: [0.15, 7] as [number, number],
    slope: [0.0015, 0.022] as [number, number],
    height: [0.8, 1.7] as [number, number],
    most: 4,
    apart: [130, 330] as [number, number],
  },
  /** The widest water a dam holds (m), and a built dam's greatest height (m). */
  widest: 640,
  tallest: 60,
};

/** A dam as it was put on a line. */
export interface DamMark {
  /** Station of the dam (m) along the line. */
  s: number;
  height: number;
  /** Length of the water behind it and its greatest width (m). */
  length: number;
  width: number;
  kind: DamKind;
  tag?: string;
  /** The outlet's lip: its unit direction and level (m). */
  at: [number, number, number];
  level: number;
}

const st = (L: Float64Array, i: number) => L[i * LP_FIELDS + LP.station]!;

/** Half the width (m) of the valley's water `rise` m over the river's old level, at a row. */
function spread(L: Float64Array, o: number, rise: number): number {
  const bank = Math.max(0.2, 0.5 * (L[o + LP.left]! + L[o + LP.right]!));
  const floor = Math.min(L[o + LP.floor]!, L[o + LP.floorRight]!);
  const half = 0.5 * L[o + LP.width]!;
  if (rise <= bank) return half * (1 + 0.12 * (rise / bank));
  const over = rise - bank;
  return (
    half * 1.12 + floor * smoothstep(0, 1.2, over) + (over + 1) / Math.max(0.12, L[o + LP.wall]!)
  );
}

/**
 * Puts a dam on a line at station `s`, `height` m over the river there. Returns the new line, or
 * null where the water would back up past the line's start, into a lake or over a fall.
 */
export function placeDam(
  L: Float64Array,
  s: number,
  height: number,
  kind: DamKind,
  face: number,
  tag?: string,
): { line: Float64Array; mark: DamMark } | null {
  const m = L.length / LP_FIELDS;
  if (s <= st(L, 0) + 20 || s >= st(L, m - 1) - face - 10) return null;
  const old = levelAt(L, s);
  const level = old + height;
  let i = 0;
  while (i < m && st(L, i) < s) i++;
  // Up to where the river stands as high.
  let u = i - 1;
  const bad = EX_FLAGS.drowned | EX_FLAGS.fall | EX_FLAGS.foot;
  while (u >= 0 && L[u * LP_FIELDS + LP.surf]! < level) {
    if ((L[u * LP_FIELDS + LP.type]! & bad) !== 0) return null;
    u--;
  }
  if (u < 0) return null;
  const upSurf = L[u * LP_FIELDS + LP.surf]!;
  const nextSurf = L[(u + 1) * LP_FIELDS + LP.surf]!;
  const f = (upSurf - level) / Math.max(1e-6, upSurf - nextSurf);
  const s0 = st(L, u) + (st(L, u + 1) - st(L, u)) * Math.min(1, f);
  const length = s - s0;
  if (length < 12) return null;
  const row = (x: number): Float64Array => {
    let j = 1;
    while (j < m - 1 && st(L, j) < x) j++;
    const a = (j - 1) * LP_FIELDS;
    const b = j * LP_FIELDS;
    const t = Math.min(
      1,
      Math.max(
        0,
        (x - L[a + LP.station]!) / Math.max(1e-9, L[b + LP.station]! - L[a + LP.station]!),
      ),
    );
    const r = new Float64Array(LP_FIELDS);
    for (let k = 0; k < LP_FIELDS; k++) r[k] = L[a + k]! + (L[b + k]! - L[a + k]!) * t;
    r[LP.type] = L[a + LP.type]!;
    const l = exact.hypot(r[0]!, r[1]!, r[2]!);
    for (let k = 0; k < 3; k++) r[k]! /= l;
    r[LP.station] = x;
    return r;
  };
  const rows: Float64Array[] = [];
  for (let k = 0; k <= u; k++) rows.push(L.slice(k * LP_FIELDS, (k + 1) * LP_FIELDS));
  let widest = 0;
  const own = row(s)[LP.width]!;
  const full = Math.min(DAM_TUNING.widest, 2 * spread(row(s), 0, height));
  // The water's lower end rounds off toward the outlet over half its width.
  const round = Math.max(6, Math.min(0.5 * length, 0.45 * full));
  const steps = Math.max(
    8,
    Math.min(60, Math.ceil(length / Math.max(6, Math.min(60, 0.2 * full)))),
  );
  const stations = new Set<number>();
  for (let k = 0; k <= steps; k++) stations.add(s0 + (length * k) / steps);
  for (const x of [1, 0.75, 0.5, 0.3, 0.15, 0.05]) stations.add(s - x * round);
  const wander = hash3(Math.round(s), Math.round(100 * height), 0x4d1) * 50;
  for (const x of [...stations].sort((a, b) => a - b)) {
    const last = rows[rows.length - 1]!;
    if (x - last[LP.station]! < 0.5) continue;
    const r = row(x);
    const rise = Math.max(0, level - r[LP.surf]!);
    const w0 = r[LP.width]!;
    const end = Math.min(1, Math.max(0, (s - x) / round));
    const shore =
      1 +
      0.12 * exact.sin(x / (0.31 * full + 9) + wander) +
      0.08 * exact.sin(x / (0.13 * full + 5));
    let w = Math.min(DAM_TUNING.widest, 2 * spread(r, 0, rise)) * (rise > 0.3 ? shore : 1);
    w = Math.max(own * 0.9, own * 0.9 + (w - own * 0.9) * Math.sqrt(1 - exact.pow(1 - end, 2)));
    r[LP.width] = Math.max(x < s - round ? w0 : own * 0.9, w);
    widest = Math.max(widest, r[LP.width]!);
    r[LP.surf] = r[LP.step] = level;
    r[LP.depth]! += rise * 0.9;
    const grown = 0.5 * (r[LP.width]! - w0);
    const bank = Math.max(0.35, Math.min(r[LP.left]!, 0.5 + 0.04 * height));
    r[LP.left] = r[LP.right] = r[LP.left]! + (bank - r[LP.left]!) * Math.min(1, rise);
    r[LP.floor] = Math.max(6, r[LP.floor]! - grown);
    r[LP.floorRight] = Math.max(6, r[LP.floorRight]! - grown);
    r[LP.braid]! *= 1 - Math.min(1, rise);
    r[LP.levee] = r[LP.terrace] = r[LP.white] = 0;
    r[LP.type] = ChannelType.Straight | (r[LP.type]! & EX_FLAGS.stream);
    rows.push(r);
  }
  const lip = rows[rows.length - 1]!;
  lip[LP.depth] = Math.min(lip[LP.depth]!, 0.6 + 0.02 * lip[LP.width]!);
  if (face <= 4 * height) lip[LP.type] = (lip[LP.type]! & ~EX_FLAGS.foot) | EX_FLAGS.fall;
  const foot = row(s + face);
  if (face <= 4 * height) foot[LP.type] = foot[LP.type]! | EX_FLAGS.foot;
  rows.push(foot);
  for (let k = i; k < m; k++)
    if (st(L, k) > s + face + 0.5) rows.push(L.slice(k * LP_FIELDS, (k + 1) * LP_FIELDS));
  const line = new Float64Array(rows.length * LP_FIELDS);
  rows.forEach((r, k) => line.set(r, k * LP_FIELDS));
  let prev = Infinity;
  for (let o = 0; o < line.length; o += LP_FIELDS) {
    prev = Math.min(prev, line[o + LP.surf]!);
    line[o + LP.surf] = line[o + LP.step] = prev;
  }
  return {
    line,
    mark: {
      s,
      height,
      length,
      width: widest,
      kind,
      at: [lip[0]!, lip[1]!, lip[2]!],
      level,
      ...(tag === undefined ? {} : { tag }),
    },
  };
}

/** The landslides of a line: stations and heights, a few per hundred kilometers of steep valley. */
export function landslides(
  L: Float64Array,
  salt: number,
  river: number,
): { s: number; height: number }[] {
  const t = DAM_TUNING.landslide;
  const m = L.length / LP_FIELDS;
  const out: { s: number; height: number }[] = [];
  const cell = 2500;
  for (let i = 3; i < m - 4; i++) {
    // One draw per stretch, at its first point.
    const n = Math.floor(st(L, i) / cell);
    if (n === Math.floor(st(L, i - 1) / cell)) continue;
    if (hash3(river, n, salt ^ 0x1d5) > cell / t.apart) continue;
    const o = i * LP_FIELDS;
    const q = L[o + LP.qbf]!;
    const a = Math.max(0, i - 3) * LP_FIELDS;
    const b = Math.min(m - 1, i + 3) * LP_FIELDS;
    const g =
      (L[a + LP.surf]! - L[b + LP.surf]!) / Math.max(1, L[b + LP.station]! - L[a + LP.station]!);
    const deep = Math.max(L[o + LP.cut]!, 14 * L[o + LP.trough]!, 20 * L[o + LP.canyon]!);
    if (q < t.flood[0] || q > t.flood[1] || g < t.slope[0] || g > t.slope[1] || deep < 6) continue;
    if (L[o + LP.wall]! < 0.35) continue;
    const h =
      t.height[0] + (t.height[1] - t.height[0]) * exact.pow(hash3(river, n, salt ^ 0x2e7), 1.6);
    out.push({ s: st(L, i), height: Math.min(h, 0.75 * deep) });
  }
  return out;
}

/** The beaver dams of a stream's line of slope `g` in biome `biome`: stations and heights. */
export function beaverDams(
  L: Float64Array,
  biome: number,
  g: number,
  salt: number,
  cell: number,
): { s: number; height: number }[] {
  if (!beaversLive(biome, L[LP.qbf]!, g, salt, cell)) return [];
  const t = DAM_TUNING.beaver;
  const total = st(L, L.length / LP_FIELDS - 1);
  const out: { s: number; height: number }[] = [];
  let s = 120 + 500 * hash3(cell, 71, salt);
  const count = 1 + Math.floor(t.most * hash3(cell, 72, salt));
  for (let i = 0; i < count && s < total - 80; i++) {
    out.push({
      s,
      height: t.height[0] + (t.height[1] - t.height[0]) * hash3(cell, 80 + i, salt),
    });
    s += t.apart[0] + (t.apart[1] - t.apart[0]) * hash3(cell, 90 + i, salt);
  }
  return out;
}

/** Whether beavers dam the stream of cell `cell`. */
export function beaversLive(
  biome: number,
  flood: number,
  g: number,
  salt: number,
  cell: number,
): boolean {
  const t = DAM_TUNING.beaver;
  return (
    t.biomes.includes(biome) &&
    flood >= t.flood[0] &&
    flood <= t.flood[1] &&
    g >= t.slope[0] &&
    g <= t.slope[1] &&
    hash3(cell, 70, salt) < t.share
  );
}

/**
 * The moraine at a glacial lake's lower end: a ridge in an arc round the outlet at `at`, open to
 * the lake, where `along` is the outlet's course. The river's own valley cuts through it after.
 */
export function moraine(
  at: Readonly<Vec3d>,
  along: Readonly<Vec3d>,
  level: number,
  height: number,
  half: number,
  radius: number,
  key: number,
  salt: number,
): WaterForm[] {
  const side = new Vec3d(at.x, at.y, at.z).cross(along).normalize();
  const pieces = 8;
  const pts: { p: Vec3d; h: number }[] = [];
  for (let i = 0; i <= pieces; i++) {
    const x = (2 * i) / pieces - 1;
    // Down the valley at the middle, back along the lake at the ends.
    const back = 90 - 0.75 * half * x * x;
    const p = new Vec3d(at.x, at.y, at.z)
      .addScaled(side, (x * half) / radius)
      .addScaled(along, back / radius)
      .normalize();
    const h = height * (1 - 0.75 * x * x) * (0.75 + 0.5 * hash3(key, i, salt ^ 0x6b3));
    pts.push({ p, h });
  }
  const out: WaterForm[] = [];
  for (let i = 0; i < pieces; i++)
    out.push({
      kind: 'strip',
      a: pts[i]!.p,
      b: pts[i + 1]!.p,
      halfA: 16,
      halfB: 16,
      levelA: level + pts[i]!.h,
      levelB: level + pts[i + 1]!.h,
      slope: 0.24,
      fertile: 0,
    });
  return out;
}
