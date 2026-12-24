/**
 * The interest metric (P-039, section 1; D-307, D-309): how often something worth looking at
 * comes into view along a route. A traveler runs the route at `INTEREST.speed` with the chase
 * camera's eye, sampled every `INTEREST.step` m, looking along the way; a feature is in view
 * within the camera's ±36°, in line of sight and at a legibility of at least 24 effective
 * pixels; its first sample in view is a beat, and the gaps between beats are the measure.
 *
 * Features come from two sources, as P-039 asks:
 *
 * - **records** (`graphInterestFeatures`): the world graph's settlements, bridges, crossings,
 *   peaks, salt flats and chosen wonders (the landform stamps and the zone tier's records join
 *   them when they exist, WP-2.63, D-311);
 * - **detection** (`detectForms`, `detectAlongRoutes`) on a height function: rises and hollows
 *   as blobs of the band-passed height (differences of Gaussians at 25, 50, 100 and 200 m) with
 *   their prominence, forest edges, copses and clearings from the cover, ponds, shores and
 *   streams from the water. A detected rise near a peak, or a stream near a bridge, merges with
 *   the record.
 *
 * This module is the planning interface's (Rule 9): it reads the graph and a height function
 * (`InterestGround`, which `lineOfSight`'s and the height service's shape fits) and never
 * tiles. The tools hand it the level-6 tiles' heights (P-039: "the detector runs on the level-6
 * tiles"), the benchmark runners the drawn ground's. Everything is deterministic: no random
 * numbers, and features and beats come out in a fixed order.
 *
 * Readings where P-039 leaves room (D-466, open): the visible angular size `α` is the geometric
 * mean of the angular width and height, a flat feature's height its foreshortened depth; beats
 * at one sample are one moment for the gaps; a feature beats once per route; the route's ends
 * count as gaps when no beat stands on them.
 */
import * as exact from '../../core/exact';
import { DEG } from '../../core/units';
import { Vec3d } from '../../core/vec3d';
import { localFrame } from '../edits/frame';
import type { WorldGraph } from './graph';
import { FeatureKind, settlementKind } from './graph';

export const INTEREST = {
  /** The run (the reference body's `REFERENCE_TUNING.run`, m/s). */
  speed: 5.5,
  /** The chase camera's eye over the feet (m). */
  eye: 2.7,
  /** Route sample spacing (m). */
  step: 5,
  /** Half the chase camera's horizontal field (rad). */
  halfField: 36 * DEG,
  /** Pixels per radian at 1080 lines (P-026, section 8). */
  pixelsPerRadian: 1158,
  /** The legibility factor of a feature standing against the sky. */
  sky: 1.5,
  /** Effective pixels a feature needs to be in view (three times P-026's glimpse). */
  legible: 24,
  /** Seconds before a beat of the same kind and size class counts again. */
  habituation: 30,
  /** Gaps longer than this (s) are quiet. */
  quietGap: 20,
  /** Meteorological visibility of fair weather (m, the `fair` preset): the haze's contrast. */
  visibility: 35_000,
  /** Reach of detected features and small records (m): candidates within it (P-039). */
  reach: 600,
  /** Farthest any record is looked for (m). */
  recordReach: 25_000,
  /** Line-of-sight rays: at most this many samples, at least this spacing (m). */
  raySamples: 32,
  raySpacing: 10,
  /** Height of a canopy over its ground (m), for sight lines and the cover's features. */
  canopy: 15,
  reveal: {
    /** The sight distance grows this many times… */
    growth: 3,
    /** …to over this (m)… */
    distance: 1000,
    /** …within this much path (m). */
    window: 50,
    /** Sight is measured to this distance (m). */
    reach: 4000,
    /** Azimuths of the sight rays from the heading (rad); the median counts. */
    azimuths: [-30 * DEG, -15 * DEG, 0, 15 * DEG, 30 * DEG],
  },
  quiet: {
    /** One excused quiet stretch per this much route (m)… */
    per: 10_000,
    /** …at most this long (s)… */
    longest: 90,
    /** …on ground whose mean slope along the stretch is under this. */
    slope: 0.03,
  },
  /** D-309's targets on roads and paths. */
  targets: { g50: 12, g90: 20, gmax: 45, quiet: 0.15, coverage: 0.9 },
  detector: {
    /** Difference-of-Gaussians scales σ (m): each band is σ to 2σ. */
    scales: [25, 50, 100, 200],
    /** Least prominence kept (m), and within `near` m of the route. */
    prominence: 3,
    nearProminence: 1.5,
    near: 100,
    /** Half the side of a patch (m), and patch centers along a route every so many m. */
    patch: 1000,
    spacing: 1500,
    /** The cover's grid (m), and the bins edges and shores are counted in (m). */
    coverCell: 25,
    bin: 200,
    /** Forest density that counts as forest, and as open ground. */
    forest: 0.5,
    open: 0.3,
    /** Largest copse, clearing and pond (m²). */
    copse: 40_000,
    clearing: 200_000,
    pond: 200_000,
  },
};

export type InterestSource = 'record' | 'detected';

/** A feature worth looking at: a position, a footprint and a kind (P-039). */
export interface InterestFeature {
  kind: string;
  source: InterestSource;
  /** Unit direction. */
  point: [number, number, number];
  /** Across its footprint (m). */
  width: number;
  /** How far it stands above its surroundings, or a hollow's depth (m); 0 for flat things. */
  height: number;
  /**
   * Elevation (m) a sight line aims at: the crest of a rise, the floor of a hollow, the
   * surface of water, the top of a canopy or a roof.
   */
  top: number;
  /** Seen by its foreshortened area (water, clearings), not by its height. */
  flat: boolean;
  /** A landmark (a settlement of a village or more, a bridge, a peak, a wonder): it may end a quiet stretch. */
  landmark: boolean;
  /** The size habituation compares (m): the height of a rise or hollow, else the width. */
  size: number;
  /** A hollow: in view only when its floor and its far rim are. */
  hollow?: boolean;
}

