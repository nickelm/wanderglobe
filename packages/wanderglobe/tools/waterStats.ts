/**
 * The water's statistics and checks over a world (tools/water.preview.ts): widths, sinuosity and
 * the bends' regularity from the river index, banks from the twin's ground at stations along the
 * rivers, and the rules no water may break.
 */
import { Vec3d } from '../src/core/vec3d';
import { hashString64 } from '../src/core/rng';
import { NO_SURFACE, RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { neighbors8 } from '../src/world/drainage';
import { cellArea } from '../src/world/water/fields';
import {
  CHANNEL_TYPE_NAMES,
  channelTypeOf,
  EX,
  EX_FLAGS,
  EXTRA_FIELDS,
} from '../src/world/water/types';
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

/** What the water of a world makes, counted by kind and cause; zeros for a world before it. */
export interface WaterCounts {
  waterfalls: {
    caprock: number;
    fault: number;
    hanging: number;
    medianDrop: number;
    tallest: number;
  };
  /** Runs of rapids and their length (km). */
  rapids: { runs: number; km: number };
  deltas: { "bird's-foot": number; lobed: number; cuspate: number; tidal: number };
  estuaries: { 'drowned valley': number; tidal: number };
  fans: { rivers: number; streams: number };
  oxbows: number;
  /** Joined lake cells of the drainage: all, those over 100 km², and the largest (km²). */
  lakes: { all: number; large: number; largestKm2: number; km2: number };
  craterLakes: number;
  hotSprings: number;
  dams: { landslide: number; moraine: number; built: number; beaverPer1000km: number };
  /** The small streams: links, their length (km) and the share of it that is dry, from a sample. */
  streams: { links: number; sampled: number; km: number; dry: number };
}

export function waterCounts(w: WaterWorld, sample = 3000): WaterCounts {
  const out: WaterCounts = {
    waterfalls: { caprock: 0, fault: 0, hanging: 0, medianDrop: 0, tallest: 0 },
    rapids: { runs: 0, km: 0 },
    deltas: { "bird's-foot": 0, lobed: 0, cuspate: 0, tidal: 0 },
    estuaries: { 'drowned valley': 0, tidal: 0 },
    fans: { rivers: 0, streams: 0 },
    oxbows: w.index.oxbows.length - 1,
    lakes: lakeCounts(w),
    craterLakes: 0,
    hotSprings: 0,
    dams: { landslide: 0, moraine: 0, built: 0, beaverPer1000km: 0 },
    streams: { links: 0, sampled: 0, km: 0, dry: 0 },
  };
  if (!w.water) return out;
  const { plan, source, pools } = w.water;
  const drops: number[] = [];
  const count = (o: object, key: string | undefined) => {
    const by = o as Record<string, number>;
    if (key !== undefined && key in by) by[key]!++;
  };
  for (const f of plan.features) {
    if (f.kind === 'waterfall') {
      count(out.waterfalls, f.cause);
      drops.push(f.size);
    } else if (f.kind === 'rapid') {
      out.rapids.runs++;
      out.rapids.km += (f.length ?? 0) / 1000;
    } else if (f.kind === 'delta') count(out.deltas, f.form);
    else if (f.kind === 'estuary') count(out.estuaries, f.form);
    else if (f.kind === 'fan') out.fans.rivers++;
    else if (f.kind === 'dam') count(out.dams, f.form);
  }
  if (drops.length > 0) {
    drops.sort((a, b) => a - b);
    out.waterfalls.medianDrop = drops[drops.length >> 1]!;
    out.waterfalls.tallest = drops[drops.length - 1]!;
  }
  for (const f of pools?.features ?? []) {
    if (f.kind === 'crater-lake') out.craterLakes++;
    if (f.kind === 'hot-spring') out.hotSprings++;
  }
  const { streams } = source;
  if (!streams) return out;
  out.fans.streams = streams.fans.length;
  const cells: number[] = [];
  streams.holds.forEach((h, c) => {
    if (h) cells.push(c);
  });
  out.streams.links = cells.length;
  const step = Math.max(1, cells.length / sample);
  const R = w.params.radius;
  let km = 0;
  let dry = 0;
  let beavers = 0;
  for (let i = 0; i < cells.length; i += step) {
    const c = cells[Math.floor(i)]!;
    const [from, to] = streams.link(c);
    out.streams.sampled++;
    beavers += streams.dams.get(c)?.length ?? 0;
    const d = plan.pool.all.data;
    for (let s = from; s < to; s++) {
      const o = s * F;
      const l =
        (Math.hypot(d[o + 3]! - d[o]!, d[o + 4]! - d[o + 1]!, d[o + 5]! - d[o + 2]!) * R) / 1000;
      km += l;
      if ((plan.pool.extra[s * EXTRA_FIELDS + EX.type]! & EX_FLAGS.dry) !== 0) dry += l;
    }
  }
  out.streams.km = (km * cells.length) / Math.max(1, out.streams.sampled);
  out.streams.dry = dry / Math.max(1e-9, km);
  out.dams.beaverPer1000km = (1000 * beavers) / Math.max(1e-9, km);
  return out;
}

/** The lakes of the global drainage: joined cells with water over them. */
function lakeCounts(w: WaterWorld): WaterCounts['lakes'] {
  const { n } = w.global;
  const { lakeDepth } = w.global.finish.drainage;
  const seen = new Uint8Array(lakeDepth.length);
  const nb = new Int32Array(8);
  const out = { all: 0, large: 0, largestKm2: 0, km2: 0 };
  for (let c = 0; c < lakeDepth.length; c++) {
    if (!(lakeDepth[c]! > 0) || seen[c]) continue;
    const stack = [c];
    seen[c] = 1;
    let area = 0;
    while (stack.length > 0) {
      const a = stack.pop()!;
      const r = a % (n * n);
      area += cellArea(n, r % n, Math.floor(r / n), w.params.radius) / 1e6;
      neighbors8(n, a, nb);
      for (const b of nb)
        if (b >= 0 && lakeDepth[b]! > 0 && !seen[b]) {
          seen[b] = 1;
          stack.push(b);
        }
    }
    out.all++;
    if (area >= 100) out.large++;
    out.km2 += area;
    out.largestKm2 = Math.max(out.largestKm2, area);
  }
  return out;
}

export interface TypeWidths {
  type: string;
  km: number;
  /** Tenth, half and nine tenths of the length are narrower than this, and the widest (m). */
  p10: number;
  p50: number;
  p90: number;
  max: number;
}

/** The rivers' widths by channel type; one row for all of them in a world before the water stage. */
export function widthsByType(w: WaterWorld): TypeWidths[] {
  const d = w.index.segments.data;
  const extra = w.water?.plan.pool.extra;
  const R = w.params.radius;
  const by = new Map<string, [number, number][]>();
  const end = w.index.oxbows[w.index.oxbows.length - 1] ?? w.index.segments.count;
  const last = w.water ? w.water.plan.arms[w.water.plan.arms.length - 1]! : end;
  for (let s = 0; s < last; s++) {
    const o = s * F;
    const name = extra
      ? CHANNEL_TYPE_NAMES[channelTypeOf(extra[s * EXTRA_FIELDS + EX.type]!)]
      : s < w.index.lines[w.index.lines.length - 1]!
        ? 'river'
        : 'oxbow';
    let list = by.get(name);
    if (!list) by.set(name, (list = []));
    list.push([
      0.5 * (d[o + 6]! + d[o + 7]!),
      Math.hypot(d[o + 3]! - d[o]!, d[o + 4]! - d[o + 1]!, d[o + 5]! - d[o + 2]!) * R,
    ]);
  }
  return [...by].map(([type, list]) => {
    const [p10, p50, p90, max] = percentiles(list, [0.1, 0.5, 0.9, 1]) as [
      number,
      number,
      number,
      number,
    ];
    return { type, km: list.reduce((a, x) => a + x[1], 0) / 1000, p10, p50, p90, max };
  });
}

/** What `water.preview.ts` measures of a world. */
export interface WaterStats {
  seed: string;
  tag: string;
  river_km: number;
  width_m: Record<string, number>;
  km_over: Record<string, number>;
  sinuosity: { lowland: number[]; lowlandOutsideLakes: number[]; steep: number[] };
  bends: { cv: number; count: number; medianHalfWavelengthWidths: number };
  bank_height_m: { p10: number; p50: number; p90: number };
  perched_share: number;
  surface_rises: number;
  junction_rises: number;
  width_by_type: TypeWidths[];
  counts: WaterCounts;
}

/** The statistics as Markdown tables. */
export function waterTables(s: WaterStats): string {
  const n = (x: number, digits = 0) =>
    x.toLocaleString('en-US', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      useGrouping: x >= 10_000,
    });
  const c = s.counts;
  const sum = (o: object) => Object.values(o).reduce((a: number, x: number) => a + x, 0);
  const falls = c.waterfalls;
  const table = (head: string[], rows: string[][]) => {
    const wide = head.map((h, i) => Math.max(h.length, 3, ...rows.map((r) => r[i]!.length)));
    const line = (r: string[]) => `| ${r.map((x, i) => x.padEnd(wide[i]!)).join(' | ')} |`;
    return [line(head), `| ${wide.map((w) => '-'.repeat(w)).join(' | ')} |`, ...rows.map(line)];
  };
  const three = (v: readonly number[], digits: number) => v.map((x) => n(x, digits)).join(' / ');
  return [
    `Seed ${s.seed}, ${s.tag}: ${n(s.river_km)} km of rivers.`,
    '',
    ...table(
      ['Measure', 'p10 / p50 / p90'],
      [
        [
          'Bank height (m)',
          three([s.bank_height_m.p10, s.bank_height_m.p50, s.bank_height_m.p90], 2),
        ],
        ['Sinuosity, lowland', three(s.sinuosity.lowland, 2)],
        ['Sinuosity, lowland outside lakes', three(s.sinuosity.lowlandOutsideLakes, 2)],
        ['Sinuosity, steep', three(s.sinuosity.steep, 2)],
      ],
    ),
    '',
    ...table(
      ['Width (m) by length', ...Object.keys(s.width_m)],
      [['All rivers', ...Object.values(s.width_m).map((x) => n(x, 1))]],
    ),
    '',
    ...table(
      ['Channel', 'km', 'p10 (m)', 'p50 (m)', 'p90 (m)', 'widest (m)'],
      s.width_by_type.map((t) => [t.type, n(t.km), n(t.p10), n(t.p50), n(t.p90), n(t.max)]),
    ),
    '',
    ...table(
      ['Feature', 'Count', 'Of these'],
      [
        [
          'Waterfalls',
          n(falls.caprock + falls.fault + falls.hanging),
          `caprock ${falls.caprock}, fault ${falls.fault}, hanging valley ${falls.hanging}; ` +
            `median drop ${n(falls.medianDrop, 1)} m, tallest ${n(falls.tallest, 1)} m`,
        ],
        ['Rapids', n(c.rapids.runs), `${n(c.rapids.km)} km`],
        ['Deltas', n(sum(c.deltas)), list(c.deltas)],
        ['Estuaries', n(sum(c.estuaries)), list(c.estuaries)],
        ['Fans', n(sum(c.fans)), list(c.fans)],
        ['Oxbow lakes', n(c.oxbows), ''],
        [
          'Lakes',
          n(c.lakes.all),
          `${n(c.lakes.large)} over 100 km², the largest ${n(c.lakes.largestKm2)} km², ` +
            `${n(c.lakes.km2)} km² in all`,
        ],
        ['Crater lakes', n(c.craterLakes), ''],
        ['Hot springs', n(c.hotSprings), ''],
        [
          'Dams',
          n(c.dams.landslide + c.dams.moraine + c.dams.built),
          `landslide ${c.dams.landslide}, moraine ${c.dams.moraine}, built ${c.dams.built}; ` +
            `beavers' ${n(c.dams.beaverPer1000km, 1)} per 1000 km of streams`,
        ],
        [
          'Small streams',
          n(c.streams.links),
          `links; ${n(c.streams.km)} km, ${n(100 * c.streams.dry, 1)} % of it dry beds ` +
            `(from ${n(c.streams.sampled)} links)`,
        ],
      ],
    ),
    '',
  ].join('\n');
}

const list = (o: object): string =>
  Object.entries(o)
    .map(([k, v]) => `${k} ${v as number}`)
    .join(', ');
