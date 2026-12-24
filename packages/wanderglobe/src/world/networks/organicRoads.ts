/**
 * Organic roads (P-043's _Organic roads_, D-536, D-541, WP-2.104a): a road's small irregularity
 * in plan, in profile and across, by class, faded to nothing near the structures and ends that
 * pin it.
 *
 * - **The wobble** (`wobblePlan`): a seeded lateral displacement of the plan's centerline after
 *   the router's line is rounded, resampled and wandered — three sines per link with wavelengths
 *   in the class's band (D-541: a great road 0.5 m at 150 to 300 m, a cart road 1.5 m at 80 to
 *   200 m, a track 2.5 m at 60 to 150 m). Its curvature, `Σ aⱼ (2π / λⱼ)²`, keeps within the
 *   share `WOBBLE_CURVE` of the class's tightest radius, less what the routed line already
 *   curves there, so no bend is tighter than the class allows. No fade on side slopes (P-043:
 *   the formation follows the moved line; 2 m on a 30% slope moves the road's height 0.6 m).
 * - **The undulation** (`undulateDesign`): small rises and dips added to the profile's design
 *   (a great road 0.2 m at 200 to 400 m, a cart road 0.5 m at 80 to 200 m, a track 0.8 m at 40
 *   to 120 m), each sine held to half the class's vertical curve (`1/K`), and scaled down where
 *   the design runs near its grade bound so the road keeps its class's grade.
 * - **The section** (`roadSection`, at load): the formation's half-width widened by 0 to
 *   `width` of itself along the road (one-sided, so the painted road stays on its formation),
 *   a crossfall along the station — out-sloped on hillsides, banked into curves, varying
 *   between the class's bounds — and a great road's crown, carried per segment into the edit
 *   stack's spline (stack.ts's `sectionAt`, gpuEdits.ts's `eSection`), so the twins draw them.
 *
 * **Pins** (D-536, D-541, P-043's _The fade near seams_): every term multiplies by a pin field,
 * 0 within `pin[0]` m of a pinned run and full from `pin[1]` m — the link's ends (its junctions
 * and the settlements it meets), its river crossings (the abutments), its bores with their
 * mouths' ramps (`RAMP` m more), its arches, and where the fill or the cut stands near a
 * structure's threshold. The section's pin is the road's retention span (D-663), the same
 * stations that keep `κ` at zero round every portal.
 *
 * Every term is a pure function of the seed, the link and its plan; each has a switch
 * (`ORGANIC_SWITCHES`, `organicSwitches`) so its cost and its look can be measured alone.
 */
import * as exact from '../../core/exact';
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import { Vec3d } from '../../core/vec3d';
import type { ClassKey } from './link';
import { ROAD_KINDS, ROUTE_CLASSES } from './router';
import {
  SECTION_WORDS,
  UNDULATION_PARAMS,
  UNDULATION_WAVES,
  WAVE_CURVE,
  WAVE_SLOPE,
} from '../edits/organic';

/** One road class's organic figures (D-541's table; tuning values). */
export interface OrganicClass {
  /** The wobble's amplitude (m) and its wavelengths' band (m). */
  wobble: { amp: number; band: readonly [number, number] };
  /** The undulation's amplitude (m) and its wavelengths' band (m). */
  undulation: { amp: number; band: readonly [number, number] };
  /** The crossfall's bounds (m/m) away from a bend, the most a bend banks it, and the crown. */
  camber: { min: number; max: number; bank: number; crown: number };
  /** The formation widened by 0 to this share of its half-width along the road. */
  width: number;
  /** The pin field: 0 within the first distance (m) of a pinned run, 1 from the second. */
  pin: readonly [number, number];
}

/**
 * D-541's figures by route class: the main road a great road, the local and the mountain road
 * cart roads, the track a track. The footpath and the game trail keep their own wobble
 * (`WANDER_TUNING`) and edit no ground (D-066).
 */