/** The ground a sight line crosses: heights (m, physical) and what stands on them. */
export interface InterestGround {
  height(dir: Readonly<Vec3d>): number;
  /** The canopy over the ground (m), 0 where open; absent: no occluders. */
  canopy?(dir: Readonly<Vec3d>): number;
}

/** What covers the ground, for the detector's forest and water features. */
export interface InterestCover {
  /** Forest density 0..1. */
  forest(dir: Readonly<Vec3d>): number;
  /** Open water: the sea or a lake. */
  water(dir: Readonly<Vec3d>): boolean;
  /** A river's channel. */
  river?(dir: Readonly<Vec3d>): boolean;
}

/** One sample of a route. */
export interface RouteSample {
  /** Unit direction. */
  point: Vec3d;
  /** Unit tangent along the way. */
  forward: Vec3d;
  /** Distance from the route's start (m). */
  along: number;
  /** Eye over the ground (m); absent: `INTEREST.eye`. */
  eye?: number;
}

/** A size class for habituation: a factor of 2.5 apart (a knoll of 15 m after one of 40 m counts). */
export function sizeClass(size: number): number {
  return Math.floor(exact.log(Math.max(1, size)) / exact.log(2.5));
}

/** The contrast left after the haze at distance `d` (m): 2% at the visibility. */
export function hazeContrast(d: number, visibility = INTEREST.visibility): number {
  return exact.exp((-3.912 * d) / visibility);
}

/**
 * Legibility in effective pixels (P-026): `α · 1158 · C(d) · S`, with `α` the geometric mean
 * of the angular width and height (rad).
 */
export function legibility(
  angularWidth: number,
  angularHeight: number,
  d: number,
  skyline: boolean,
): number {
  const a = Math.sqrt(Math.max(0, angularWidth) * Math.max(0, angularHeight));
  return a * INTEREST.pixelsPerRadian * hazeContrast(d) * (skyline ? INTEREST.sky : 1);
}

/**
 * The farthest a feature can be legible (m), at most `recordReach`: an upright one on flat
 * ground against the sky, a flat one seen from `eye` m over it (50 by default: a cull, so
 * generous for a traveler above the water).
 */
export function featureReach(f: InterestFeature, eye = 50): number {
  const k = (INTEREST.pixelsPerRadian * INTEREST.sky) / INTEREST.legible;
  // Upright: sqrt(w·h)/d·k ≥ 1. Flat: sqrt(w·w·eye/d²)/d·k ≥ 1, eye standing over it.
  const d = f.flat
    ? exact.cbrt(f.width * f.width * eye) * exact.pow(k, 2 / 3)
    : Math.sqrt(f.width * f.height) * k;
  return Math.min(INTEREST.recordReach, d);
}

// ---- Routes

/**
 * Samples a polyline of unit directions every `step` m along great circles, with the
 * tangent at each sample; the last point closes the route.
 */
export function routeSamples(
  points: readonly Readonly<Vec3d>[],
  radius: number,
  step = INTEREST.step,
): RouteSample[] {
  const out: RouteSample[] = [];
  let along = 0;
  let next = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const w = exact.acos(Math.max(-1, Math.min(1, a.dot(b))));
    const len = w * radius;
    if (len < 1e-6) continue;
    const s = exact.sin(w);
    for (; next <= along + len + 1e-9; next += step) {
      const f = (next - along) / len;
      const p = a
        .clone()
        .scale(exact.sin((1 - f) * w) / s)
        .addScaled(b, exact.sin(f * w) / s)
        .normalize();
      const fwd = b.clone().addScaled(p, -p.dot(b));
      if (fwd.lengthSq() < 1e-24) fwd.copy(b).sub(a);
      out.push({ point: p, forward: fwd.normalize(), along: next });
    }
    along += len;
  }
  // The route's end, where rounding left it a hair short of the last step.
  const last = out[out.length - 1];
  if (last && along - last.along > 1e-3 && points.length > 1) {
    const b = points[points.length - 1]!;
    const p = b.clone().normalize();
    out.push({ point: p, forward: last.forward.clone(), along });
  }
  return out;
}

// ---- Visibility

const scratch = {
  eye: new Vec3d(),
  target: new Vec3d(),
  p: new Vec3d(),
  q: new Vec3d(),
  v: new Vec3d(),
  h: new Vec3d(),
  right: new Vec3d(),
  dir: new Vec3d(),
};

/** The ground's surface for sight: the ground, the sea's surface at least, and the canopy. */
function surfaceAt(ground: InterestGround, d: Readonly<Vec3d>, canopy: boolean): number {
  const h = Math.max(0, ground.height(d));
  return canopy && ground.canopy ? h + ground.canopy(d) : h;
}

/**
 * Whether the straight line from `eye` to `target` (planet-centered m) clears the surface;
 * the canopy within `bare` m of the target does not block (a copse does not hide itself).
 */
export function clearLine(
  eye: Readonly<Vec3d>,
  target: Readonly<Vec3d>,
  ground: InterestGround,
  radius: number,
  bare = 0,
): boolean {
  const dist = eye.distanceTo(target);
  const n = Math.max(4, Math.min(INTEREST.raySamples, Math.ceil(dist / INTEREST.raySpacing)));
  const p = scratch.p;
  const d = scratch.dir;
  for (let i = 1; i < n; i++) {
    const f = i / n;
    p.set(
      eye.x + (target.x - eye.x) * f,
      eye.y + (target.y - eye.y) * f,
      eye.z + (target.z - eye.z) * f,
    );
    const r = p.length();
    d.copy(p).scale(1 / r);
    if (r - radius < surfaceAt(ground, d, dist * (1 - f) > bare)) return false;
  }
  return true;
}

/** A spatial hash of features for the per-sample candidates. */
export class FeatureIndex {
  private readonly cells = new Map<string, number[]>();
  /** Features legible beyond `INTEREST.reach`: looked at on every sample. */
  readonly far: number[] = [];
  readonly reach: Float64Array;
  private readonly cell: number;

