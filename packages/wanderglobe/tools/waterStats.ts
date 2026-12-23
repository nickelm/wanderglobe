/**
 * The water's statistics and checks over a world (tools/water.preview.ts): widths, sinuosity and
 * the bends' regularity from the river index, banks from the twin's ground at stations along the
 * rivers, and the rules no water may break.
 */
import { Vec3d } from '../src/core/vec3d';
import { hashString64 } from '../src/core/rng';
import { NO_SURFACE, RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import type { WaterWorld } from './waterWorld';

const F = RIVER_SEGMENT_FIELDS;

export interface LineReach {
  line: number;
  /** Segment range. */
  from: number;
  to: number;
  length: number;
  width: number;
  gradient: number;
  sinuosity: number;
}

/** Weighted percentiles of `xs` (value, weight). */
export function percentiles(xs: [number, number][], ps: readonly number[]): number[] {
  const s = [...xs].sort((a, b) => a[0] - b[0]);
  const total = s.reduce((a, x) => a + x[1], 0);
  return ps.map((p) => {
    let c = 0;
    for (const [v, w] of s) {
      c += w;
      if (c >= p * total) return v;
    }
    return s.length ? s[s.length - 1]![0] : NaN;
  });
}

/** The index's lines cut in reaches of about 25 widths (at least 1.5 km). */
export function reaches(w: WaterWorld): LineReach[] {
  const data = w.index.segments.data;
  const R = w.params.radius;
  const out: LineReach[] = [];
  for (let k = 0; k + 1 < w.index.lines.length; k++) {
    const s0 = w.index.lines[k]!;
    const s1 = w.index.lines[k + 1]!;
    let from = s0;
    let len = 0;
    let ww = 0;
    for (let s = s0; s < s1; s++) {
      const o = s * F;
      const l =
        Math.hypot(
          data[o + 3]! - data[o]!,
          data[o + 4]! - data[o + 1]!,
          data[o + 5]! - data[o + 2]!,
        ) * R;
      len += l;
      ww += l * 0.5 * (data[o + 6]! + data[o + 7]!);
      const mean = ww / Math.max(len, 1e-6);
      if (len >= Math.max(1500, 25 * mean) || s + 1 === s1) {
        const a = from * F;
        const chord =
          Math.hypot(
            data[o + 3]! - data[a]!,
            data[o + 4]! - data[a + 1]!,
            data[o + 5]! - data[a + 2]!,
          ) * R;
        const drop = data[a + 8]! < NO_SURFACE / 2 ? data[a + 8]! - data[o + 9]! : 0;
        out.push({
          line: k,
          from,
          to: s + 1,
          length: len,
          width: mean,
          gradient: drop / Math.max(len, 1),
          sinuosity: len / Math.max(chord, 1),
        });
        from = s + 1;
        len = 0;
        ww = 0;
      }
    }
  }
  return out;
}

/**
 * The half-wavelengths of the bends (m, in channel widths) on lowland reaches: the distances
 * between the centerline's inflections. Their coefficient of variation is about 0.1 to 0.2 for a
 * sine train and 0.5 to 0.7 for natural rivers.
 */
export function bendLengths(
  w: WaterWorld,
  maxGradient = 0.002,
): { cv: number; count: number; median: number } {
  const data = w.index.segments.data;
  const R = w.params.radius;
  const all: number[] = [];
  const cvs: [number, number][] = [];
  for (let k = 0; k + 1 < w.index.lines.length; k++) {
    const s0 = w.index.lines[k]!;
    const s1 = w.index.lines[k + 1]!;
    if (s1 - s0 < 8) continue;
    let len = 0;
    let ww = 0;
    for (let s = s0; s < s1; s++) {
      const o = s * F;
      const l =
        Math.hypot(
          data[o + 3]! - data[o]!,
          data[o + 4]! - data[o + 1]!,
          data[o + 5]! - data[o + 2]!,
        ) * R;
      len += l;
      ww += (l * (data[o + 6]! + data[o + 7]!)) / 2;
    }
    const width = ww / len;
    const drop = data[s0 * F + 8]! - data[(s1 - 1) * F + 9]!;
    if (drop / len > maxGradient || len < 60 * width) continue;
    // Only rivers that meander: a straight one's inflections are noise.
    const a0 = s0 * F;
    const b0 = (s1 - 1) * F + 3;
    const chord =
      Math.hypot(
        data[b0]! - data[a0]!,
        data[b0 + 1]! - data[a0 + 1]!,
        data[b0 + 2]! - data[a0 + 2]!,
      ) * R;
    if (len < 1.2 * chord) continue;
    // Resample at 1.5 widths and smooth, then read the turning's sign.
    const step = 1.5 * width;
    const pts: Vec3d[] = [];
    let carry = 0;
    for (let s = s0; s < s1; s++) {
      const o = s * F;
      const a = new Vec3d(data[o]!, data[o + 1]!, data[o + 2]!);
      const b = new Vec3d(data[o + 3]!, data[o + 4]!, data[o + 5]!);
      const l = a.distanceTo(b) * R;
      let t = carry;
      while (t < l) {
        pts.push(a.clone().addScaled(b.clone().addScaled(a, -1), t / Math.max(l, 1e-9)));
        t += step;
      }
      carry = t - l;
    }
    const turn: number[] = [];
    for (let i = 1; i + 1 < pts.length; i++) {
      const u = pts[i]!.clone().addScaled(pts[i - 1]!, -1);
      const v = pts[i + 1]!.clone().addScaled(pts[i]!, -1);
      const c = u.clone().cross(v);
      turn.push((c.dot(pts[i]!) / Math.max(1e-30, u.length() * v.length())) * 1);
    }
    const sm = turn.map((_, i) => {
      let a = 0;
      let n = 0;
      for (let j = Math.max(0, i - 1); j <= Math.min(turn.length - 1, i + 1); j++) {
        a += turn[j]!;
        n++;
      }
      return a / n;
    });
    const bends: number[] = [];
    let last = -1;
    for (let i = 1; i < sm.length; i++)
      if (sm[i - 1]! * sm[i]! < 0) {
        if (last >= 0) bends.push((i - last) * 1.5);
        last = i;
      }
    if (bends.length < 4) continue;
    all.push(...bends);
    const m = bends.reduce((a, x) => a + x, 0) / bends.length;
    const sd = Math.sqrt(bends.reduce((a, x) => a + (x - m) ** 2, 0) / bends.length);
    cvs.push([sd / m, bends.length]);
  }
  const total = cvs.reduce((a, x) => a + x[1], 0);
  all.sort((a, b) => a - b);
  return {
    cv: cvs.reduce((a, x) => a + x[0] * x[1], 0) / Math.max(1, total),
    count: total,
    median: all[all.length >> 1] ?? NaN,
  };
}

/** A station on a river: its center, the unit normal in the ground (to the left), the half-width. */
export interface Station {
  seg: number;
  c: Vec3d;
  n: Vec3d;
  hw: number;
  surface: number;
}

/** `count` stations spread over the index's river segments by length, the same every run. */
export function stations(w: WaterWorld, count: number, minWidth = 0): Station[] {
  const data = w.index.segments.data;
  const end = w.index.lines[w.index.lines.length - 1]!;
  const cum = new Float64Array(end + 1);
  for (let s = 0; s < end; s++) {
    const o = s * F;
    const keep =
      Math.min(data[o + 6]!, data[o + 7]!) >= minWidth &&
      data[o + 8]! < NO_SURFACE / 2 &&
      data[o + 9]! > 1;
    cum[s + 1] =
      cum[s]! +
      (keep
        ? Math.hypot(
            data[o + 3]! - data[o]!,
            data[o + 4]! - data[o + 1]!,
            data[o + 5]! - data[o + 2]!,
          )
        : 0);
  }
  const out: Station[] = [];
  let s = 0;
  for (let i = 0; i < count; i++) {
    const jitter = Number(hashString64(`station-${i}`) % 1000n) / 1000;
    const x = ((i + jitter) / count) * cum[end]!;
    while (s < end - 1 && cum[s + 1]! <= x) s++;
    const o = s * F;
    const t = (x - cum[s]!) / Math.max(cum[s + 1]! - cum[s]!, 1e-18);
    const a = new Vec3d(data[o]!, data[o + 1]!, data[o + 2]!);
    const b = new Vec3d(data[o + 3]!, data[o + 4]!, data[o + 5]!);
    const ab = b.clone().addScaled(a, -1);
    const c = a.clone().addScaled(ab, t).normalize();
    const n = c.clone().cross(ab).normalize();
    out.push({
      seg: s,
      c,
      n,
      hw: 0.25 * (data[o + 6]! + data[o + 7]!),
      surface: data[o + 8]! + (data[o + 9]! - data[o + 8]!) * t,
    });
  }
  return out;
}

export interface BankStats {
  stations: number;
  /** Bank height over the drawn water at 5, 15 and 40 m past the water's edge: median, p90 (m). */
  at: { past: number; p50: number; p90: number }[];
  /** The bank height, the most of the ground within 15 m past the edge, per station (m). */
  heights: number[];
  /** Share of stations where the ground within 40 m past a bank lies under the water. */
  perched: number;
}

/** The drawn banks at stations: the ground beside the water over the water's drawn level. */
export async function bankStats(w: WaterWorld, st: readonly Station[]): Promise<BankStats> {
  const R = w.params.radius;
  const off = (s: Station, x: number) =>
    s.c
      .clone()
      .addScaled(s.n, x / R)
      .normalize();
  await w.twin.load(st.flatMap((s) => [off(s, -s.hw - 60), s.c, off(s, s.hw + 60)]));
  const past = [5, 15, 40];
  const rows: number[][] = past.map(() => []);
  const heights: number[] = [];
  let perched = 0;
  for (const s of st) {
    const level = w.level(s.c);
    let top = -Infinity;
    let under = false;
    for (const side of [-1, 1]) {
      past.forEach((p, i) => {
        const g = w.twin.final(off(s, side * (s.hw + p)));
        rows[i]!.push(g - level);
        if (p <= 15) top = Math.max(top, g - level);
        if (g < level - 0.3) under = true;
      });
    }
    heights.push(top);
    if (under) perched++;
  }
  const q = (xs: number[], p: number) =>
    [...xs].sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))]!;
  return {
    stations: st.length,
    at: past.map((p, i) => ({ past: p, p50: q(rows[i]!, 0.5), p90: q(rows[i]!, 0.9) })),
    heights,
    perched: perched / Math.max(1, st.length),
  };
}