export const ORGANIC_ROADS: Partial<Record<ClassKey, OrganicClass>> = {
  main: {
    wobble: { amp: 0.5, band: [150, 300] },
    undulation: { amp: 0.2, band: [200, 400] },
    camber: { min: 0, max: 0, bank: 0.04, crown: 0.02 },
    width: 0.05,
    pin: [10, 40],
  },
  local: {
    wobble: { amp: 1.5, band: [80, 200] },
    undulation: { amp: 0.5, band: [80, 200] },
    camber: { min: 0.01, max: 0.04, bank: 0.04, crown: 0 },
    width: 0.1,
    pin: [10, 40],
  },
  mountainRoad: {
    wobble: { amp: 1.5, band: [80, 200] },
    undulation: { amp: 0.5, band: [80, 200] },
    camber: { min: 0.01, max: 0.04, bank: 0.04, crown: 0 },
    width: 0.1,
    pin: [10, 40],
  },
  track: {
    wobble: { amp: 2.5, band: [60, 150] },
    undulation: { amp: 0.8, band: [40, 120] },
    camber: { min: 0, max: 0.06, bank: 0.06, crown: 0 },
    width: 0.15,
    pin: [5, 20],
  },
};

/** The wobble's curvature keeps within this share of 1 / the class's tightest radius. */
export const WOBBLE_CURVE = 0.5;
/** Each undulation sine's curvature keeps within this share of 1 / the class's vertical curve. */
export const UNDULATION_CURVE = 0.5;
/** Sines per term, with wavelengths drawn log-uniformly in the class's band. */
export const ORGANIC_SINES = 3;
/** A bore's pin reaches this much further (m): its mouth's ramp and cone (MOUTH.approach). */
export const RAMP = 30;
/** Fill or cut within this many m of a structure's threshold pins the profile there. */
export const THRESHOLD_MARGIN = 2;
/** The fill (m) past which a corridor is drawn as a causeway (CAUSEWAY_FILL), less a meter. */
export const CAUSEWAY_PIN = 5;

/** Which of the organic terms are on. */
export interface OrganicSwitches {
  wobble: boolean;
  undulation: boolean;
  camber: boolean;
  width: boolean;
}

/**
 * The defaults (WP-2.104a, D-726): the surface on (its edited tiles within P-043's 3%); the
 * wobble off, its stored points making an edited tile about 2% dearer on the GPU and 5% on the
 * CPU twin, at and over the bound (`?roadWobble=1`, `ROAD_WOBBLE=1`).
 */
export const ORGANIC_SWITCHES: Readonly<OrganicSwitches> = {
  wobble: false,
  undulation: true,
  camber: true,
  width: true,
};

/**
 * The switches from a lookup of named values ('0' off, '1' on, absent the default): the app's
 * URL (`roadWobble`, `roadUndulation`, `roadCamber`, `roadWidth`, and `organic=0` for all) and
 * the tools' environment (`ROAD_WOBBLE`, …, `ORGANIC=0`) through their own name mapping.
 */
export function organicSwitches(
  get: (name: 'all' | keyof OrganicSwitches) => string | null | undefined,
): OrganicSwitches {
  const all = get('all');
  const one = (k: keyof OrganicSwitches) => {
    const v = get(k);
    if (v === '0') return false;
    if (v === '1') return true;
    if (all === '0') return false;
    if (all === '1') return true;
    return ORGANIC_SWITCHES[k];
  };
  return {
    wobble: one('wobble'),
    undulation: one('undulation'),
    camber: one('camber'),
    width: one('width'),
  };
}

/** The tools' switches from the environment: ORGANIC, ROAD_WOBBLE, ROAD_UNDULATION, ROAD_CAMBER, ROAD_WIDTH. */
export function organicSwitchesFromEnv(env: Record<string, string | undefined>): OrganicSwitches {
  const names = {
    all: 'ORGANIC',
    wobble: 'ROAD_WOBBLE',
    undulation: 'ROAD_UNDULATION',
    camber: 'ROAD_CAMBER',
    width: 'ROAD_WIDTH',
  } as const;
  return organicSwitches((k) => env[names[k]]);
}