  constructor(
    readonly features: readonly InterestFeature[],
    readonly radius: number,
  ) {
    this.cell = INTEREST.reach / radius;
    this.reach = new Float64Array(features.length);
    features.forEach((f, i) => {
      const r =
        f.source === 'detected' ? Math.min(INTEREST.reach, featureReach(f)) : featureReach(f);
      this.reach[i] = r;
      if (r > INTEREST.reach) {
        this.far.push(i);
        return;
      }
      const k = this.key(f.point[0], f.point[1], f.point[2]);
      const l = this.cells.get(k);
      if (l) l.push(i);
      else this.cells.set(k, [i]);
    });
  }

  private key(x: number, y: number, z: number): string {
    const c = this.cell;
    return `${Math.floor(x / c)},${Math.floor(y / c)},${Math.floor(z / c)}`;
  }

  /** Indices of features within reach of a unit direction (a superset), in a fixed order. */
  near(p: Readonly<Vec3d>, out: number[]): number[] {
    out.length = 0;
    const c = this.cell;
    const bx = Math.floor(p.x / c);
    const by = Math.floor(p.y / c);
    const bz = Math.floor(p.z / c);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) {
          const l = this.cells.get(`${bx + dx},${by + dy},${bz + dz}`);
          if (l) for (const i of l) out.push(i);
        }
    const cosFar = exact.cos(INTEREST.recordReach / this.radius);
    for (const i of this.far) {
      const q = this.features[i]!.point;
      if (q[0] * p.x + q[1] * p.y + q[2] * p.z >= cosFar) out.push(i);
    }
    return out.sort((a, b) => a - b);
  }
}

/**
 * Whether feature `f` is in view from a route sample: in the forward field, legible at 24
 * effective pixels and in line of sight (its crest, a hollow's floor and far rim, water's
 * surface). `groundHere` is the ground under the sample (m).
 */
export function inView(
  f: InterestFeature,
  s: RouteSample,
  groundHere: number,
  ground: InterestGround,
  radius: number,
  reach = Infinity,
): boolean {
  const up = s.point;
  const eyeH = Math.max(0, groundHere) + (s.eye ?? INTEREST.eye);
  const eye = scratch.eye.copy(up).scale(radius + eyeH);
  const fp = f.point;
  const target = scratch.target.set(fp[0], fp[1], fp[2]);
  const aim = f.hollow ? f.top + 1 : f.flat ? Math.max(f.top, 0) + 0.3 : f.top + 0.5;
  target.scale(radius + aim);
  const v = scratch.v.copy(target).sub(eye);
  const vertical = v.dot(up);
  const h = scratch.h.copy(v).addScaled(up, -vertical);
  const d = h.length();
  if (d > reach) return false;
  if (d < 1) return true;
  // In the forward field.
  if (h.dot(s.forward) < d * exact.cos(INTEREST.halfField)) return false;
  // Legible.
  const aw = Math.min(Math.PI / 2, f.width / d);
  const above = eyeH - aim;
  const ah = f.flat ? Math.min(aw, (f.width * Math.max(0, above)) / (d * d)) : f.height / d;
  // Against the sky: the top above every point of the ground behind it out to 1 km more.
  let skyline = false;
  if (!f.flat && !f.hollow) {
    const elev = vertical / d;
    skyline = true;
    const dirH = scratch.right.copy(h).scale(1 / d);
    for (const extra of [50, 150, 400, 1000]) {
      const dist = d + extra;
      const a = dist / radius;
      const q = scratch.q.copy(up).scale(exact.cos(a)).addScaled(dirH, exact.sin(a)).normalize();
      const r = radius + surfaceAt(ground, q, true);
      const qx = q.x * r - eye.x;
      const qy = q.y * r - eye.y;
      const qz = q.z * r - eye.z;
      const qv = qx * up.x + qy * up.y + qz * up.z;
      const qh = Math.sqrt(Math.max(1e-12, qx * qx + qy * qy + qz * qz - qv * qv));
      if (qv / qh >= elev) {
        skyline = false;
        break;
      }
    }
  }
  if (legibility(aw, ah, d, skyline) < INTEREST.legible) return false;
  // In line of sight; the canopy within half the footprint does not hide the feature.
  const bare = f.width / 2 + INTEREST.canopy;
  if (!clearLine(eye, target, ground, radius, bare)) return false;
  if (f.hollow) {
    // The far rim, at the hollow's lip beyond its center.
    const lip = scratch.q
      .set(fp[0], fp[1], fp[2])
      .addScaled(h, f.width / 2 / d / radius)
      .normalize();
    const rim = scratch.target.copy(lip).scale(radius + surfaceAt(ground, lip, false) + 0.5);
    if (!clearLine(eye, rim, ground, radius, bare)) return false;
  }
  return true;
}

/**
 * The sight distance in the forward field (m): per ray of `INTEREST.reveal.azimuths`, the
 * farthest point of the surface (canopy included) the eye sees, out to `reveal.reach`; the
 * median over the rays.
 */
export function sightDistance(
  s: RouteSample,
  groundHere: number,
  ground: InterestGround,
  radius: number,
): number {
  const up = s.point;
  const eyeH = Math.max(0, groundHere) + (s.eye ?? INTEREST.eye);
  const ex = up.x * (radius + eyeH);
  const ey = up.y * (radius + eyeH);
  const ez = up.z * (radius + eyeH);
  const right = scratch.right.copy(s.forward).cross(up).normalize();
  const reach = INTEREST.reveal.reach;
  const sights: number[] = [];
  for (const az of INTEREST.reveal.azimuths) {
    const dir = scratch.dir
      .copy(s.forward)
      .scale(exact.cos(az))
      .addScaled(right, exact.sin(az))
      .normalize();
    let best = -Infinity;
    let sight = 0;
    for (let dist = 10; dist <= reach; dist = dist * 1.1 + 5) {
      const a = dist / radius;
      const q = scratch.q.copy(up).scale(exact.cos(a)).addScaled(dir, exact.sin(a)).normalize();
      const r = radius + surfaceAt(ground, q, true);
      const qx = q.x * r - ex;
      const qy = q.y * r - ey;
      const qz = q.z * r - ez;
      const qv = qx * up.x + qy * up.y + qz * up.z;
      const qh = Math.sqrt(Math.max(1e-12, qx * qx + qy * qy + qz * qz - qv * qv));
      const e = qv / qh;
      if (e >= best) {
        best = e;
        sight = dist;
      }
    }
    sights.push(sight);
  }
  sights.sort((a, b) => a - b);
  return sights[sights.length >> 1]!;
}

// ---- Beats

export interface InterestBeat {
  /** Seconds from the route's start at `speed`. */
  t: number;
  along: number;
  kind: string;
  sizeClass: number;
  /** The feature's index, or −1 for a reveal. */
  feature: number;
  landmark: boolean;
}

/** One route's reading. */
export interface RouteInterest {
  length: number;
  duration: number;
  samples: number;
  /** Samples with any feature in view. */
  covered: number;
  beats: InterestBeat[];
  /** Gaps between beat times (s), the route's ends included where no beat stands on them. */
  gaps: number[];
  /** Seconds of quiet gaps the quiet-stretch exception excuses. */
  excused: number;
  /** Features in view at least once, by kind. */
  seen: Record<string, number>;
  /** Sizes (m) of the features that beat, by kind. */
  sizes: Record<string, number[]>;
}

export interface InterestOptions {
  speed?: number;
}

/**
 * Walks a route: beats, gaps, coverage and the quiet stretches the exception excuses.
 * `features` should hold what lies within reach of the route; `index` may be shared between
 * routes over the same features.
 */
export function routeInterest(
  samples: readonly RouteSample[],
  features: readonly InterestFeature[],
  ground: InterestGround,
  radius: number,
  options: InterestOptions & { index?: FeatureIndex } = {},
): RouteInterest {
  const speed = options.speed ?? INTEREST.speed;
  const index = options.index ?? new FeatureIndex(features, radius);
  const seenFeature = new Uint8Array(features.length);
  const seen: Record<string, number> = {};
  const sizes: Record<string, number[]> = {};
  const lastBeat = new Map<string, number>();
  const beats: InterestBeat[] = [];
  const heights = new Float64Array(samples.length);
  const sight = new Float64Array(samples.length);
  const candidates: number[] = [];
  let covered = 0;
  let lastReveal = -Infinity;
  const window = Math.max(1, Math.round(INTEREST.reveal.window / INTEREST.step));
  const beat = (t: number, along: number, kind: string, size: number, i: number, lm: boolean) => {
    const sc = sizeClass(size);
    const key = `${kind}:${sc}`;
    const last = lastBeat.get(key);
    if (last !== undefined && t - last < INTEREST.habituation) return;
    lastBeat.set(key, t);
    beats.push({ t, along, kind, sizeClass: sc, feature: i, landmark: lm });
    (sizes[kind] ??= []).push(size);
  };
  for (let k = 0; k < samples.length; k++) {
    const s = samples[k]!;
    const t = s.along / speed;
    const g = ground.height(s.point);
    heights[k] = g;
    let any = false;
    for (const i of index.near(s.point, candidates)) {
      const f = features[i]!;
      if (!inView(f, s, g, ground, radius, index.reach[i])) continue;
      any = true;
      if (seenFeature[i]) continue;
      seenFeature[i] = 1;
      seen[f.kind] = (seen[f.kind] ?? 0) + 1;
      beat(t, s.along, f.kind, f.size, i, f.landmark);
    }
    if (any) covered++;
    // A reveal: the sight distance grows threefold to over 1 km within 50 m of path.
    sight[k] = sightDistance(s, g, ground, radius);
    if (sight[k]! > INTEREST.reveal.distance && s.along - lastReveal > INTEREST.reveal.window) {
      let least = Infinity;
      for (let j = Math.max(0, k - window); j < k; j++) least = Math.min(least, sight[j]!);
      if (sight[k]! >= INTEREST.reveal.growth * least) {
        lastReveal = s.along;
        beat(t, s.along, 'reveal', sight[k]!, -1, false);
      }
    }
  }
  const length = samples.length ? samples[samples.length - 1]!.along : 0;
  const duration = length / speed;
  const times = [...new Set(beats.map((b) => b.t))].sort((a, b) => a - b);
  const gaps: number[] = [];
  const spans: [number, number][] = [];
  let prev = 0;
  for (const t of times) {
    if (t > prev) {
      gaps.push(t - prev);
      spans.push([prev, t]);
    }
    prev = t;
  }
  if (duration > prev) {
    gaps.push(duration - prev);
    spans.push([prev, duration]);
  }
  // The quiet-stretch exception (P-039): per 10 km of route one quiet gap of at most 90 s on
  // flat ground that ends in a reveal or a landmark.
  let allowed = Math.floor(length / INTEREST.quiet.per);
  let excused = 0;
  const endsWell = new Set(beats.filter((b) => b.landmark || b.feature < 0).map((b) => b.t));
  for (const [a, b] of spans) {
    if (allowed <= 0) break;
    const gap = b - a;
    if (gap <= INTEREST.quietGap || gap > INTEREST.quiet.longest || !endsWell.has(b)) continue;
    const k0 = Math.round((a * speed) / INTEREST.step);
    const k1 = Math.min(samples.length - 1, Math.round((b * speed) / INTEREST.step));
    let climb = 0;
    for (let k = k0 + 1; k <= k1; k++) climb += Math.abs(heights[k]! - heights[k - 1]!);
    const run = (k1 - k0) * INTEREST.step;
    if (run > 0 && climb / run <= INTEREST.quiet.slope) {
      excused += gap;
      allowed--;
    }
  }
  return {
    length,
    duration,
    samples: samples.length,
    covered,
    beats,
    gaps,
    excused,
    seen,
    sizes,
  };
}

// ---- Summaries