/** A pinned run of stations [from, to] (m) and the fade's two distances beyond it. */
export type PinRun = readonly [from: number, to: number, inner: number, outer: number];

function smooth(e0: number, e1: number, x: number): number {
  if (e1 <= e0) return x < e0 ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** The pin field at station `s`: the product over the runs of each one's fade. */
export function pinAt(s: number, pins: readonly PinRun[]): number {
  let p = 1;
  for (const [a, b, inner, outer] of pins) {
    const d = s < a ? a - s : s > b ? s - b : 0;
    p *= smooth(inner, outer, d);
    if (p === 0) return 0;
  }
  return p;
}

/** A seeded sum of sines: wavelengths log-uniform in `band`, random phases, weights summing to 1. */
export interface Sines {
  k: number[];
  phase: number[];
  weight: number[];
}

export function drawSines(seed: WorldSeed, stream: string, band: readonly [number, number]): Sines {
  const r = rng(seed, 'alignment').fork('organic').fork(stream);
  const k: number[] = [];
  const phase: number[] = [];
  const weight: number[] = [];
  let sum = 0;
  for (let j = 0; j < ORGANIC_SINES; j++) {
    const lambda = band[0] * exact.pow(band[1] / band[0], (j + r.nextFloat()) / ORGANIC_SINES);
    k.push((2 * Math.PI) / lambda);
    phase.push(2 * Math.PI * r.nextFloat());
    const w = 0.5 + r.nextFloat();
    weight.push(w);
    sum += w;
  }
  for (let j = 0; j < weight.length; j++) weight[j]! /= sum;
  return { k, phase, weight };
}

/** The sum at station `s` (−1 to 1) and its curvature's bound per unit amplitude, Σ wⱼ kⱼ². */
export function sinesAt(w: Sines, s: number): number {
  let v = 0;
  for (let j = 0; j < w.k.length; j++) v += w.weight[j]! * exact.sin(w.k[j]! * s + w.phase[j]!);
  return v;
}
export function sinesCurve(w: Sines): number {
  let c = 0;
  for (let j = 0; j < w.k.length; j++) c += w.weight[j]! * w.k[j]! * w.k[j]!;
  return c;
}

/** The plan's arguments the wobble reads (a LinkPlan's). */
export interface WobblePlan {
  network: number;
  line: number;
  points: Float64Array;
  s: Float64Array;
  cls: Uint8Array;
  crossings: readonly { lo: number; hi: number; record: number[] }[];
}

/** The keys of the classes, by code (link.ts's CLASS_KEYS, passed in to keep the import one way). */
export type ClassOf = (code: number) => ClassKey | null;

/**
 * The plan's pins for the wobble and the undulation: its ends, its river crossings and the
 * extra runs given (a profile's bores with their ramps, its arches); per point the class's fade.
 */
export function planPins(
  s: ArrayLike<number>,
  crossings: readonly { lo: number; hi: number }[],
  extra: readonly [number, number, number][] = [],
): [number, number, number][] {
  const n = s.length;
  const runs: [number, number, number][] = [
    [-Infinity, s[0]!, 0],
    [s[n - 1]!, Infinity, 0],
  ];
  for (const c of crossings) runs.push([s[c.lo]!, s[c.hi]!, 0]);
  runs.push(...extra);
  return runs;
}

/** The pin field per point: each run's fade by the point's class (the third value: m more). */
export function pinField(
  s: ArrayLike<number>,
  cls: ArrayLike<number>,
  classOf: ClassOf,
  runs: readonly [number, number, number][],
): Float64Array {
  const n = s.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const key = classOf(cls[i]!);
    const o = key ? ORGANIC_ROADS[key] : undefined;
    if (!o) continue;
    const pins = runs.map(([a, b, more]): PinRun => [a, b, o.pin[0] + more, o.pin[1] + more]);
    out[i] = pinAt(s[i]!, pins);
  }
  return out;
}