const quantileOf = (v: readonly number[], q: number): number => {
  if (!v.length) return NaN;
  const s = [...v].sort((a, b) => a - b);
  const x = q * (s.length - 1);
  const i = Math.floor(x);
  return s[i]! + (s[Math.min(s.length - 1, i + 1)]! - s[i]!) * (x - i);
};

/** The metric over one route or many (a zone's), pooled. */
export interface InterestSummary {
  routes: number;
  /** Route length (m) and travel time at the speed (s). */
  length: number;
  duration: number;
  beats: number;
  /** Beats per minute of travel. */
  perMinute: number;
  g50: number;
  g90: number;
  gmax: number;
  /** Share of travel time in gaps over 20 s, and after the quiet-stretch exception. */
  quiet: number;
  quietExcused: number;
  coverage: number;
  /** Beats by kind. */
  kinds: Record<string, number>;
  /** The variety (P-039, Variation): kinds that beat, the leading kind's share of the beats, size classes per kind and the size spread (p90 / p10) of what beat. */
  variety: { kinds: number; leadShare: number; sizeClasses: number; sizeSpread: number };
  /** Whether D-309's targets hold (G90 and Q decide a zone in WP-2.66). */
  meets: { g50: boolean; g90: boolean; gmax: boolean; quiet: boolean; coverage: boolean };
}

export function summarizeInterest(routes: readonly RouteInterest[]): InterestSummary {
  const gaps = routes.flatMap((r) => r.gaps);
  const duration = routes.reduce((a, r) => a + r.duration, 0);
  const length = routes.reduce((a, r) => a + r.length, 0);
  const samples = routes.reduce((a, r) => a + r.samples, 0);
  const covered = routes.reduce((a, r) => a + r.covered, 0);
  const quietTime = gaps.filter((g) => g > INTEREST.quietGap).reduce((a, g) => a + g, 0);
  const excused = routes.reduce((a, r) => a + r.excused, 0);
  const kinds: Record<string, number> = {};
  const sizes: Record<string, number[]> = {};
  let beats = 0;
  for (const r of routes) {
    for (const b of r.beats) kinds[b.kind] = (kinds[b.kind] ?? 0) + 1;
    beats += r.beats.length;
    for (const [k, v] of Object.entries(r.sizes)) (sizes[k] ??= []).push(...v);
  }
  const allSizes = Object.values(sizes).flat();
  const lead = Math.max(0, ...Object.values(kinds));
  const classes = Object.values(sizes).reduce((a, v) => a + new Set(v.map(sizeClass)).size, 0);
  const kindCount = Object.keys(kinds).length;
  const g50 = quantileOf(gaps, 0.5);
  const g90 = quantileOf(gaps, 0.9);
  const gmax = gaps.length ? Math.max(...gaps) : NaN;
  const quiet = duration > 0 ? quietTime / duration : 0;
  const quietExcused = duration > 0 ? Math.max(0, quietTime - excused) / duration : 0;
  const coverage = samples > 0 ? covered / samples : 0;
  const T = INTEREST.targets;
  return {
    routes: routes.length,
    length,
    duration,
    beats,
    perMinute: duration > 0 ? (60 * beats) / duration : 0,
    g50,
    g90,
    gmax,
    quiet,
    quietExcused,
    coverage,
    kinds,
    variety: {
      kinds: kindCount,
      leadShare: beats ? lead / beats : 0,
      sizeClasses: kindCount ? classes / kindCount : 0,
      sizeSpread: allSizes.length
        ? quantileOf(allSizes, 0.9) / Math.max(1e-6, quantileOf(allSizes, 0.1))
        : NaN,
    },
    meets: {
      g50: g50 <= T.g50,
      g90: g90 <= T.g90,
      gmax: gmax <= T.gmax,
      quiet: quietExcused <= T.quiet,
      coverage: coverage >= T.coverage,
    },
  };
}

// ---- Records

/** Building heights over the ground (m) by settlement kind. */
const SETTLEMENT_HEIGHT: Record<string, number> = { city: 15, town: 12, village: 8, hamlet: 6 };

/**
 * The graph's features near a route: settlements (their built-up area's width, roofs over the
 * ground), bridges, crossings without a bridge (river water), peaks, salt flats and the
 * chosen wonders. `near` keeps those within a feature's own reach; `ground` gives their base.
 */
export function graphInterestFeatures(
  graph: WorldGraph,
  ground: InterestGround,
  near: (p: Readonly<Vec3d>, reach: number) => boolean,
): InterestFeature[] {
  const out: InterestFeature[] = [];
  const R = graph.radius;
  const p = new Vec3d();
  const push = (f: InterestFeature) => {
    p.set(f.point[0], f.point[1], f.point[2]);
    if (near(p, featureReach(f))) out.push(f);
  };
  const at = (arr: Float64Array, i: number): [number, number, number] => [
    arr[i * 3]!,
    arr[i * 3 + 1]!,
    arr[i * 3 + 2]!,
  ];
  const groundOf = (q: [number, number, number]) => ground.height(p.set(q[0], q[1], q[2]));
  const s = graph.settlements;
  for (let i = 0; i < s.population.length; i++) {
    const kind = settlementKind(s.population[i]!);
    const point = at(s.points, i);
    const area = graph.urban.area[i] ?? 0;
    const width = Math.max(kind === 'hamlet' ? 60 : 120, Math.sqrt(area));
    const height = SETTLEMENT_HEIGHT[kind]!;
    push({
      kind,
      source: 'record',
      point,
      width,
      height,
      top: Math.max(0, groundOf(point)) + height,
      flat: false,
      landmark: kind !== 'hamlet',
      size: width,
    });
  }
  const b = graph.bridges;
  const bridged: Vec3d[] = [];
  for (let i = 0; i < b.span.length; i++) {
    const point = at(b.points, i);
    bridged.push(new Vec3d(...point));
    push({
      kind: 'bridge',
      source: 'record',
      point,
      width: Math.max(10, b.span[i]!),
      height: 6,
      top: Math.max(0, groundOf(point)) + 6,
      flat: false,
      landmark: true,
      size: Math.max(10, b.span[i]!),
    });
  }
  const c = graph.crossings;
  const cosBridge = exact.cos(500 / R);
  for (let i = 0; i < c.score.length; i++) {
    const point = at(c.points, i);
    const q = new Vec3d(...point);
    if (bridged.some((v) => v.dot(q) >= cosBridge)) continue;
    const width = Math.max(10, c.riverWidth[i]!);
    push({
      kind: 'crossing',
      source: 'record',
      point,
      width,
      height: 0,
      top: Math.max(0, groundOf(point)),
      flat: true,
      landmark: false,
      size: width,
    });
  }
  const f = graph.features;
  const wonders = new Set(graph.wonders);
  for (let i = 0; i < f.count; i++) {
    const kind = f.kind[i]!;
    const point = at(f.anchor, i);
    if (kind === FeatureKind.Peak) {
      const prominence = Math.max(50, f.measure[i]!);
      push({
        kind: 'peak',
        source: 'record',
        point,
        width: 4 * prominence,
        height: prominence,
        top: f.height[i]!,
        flat: false,
        landmark: true,
        size: prominence,
      });
    } else if (kind === FeatureKind.SaltFlat) {
      const width = Math.sqrt(Math.max(1, f.size[i]!));
      push({
        kind: 'salt flat',
        source: 'record',
        point,
        width,
        height: 0,
        top: Math.max(0, groundOf(point)),
        flat: true,
        landmark: true,
        size: width,
      });
    } else if (kind === FeatureKind.Wonder && wonders.has(i)) {
      const width = Math.min(2000, Math.max(200, 2 * f.extent[i]!));
      push({
        kind: 'wonder',
        source: 'record',
        point,
        width,
        height: 60,
        top: Math.max(0, groundOf(point)) + 60,
        flat: false,
        landmark: true,
        size: width,
      });
    }
  }
  return out;
}

// ---- Detection

/** A square grid in a local frame: unit directions and samples. */
class PatchGrid {
  readonly n: number;
  readonly dirs: Float64Array;
  constructor(
    readonly center: Readonly<Vec3d>,
    readonly half: number,
    readonly h: number,
    radius: number,
  ) {
    const n = (this.n = Math.max(2, Math.round((2 * half) / h) + 1));
    const { east, north } = localFrame(center);
    this.dirs = new Float64Array(n * n * 3);
    const q = new Vec3d();
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = -half + i * h;
        const y = -half + j * h;
        q.copy(center)
          .addScaled(east, x / radius)
          .addScaled(north, y / radius)
          .normalize();
        const k = (j * n + i) * 3;
        this.dirs[k] = q.x;
        this.dirs[k + 1] = q.y;
        this.dirs[k + 2] = q.z;
      }
  }
  dir(i: number, j: number, out: Vec3d): Vec3d {
    const k = (j * this.n + i) * 3;
    return out.set(this.dirs[k]!, this.dirs[k + 1]!, this.dirs[k + 2]!);
  }
  sample(fn: (d: Readonly<Vec3d>) => number): Float32Array {
    const out = new Float32Array(this.n * this.n);
    const q = new Vec3d();
    for (let k = 0; k < out.length; k++)
      out[k] = fn(q.set(this.dirs[k * 3]!, this.dirs[k * 3 + 1]!, this.dirs[k * 3 + 2]!));
    return out;
  }
}

/** A separable Gaussian blur of an n × n grid, σ in cells, clamped at the edges. */
function blur(src: Float32Array, n: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.ceil(3 * sigma));
  const w = new Float64Array(2 * r + 1);
  let sum = 0;
  for (let k = -r; k <= r; k++) sum += w[k + r] = exact.exp((-k * k) / (2 * sigma * sigma));
  for (let k = 0; k < w.length; k++) w[k] = w[k]! / sum;
  const tmp = new Float32Array(n * n);
  const out = new Float32Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      let a = 0;
      for (let k = -r; k <= r; k++)
        a += w[k + r]! * src[j * n + Math.min(n - 1, Math.max(0, i + k))]!;
      tmp[j * n + i] = a;
    }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      let a = 0;
      for (let k = -r; k <= r; k++)
        a += w[k + r]! * tmp[Math.min(n - 1, Math.max(0, j + k)) * n + i]!;
      out[j * n + i] = a;
    }
  return out;
}

/** Distance (m) from a unit direction to the nearest of a set (Infinity if none). */
function nearestDistance(p: Readonly<Vec3d>, set: readonly Readonly<Vec3d>[], radius: number) {
  let best = -2;
  for (const q of set) best = Math.max(best, p.dot(q));
  return best < -1 ? Infinity : exact.acos(Math.min(1, best)) * radius;
}

export interface DetectOptions {
  /** Route points near the patch: prominence down to 1.5 m within 100 m of them. */
  route?: readonly Readonly<Vec3d>[];
  cover?: InterestCover;
}

/**
 * Forms on the height function in a square patch of side 2·`half` m round `center`: blobs of
 * the band-passed height (a difference of Gaussians at each scale), kept where their
 * prominence (crest over the ring 2 to 3 σ out, or the ring over a hollow's floor) is at least
 * 3 m, or 1.5 m within 100 m of the route; with a cover, forest edges, copses, clearings,
 * ponds, shores and streams. Only forms inside the patch are returned.
 */