/**
 * The lateral offsets (m, + to the left: up × along) of the wobble at every point of `plan`,
 * with the pin field `pin` (per point): the class's amplitude, held to its curvature budget less
 * the routed line's own curvature there, the budget smoothed along so the scale bends nothing.
 */
export function wobbleOffsets(
  plan: WobblePlan,
  seed: WorldSeed,
  radius: number,
  classOf: ClassOf,
  pin: ArrayLike<number>,
): Float64Array {
  const n = plan.s.length;
  const off = new Float64Array(n);
  if (n < 3) return off;
  const P = plan.points;
  const at = (i: number, v: Vec3d) => v.set(P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!);
  // The routed line's curvature per point (1/m): the turn between the chords either side.
  const kappa = new Float64Array(n);
  const a = new Vec3d();
  const b = new Vec3d();
  const c = new Vec3d();
  const u = new Vec3d();
  const v = new Vec3d();
  for (let i = 1; i + 1 < n; i++) {
    at(i - 1, a);
    at(i, b);
    at(i + 1, c);
    u.subVectors(b, a);
    v.subVectors(c, b);
    const lu = u.length();
    const lv = v.length();
    if (!(lu > 0 && lv > 0)) continue;
    const cos = Math.min(1, Math.max(-1, u.dot(v) / (lu * lv)));
    kappa[i] = exact.acos(cos) / (0.5 * (lu + lv) * radius);
  }
  const sines = new Map<ClassKey, Sines>();
  const scale = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const key = classOf(plan.cls[i]!);
    const o = key ? ORGANIC_ROADS[key] : undefined;
    if (!o || !(pin[i]! > 0)) continue;
    let w = sines.get(key!);
    if (!w) {
      w = drawSines(seed, `wobble/${plan.network}/${plan.line}/${key}`, o.wobble.band);
      sines.set(key!, w);
    }
    const budget = WOBBLE_CURVE / ROUTE_CLASSES[key!].minRadius;
    const amp = Math.min(o.wobble.amp, budget / sinesCurve(w));
    scale[i] = Math.max(0, Math.min(1, (1 / ROUTE_CLASSES[key!].minRadius - kappa[i]!) / budget));
    off[i] = amp * sinesAt(w, plan.s[i]!);
  }
  // The curvature's scale: its least within 40 m either way, then averaged over 60 m.
  const step = Math.max(1, plan.s[1]! - plan.s[0]!);
  const least = new Float64Array(n);
  const r0 = Math.max(1, Math.round(40 / step));
  for (let i = 0; i < n; i++) {
    let m = 1;
    for (let j = Math.max(0, i - r0); j <= Math.min(n - 1, i + r0); j++) m = Math.min(m, scale[j]!);
    least[i] = m;
  }
  const r1 = Math.max(1, Math.round(30 / step));
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let cnt = 0;
    for (let j = Math.max(0, i - r1); j <= Math.min(n - 1, i + r1); j++) {
      sum += least[j]!;
      cnt++;
    }
    off[i] = off[i]! * (sum / cnt) * pin[i]!;
  }
  return off;
}

/**
 * The plan's points moved sideways by `off` (m, + left), its arc lengths measured again and its
 * crossings' stations (`record[0]`) carried to the new arc lengths: the points' indices, and so
 * the crossings' spans, stay.
 */