export function detectForms(
  center: Readonly<Vec3d>,
  half: number,
  ground: InterestGround,
  radius: number,
  options: DetectOptions = {},
): InterestFeature[] {
  const D = INTEREST.detector;
  const out: InterestFeature[] = [];
  const q = new Vec3d();
  const route = options.route ?? [];
  // Rises and hollows, per scale on a grid of σ/2 with a margin of three outer sigmas.
  const blobs: (InterestFeature & { score: number })[] = [];
  for (const sigma of D.scales) {
    const h = sigma / 2;
    const margin = 6 * sigma;
    const g = new PatchGrid(center, half + margin, h, radius);
    const n = g.n;
    const H = g.sample((d) => ground.height(d));
    const a = blur(H, n, sigma / h);
    const b = blur(H, n, (2 * sigma) / h);
    const inner0 = Math.round(margin / h);
    const inner1 = n - 1 - inner0;
    const ringR = 2.5 * sigma;
    for (let j = Math.max(1, inner0); j <= Math.min(n - 2, inner1); j++)
      for (let i = Math.max(1, inner0); i <= Math.min(n - 2, inner1); i++) {
        const k = j * n + i;
        const v = a[k]! - b[k]!;
        if (Math.abs(v) < 0.25) continue;
        let extreme = true;
        for (let dj = -1; dj <= 1 && extreme; dj++)
          for (let di = -1; di <= 1; di++) {
            if (!di && !dj) continue;
            const w = a[k + dj * n + di]! - b[k + dj * n + di]!;
            if (v > 0 ? w >= v : w <= v) {
              extreme = false;
              break;
            }
          }
        if (!extreme) continue;
        const sign = v > 0 ? 1 : -1;
        // The crest (or floor) within σ of the blob, and the ring's median round it.
        const rc = Math.max(1, Math.round(sigma / h));
        let crest = H[k]!;
        let ci = i;
        let cj = j;
        for (let dj = -rc; dj <= rc; dj++)
          for (let di = -rc; di <= rc; di++) {
            const ii = i + di;
            const jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= n || jj >= n || di * di + dj * dj > rc * rc) continue;
            const x = H[jj * n + ii]!;
            if (sign * (x - crest) > 0) {
              crest = x;
              ci = ii;
              cj = jj;
            }
          }
        const ring: number[] = [];
        const rr = ringR / h;
        for (let m = 0; m < 16; m++) {
          const ang = (m * Math.PI) / 8;
          const ii = Math.min(n - 1, Math.max(0, Math.round(i + rr * exact.cos(ang))));
          const jj = Math.min(n - 1, Math.max(0, Math.round(j + rr * exact.sin(ang))));
          ring.push(H[jj * n + ii]!);
        }
        ring.sort((x, y) => x - y);
        const base = (ring[7]! + ring[8]!) / 2;
        const prominence = sign * (crest - base);
        const at = g.dir(ci, cj, new Vec3d());
        const close = nearestDistance(at, route, radius) <= D.near;
        if (prominence < (close ? D.nearProminence : D.prominence)) continue;
        // Inside the patch proper.
        const x = -half - margin + ci * h;
        const y = -half - margin + cj * h;
        if (Math.abs(x) > half || Math.abs(y) > half) continue;
        blobs.push({
          kind: sign > 0 ? 'rise' : 'hollow',
          source: 'detected',
          point: [at.x, at.y, at.z],
          width: 3 * sigma,
          height: prominence,
          top: crest,
          flat: false,
          landmark: false,
          size: prominence,
          hollow: sign < 0 ? true : undefined,
          score: prominence,
        });
      }
  }
  // One blob per form across the scales: the most prominent, none of its sign within half its width.
  blobs.sort((x, y) => y.score - x.score || x.width - y.width);
  const kept: (InterestFeature & { score: number })[] = [];
  const pa = new Vec3d();
  const pb = new Vec3d();
  for (const f of blobs) {
    pa.set(...f.point);
    const clash = kept.some(
      (k) =>
        k.kind === f.kind &&
        exact.acos(Math.min(1, pa.dot(pb.set(...k.point)))) * radius <
          Math.max(k.width, f.width) / 2,
    );
    if (!clash) kept.push(f);
  }
  for (const { score: _score, ...f } of kept) out.push(f);
  if (options.cover) out.push(...coverForms(center, half, ground, options.cover, radius, q));
  return out;
}