export function applyOffsets<T extends WobblePlan & { s: Float64Array; points: Float64Array }>(
  plan: T,
  off: ArrayLike<number>,
  radius: number,
): T {
  const n = plan.s.length;
  const P = plan.points;
  const out = new Float64Array(P.length);
  const p = new Vec3d();
  const t = new Vec3d();
  const left = new Vec3d();
  for (let i = 0; i < n; i++) {
    p.set(P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!);
    const o = off[i]!;
    if (o === 0 || n < 2) {
      out.set([p.x, p.y, p.z], i * 3);
      continue;
    }
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(n - 1, i + 1);
    t.set(
      P[i1 * 3]! - P[i0 * 3]!,
      P[i1 * 3 + 1]! - P[i0 * 3 + 1]!,
      P[i1 * 3 + 2]! - P[i0 * 3 + 2]!,
    );
    left.copy(p).cross(t);
    const l = left.length();
    if (!(l > 0)) {
      out.set([p.x, p.y, p.z], i * 3);
      continue;
    }
    p.addScaled(left, o / (l * radius)).normalize();
    out.set([p.x, p.y, p.z], i * 3);
  }
  const s = new Float64Array(n);
  for (let i = 1; i < n; i++)
    s[i] =
      s[i - 1]! +
      exact.hypot(
        out[i * 3]! - out[i * 3 - 3]!,
        out[i * 3 + 1]! - out[i * 3 - 2]!,
        out[i * 3 + 2]! - out[i * 3 - 1]!,
      ) *
        radius;
  // A crossing's station: its fraction between the old points' stations, on the new ones.
  const crossings = plan.crossings.map((c) => {
    const old = c.record[0]!;
    let k = Math.max(0, Math.min(n - 2, c.lo));
    while (k > 0 && plan.s[k]! > old) k--;
    while (k + 2 < n && plan.s[k + 1]! <= old) k++;
    const span = plan.s[k + 1]! - plan.s[k]!;
    const f = span > 0 ? (old - plan.s[k]!) / span : 0;
    const record = c.record.slice();
    record[0] = s[k]! + (s[k + 1]! - s[k]!) * f;
    return { ...c, record };
  });
  return { ...plan, points: out, s, crossings };
}

/**
 * The runs of points marked in `mask` as [first station, last station, more] (the third: extra
 * pin reach, m).
 */