/** Forest edges, copses and clearings, ponds, shores and streams on the cover's grid. */
function coverForms(
  center: Readonly<Vec3d>,
  half: number,
  ground: InterestGround,
  cover: InterestCover,
  radius: number,
  q: Vec3d,
): InterestFeature[] {
  const D = INTEREST.detector;
  const h = D.coverCell;
  const g = new PatchGrid(center, half, h, radius);
  const n = g.n;
  const N = n * n;
  const forest = g.sample((d) => cover.forest(d));
  const water = g.sample((d) => (cover.water(d) ? 1 : 0));
  const river = cover.river ? g.sample((d) => (cover.river!(d) ? 1 : 0)) : null;
  // 0 open, 1 forest, 2 water.
  const cls = new Uint8Array(N);
  for (let k = 0; k < N; k++)
    cls[k] = water[k]! > 0 ? 2 : forest[k]! >= D.forest ? 1 : forest[k]! < D.open ? 0 : 3;
  const out: InterestFeature[] = [];
  const cellArea = h * h;
  const feature = (
    kind: string,
    i: number,
    j: number,
    width: number,
    standing: boolean,
    size = width,
  ): InterestFeature => {
    const d = g.dir(i, j, q);
    const gh = Math.max(0, ground.height(d));
    return {
      kind,
      source: 'detected',
      point: [d.x, d.y, d.z],
      width,
      height: standing ? INTEREST.canopy : 0,
      top: standing ? gh + INTEREST.canopy : gh,
      flat: !standing,
      landmark: false,
      size,
    };
  };
  // Connected components (4-neighbors) of a class: cells, whether one touches the border.
  const label = new Int32Array(N).fill(-1);
  const comps: { cls: number; cells: number[]; border: boolean }[] = [];
  const stack: number[] = [];
  for (let k = 0; k < N; k++) {
    if (label[k]! >= 0) continue;
    const c = cls[k]!;
    const comp = { cls: c, cells: [] as number[], border: false };
    label[k] = comps.length;
    stack.push(k);
    while (stack.length) {
      const m = stack.pop()!;
      comp.cells.push(m);
      const i = m % n;
      const j = (m - i) / n;
      if (i === 0 || j === 0 || i === n - 1 || j === n - 1) comp.border = true;
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        const o = jj * n + ii;
        if (label[o]! >= 0 || cls[o] !== c) continue;
        label[o] = comps.length;
        stack.push(o);
      }
    }
    comps.push(comp);
  }
  const centroid = (cells: number[]): [number, number] => {
    let si = 0;
    let sj = 0;
    for (const m of cells) {
      si += m % n;
      sj += Math.floor(m / n);
    }
    // The member cell nearest the mean, so the point lies on the form.
    const mi = si / cells.length;
    const mj = sj / cells.length;
    let best = cells[0]!;
    let bd = Infinity;
    for (const m of cells) {
      const dd = exact.pow((m % n) - mi, 2) + exact.pow(Math.floor(m / n) - mj, 2);
      if (dd < bd) {
        bd = dd;
        best = m;
      }
    }
    return [best % n, Math.floor(best / n)];
  };
  for (const comp of comps) {
    const area = comp.cells.length * cellArea;
    if (comp.border) continue;
    if (comp.cls === 1 && area <= D.copse) {
      const [i, j] = centroid(comp.cells);
      out.push(feature('copse', i, j, Math.max(h, Math.sqrt(area)), true));
    } else if (comp.cls === 0 && area <= D.clearing) {
      // Enclosed by forest: most of its rim's neighbors are forest.
      let rim = 0;
      let wooded = 0;
      for (const m of comp.cells) {
        const i = m % n;
        for (const o of [m - 1, m + 1, m - n, m + n]) {
          if (o < 0 || o >= N || (o === m - 1 && i === 0) || (o === m + 1 && i === n - 1)) continue;
          if (label[o] === label[m]) continue;
          rim++;
          if (cls[o] === 1) wooded++;
        }
      }
      if (rim && wooded / rim >= 0.8) {
        const [i, j] = centroid(comp.cells);
        out.push(feature('clearing', i, j, Math.sqrt(area), false));
      }
    } else if (comp.cls === 2 && area <= D.pond) {
      const [i, j] = centroid(comp.cells);
      out.push(feature('pond', i, j, Math.sqrt(area), false));
    }
  }
  // Edges and shores, one feature per bin of the cells along them; streams per bin of river.
  const binCells = Math.max(1, Math.round(D.bin / h));
  const bins = new Map<string, { kind: string; cells: number[] }>();
  const add = (kind: string, m: number) => {
    const i = m % n;
    const j = (m - i) / n;
    const key = `${kind}:${Math.floor(i / binCells)}:${Math.floor(j / binCells)}`;
    const b = bins.get(key);
    if (b) b.cells.push(m);
    else bins.set(key, { kind, cells: [m] });
  };
  for (let m = 0; m < N; m++) {
    const i = m % n;
    const j = (m - i) / n;
    if (i === 0 || j === 0 || i === n - 1 || j === n - 1) continue;
    const c = cls[m]!;
    const ns = [cls[m - 1]!, cls[m + 1]!, cls[m - n]!, cls[m + n]!];
    if (c === 1 && ns.some((x) => x === 0)) add('forest edge', m);
    if (c === 2 && ns.some((x) => x !== 2) && comps[label[m]!]!.cells.length * cellArea > D.pond)
      add('shore', m);
    if (river && river[m]! > 0 && c !== 2) add('stream', m);
  }
  for (const { kind, cells } of [...bins.values()]) {
    const [i, j] = centroid(cells);
    const width = Math.min(D.bin, cells.length * h);
    if (width < 2 * h) continue;
    out.push(feature(kind, i, j, width, kind === 'forest edge'));
  }
  return out;
}

/**
 * The detector along routes: patches every `detector.spacing` m of each route, forms within
 * `INTEREST.reach` of a route kept, duplicates of a kind within 100 m (or half a rise's width)
 * dropped, and a detected form merged into a record nearby (a rise into a peak, a stream into
 * a bridge or crossing, a pond into a salt flat).
 */
export function detectAlongRoutes(
  routes: readonly (readonly RouteSample[])[],
  ground: InterestGround,
  radius: number,
  cover?: InterestCover,
  records: readonly InterestFeature[] = [],
): InterestFeature[] {
  const D = INTEREST.detector;
  const points: Vec3d[] = [];
  const centers: Vec3d[] = [];
  for (const r of routes) {
    let next = 0;
    for (const s of r) {
      if (s.along % 25 < INTEREST.step) points.push(s.point);
      if (s.along >= next) {
        centers.push(s.point);
        next = s.along + D.spacing;
      }
    }
    if (r.length) centers.push(r[r.length - 1]!.point);
  }
  const index = new FeatureIndex(
    points.map((p) => ({
      kind: 'route',
      source: 'detected',
      point: [p.x, p.y, p.z],
      width: 0,
      height: 0,
      top: 0,
      flat: false,
      landmark: false,
      size: 0,
    })),
    radius,
  );
  const scratchList: number[] = [];
  const nearRoute = (p: Readonly<Vec3d>) =>
    index.near(p, scratchList).map((i) => {
      const f = index.features[i]!.point;
      return new Vec3d(f[0], f[1], f[2]);
    });
  const merges: Record<string, string[]> = {
    rise: ['peak', 'wonder'],
    stream: ['bridge', 'crossing'],
    pond: ['salt flat', 'wonder'],
  };
  const out: InterestFeature[] = [];
  const byKind = new Map<string, Vec3d[]>();
  const p = new Vec3d();
  for (const c of centers) {
    const near = nearRoute(c);
    for (const f of detectForms(c, D.patch, ground, radius, { route: near, cover })) {
      p.set(...f.point);
      if (nearestDistance(p, nearRoute(p), radius) > INTEREST.reach) continue;
      const same = byKind.get(f.kind) ?? [];
      if (nearestDistance(p, same, radius) < Math.max(100, f.width / 2)) continue;
      const into = merges[f.kind];
      if (
        into &&
        records.some(
          (r) =>
            into.includes(r.kind) &&
            exact.acos(Math.min(1, p.dot(new Vec3d(...r.point)))) * radius <
              Math.max(150, r.width / 2),
        )
      )
        continue;
      same.push(p.clone());
      byKind.set(f.kind, same);
      out.push(f);
    }
  }
  return out;
}