export function maskRuns(
  s: ArrayLike<number>,
  mask: ArrayLike<number>,
  more: number,
): [number, number, number][] {
  const out: [number, number, number][] = [];
  const n = s.length;
  let i = 0;
  while (i < n) {
    if (!mask[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < n && mask[j + 1]) j++;
    out.push([s[i]!, s[j]!, more]);
    i = j + 1;
  }
  return out;
}

/** What the section reads of one corridor's run. */
export interface SectionInput {
  key: ClassKey;
  /** The run's points (unit directions, xyz), their stations along it (m), design and ground. */
  points: Float64Array;
  station: ArrayLike<number>;
  design: ArrayLike<number>;
  ground: ArrayLike<number>;
  /** The ground's rise to the left and to the right per record point (`Alignments.side`). */
  side: ArrayLike<number> | null;
  /** The record's index of the run's first point (for `side`). */
  first: number;
  /** The retention span [from, to] (m) and its fade: the pin field across (D-663). */
  span: readonly [number, number];
  fade: readonly [number, number];
  halfWidth: number;
  seed: WorldSeed;
  link: number;
  switches: Pick<OrganicSwitches, 'camber' | 'width' | 'undulation'>;
}

/** A corridor's organic surface (WP-2.104a): per point, and the undulation's waves. */
export interface RoadSection {
  halfWidth: Float64Array;
  /** SECTION_WORDS per point: crossfall, crown, the undulation's scale. */
  section: Float64Array;
  /** UNDULATION_PARAMS values: the profile target's parameters. */
  waves: number[];
}

/**
 * A corridor's surface per point (WP-2.104a): the half-width widened by 0 to the class's `width`
 * share; the crossfall (m/m, + rising to the left) — out-sloped on a hillside (higher on its
 * uphill side), banked into a bend (higher on its outside) as the bend tightens toward twice the
 * class's tightest radius, between the class's bounds by a slow seeded wave elsewhere — and a
 * great road's crown; and the undulation: two seeded waves in the class's band, each held to half
 * its vertical curve, scaled per point by the pin field and by the grade's headroom, so the stored
 * design plus the undulation keeps every segment within the class's grade (`UNDULATION_GRADE` of
 * it). The pin field is the retention span's (0 at a pinned end, a portal's seam, an abutment),
 * and the undulation is pinned where the fill stands over `CAUSEWAY_PIN` m or the cut within
 * `THRESHOLD_MARGIN` m of the class's deepest (a causeway's or a gorge's masonry reads the
 * record). Null where nothing varies (no figures, or fewer than three points).
 */
export function roadSection(inp: SectionInput, radius: number): RoadSection | null {
  const o = ORGANIC_ROADS[inp.key];
  const n = inp.station.length;
  const sw = inp.switches;
  if (!o || n < 3 || (!sw.camber && !sw.width && !sw.undulation)) return null;
  const halfWidth = new Float64Array(n).fill(inp.halfWidth);
  const section = new Float64Array(n * SECTION_WORDS);
  const pin = new Float64Array(n);
  const [from, to] = inp.span;
  for (let i = 0; i < n; i++) {
    const s = inp.station[i]!;
    pin[i] = smooth(inp.fade[0], inp.fade[1], s - from) * smooth(inp.fade[0], inp.fade[1], to - s);
  }
  const stream = `section/${inp.link}/${inp.first}`;
  if (sw.width) {
    const w = drawSines(inp.seed, `${stream}/width`, [60, 240]);
    for (let i = 0; i < n; i++)
      halfWidth[i] =
        inp.halfWidth * (1 + o.width * (0.5 + 0.5 * sinesAt(w, inp.station[i]!)) * pin[i]!);
  }
  if (sw.camber) {
    const mag = drawSines(inp.seed, `${stream}/camber`, [80, 300]);
    const dir = drawSines(inp.seed, `${stream}/camber-side`, [300, 900]);
    const P = inp.points;
    const a = new Vec3d();
    const b = new Vec3d();
    const c = new Vec3d();
    const u = new Vec3d();
    const v = new Vec3d();
    const x = new Vec3d();
    const rMin = ROUTE_CLASSES[inp.key].minRadius;
    const raw = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      // The bend: signed curvature (+ turning left) from the chords either side.
      let bank = 0;
      let turn = 0;
      if (i > 0 && i + 1 < n) {
        a.set(P[i * 3 - 3]!, P[i * 3 - 2]!, P[i * 3 - 1]!);
        b.set(P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!);
        c.set(P[i * 3 + 3]!, P[i * 3 + 4]!, P[i * 3 + 5]!);
        u.subVectors(b, a);
        v.subVectors(c, b);
        const lu = u.length();
        const lv = v.length();
        if (lu > 0 && lv > 0) {
          x.copy(u).cross(v);
          const sin = x.dot(b) / (lu * lv);
          const k = exact.asin(Math.max(-1, Math.min(1, sin))) / (0.5 * (lu + lv) * radius);
          bank = Math.min(1, Math.abs(k) * 2 * rMin);
          turn = Math.sign(k);
        }
      }
      // The hillside: the ground's rise toward the left, from the record's two sides.
      let hill = 0;
      if (inp.side) {
        const left = inp.side[(inp.first + i) * 2] ?? 0;
        const right = inp.side[(inp.first + i) * 2 + 1] ?? 0;
        hill = Math.max(-1, Math.min(1, (0.5 * (left - right)) / 0.1));
      }
      const s = inp.station[i]!;
      const side = hill + (1 - Math.abs(hill)) * sinesAt(dir, s);
      // A bend banks the road, higher on its outside: falling toward the inside.
      const d = Math.max(-1, Math.min(1, bank * -turn + (1 - bank) * side));
      const m = o.camber.min + (o.camber.max - o.camber.min) * (0.5 + 0.5 * sinesAt(mag, s));
      // A great road keeps level across off its bends, its crown draining it.
      raw[i] =
        o.camber.max === 0
          ? bank * -turn * o.camber.bank
          : d * ((1 - bank) * m + bank * o.camber.bank);
    }
    // Smoothed over the neighbors within 25 m, so a stored point's bend does not jerk it.
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let cnt = 0;
      for (let j = i; j >= 0 && inp.station[i]! - inp.station[j]! <= 25; j--) {
        sum += raw[j]!;
        cnt++;
      }
      for (let j = i + 1; j < n && inp.station[j]! - inp.station[i]! <= 25; j++) {
        sum += raw[j]!;
        cnt++;
      }
      section[i * SECTION_WORDS] = (sum / cnt) * pin[i]!;
      section[i * SECTION_WORDS + 1] = o.camber.crown * halfWidth[i]! * pin[i]!;
    }
  }
  const waves = new Array<number>(UNDULATION_PARAMS).fill(0);
  if (sw.undulation) {
    const w = drawSines(inp.seed, `${stream}/undulation`, o.undulation.band);
    const K = ROAD_KINDS[ROUTE_CLASSES[inp.key].kind].verticalCurve;
    const deepest = ROAD_KINDS[ROUTE_CLASSES[inp.key].kind].deepestCut;
    let slope = 0;
    let amp = 0;
    for (let j = 0; j < UNDULATION_WAVES; j++) {
      const f = w.k[j]! / (2 * Math.PI);
      // Its share of the amplitude, its curvature a·WAVE_CURVE·f² within half the vertical curve.
      const a = Math.min(
        o.undulation.amp * w.weight[j]!,
        UNDULATION_CURVE / (K * WAVE_CURVE * f * f),
      );
      waves[3 * j] = f;
      waves[3 * j + 1] = w.phase[j]! / (2 * Math.PI);
      waves[3 * j + 2] = a;
      slope += a * WAVE_SLOPE * f;
      amp += a;
    }
    const m = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const fill = inp.design[i]! - inp.ground[i]!;
      m[i] = fill > CAUSEWAY_PIN || -fill > deepest - THRESHOLD_MARGIN ? 0 : pin[i]!;
    }
    // The grade's headroom: on each segment |g| + max(m)·slope + |Δm|/L·amp within the bound.
    const G = ROUTE_CLASSES[inp.key].maxGrade * UNDULATION_GRADE;
    const P = inp.points;
    const L = new Float64Array(n);
    for (let i = 0; i + 1 < n; i++)
      L[i] =
        exact.hypot(
          P[i * 3 + 3]! - P[i * 3]!,
          P[i * 3 + 4]! - P[i * 3 + 1]!,
          P[i * 3 + 5]! - P[i * 3 + 2]!,
        ) * radius;
    for (let round = 0; round < 12; round++) {
      let over = false;
      for (let i = 0; i + 1 < n; i++) {
        if (!(L[i]! > 0)) continue;
        const room = G - Math.abs(inp.design[i + 1]! - inp.design[i]!) / L[i]!;
        const need =
          Math.max(m[i]!, m[i + 1]!) * slope + (Math.abs(m[i + 1]! - m[i]!) / L[i]!) * amp;
        if (need <= room + 1e-12) continue;
        over = true;
        const f = room > 0 ? room / need : 0;
        m[i] = m[i]! * f;
        m[i + 1] = m[i + 1]! * f;
      }
      if (!over) break;
    }
    // Whatever is still over keeps none, until nothing is (m only falls, so this ends).
    for (let left = true; left;) {
      left = false;
      for (let i = 0; i + 1 < n; i++) {
        if (!(L[i]! > 0) || (m[i] === 0 && m[i + 1] === 0)) continue;
        const room = G - Math.abs(inp.design[i + 1]! - inp.design[i]!) / L[i]!;
        const need =
          Math.max(m[i]!, m[i + 1]!) * slope + (Math.abs(m[i + 1]! - m[i]!) / L[i]!) * amp;
        if (need > room + 1e-12) {
          m[i] = 0;
          m[i + 1] = 0;
          left = true;
        }
      }
    }
    for (let i = 0; i < n; i++) section[i * SECTION_WORDS + 2] = m[i]!;
  }
  return { halfWidth, section, waves };
}

/** The undulation keeps the stored design plus it within this share of the class's grade. */
export const UNDULATION_GRADE = 0.99;
