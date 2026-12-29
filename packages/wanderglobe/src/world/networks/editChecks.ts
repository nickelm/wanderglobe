/**
 * The edits' checks that read the alignment record (WP-2.91, P-042's _Invariants and checks_,
 * D-501), beside the raster checks of `edits/checks.ts`:
 *
 * - **Grades.** Per class, the length of road at each grade, on the ground and in tunnels,
 *   from the design profile, and the length over the class's maximum on the ground.
 * - **The formation's fidelity.** Along every road on the ground, the final surface on the
 *   centerline against the road's design: the road the terrain shader paints is the ground
 *   the edits leave, so where they leave it off the design the road spikes (P-042's defect 1,
 *   the suppression in a higher priority's fade). Read by default over the ground the aligner
 *   read (the level-5 relief at the record's points): the global grid lies hundreds of meters
 *   off it in high mountains, where a protected channel of the grid's valley would then hold a
 *   road down that the tiles carry on a slope. Split by where it happens: within
 *   `mouthNear` m of a mouth's apex, within `junctionNear` m of another link, or elsewhere.
 * - **Channels.** Inside a carved channel's protected zone, no edit raises the ground
 *   (Rule 12): the final height against the base along every carved river segment that an
 *   edit reaches.
 *
 * Pure: no three.js.
 */
import { tileForDirection, tileKeyString } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { CHANNEL_PROTECTION, channelHold } from '../edits/channels';
import type { TerrainEdits } from '../edits/terrainEdits';
import { insideOpening, OPENING_FIELDS } from '../edits/openings';
import type { Openings } from '../edits/openings';
import { NO_SURFACE, RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { RiverSegments } from '../riverIndex';
import { STRUCTURE } from './alignment';
import { alignedPoint, tunnelMouths } from './alignments';
import type { Alignments } from './alignments';
import { CLASS_KEYS, onGround, UNROUTED } from './link';
import type { ClassKey } from './link';
import { ROUTE_CLASSES } from './router';

/**
 * The holes the terrain leaves open (the openings, P-025) within `range` m of `center`, as the
 * raster checks' `holed` test: whether the final ground at a direction lies in one.
 */
export function openingHoles(
  o: Openings,
  center: Readonly<Vec3d>,
  range: number,
  R: number,
): (dir: Readonly<Vec3d>, final: number) => boolean {
  const F = o.fields ?? OPENING_FIELDS;
  const near: number[] = [];
  const a = new Vec3d();
  const b = new Vec3d();
  for (let i = 0; i < o.count; i++) {
    a.set(o.data[i * F]!, o.data[i * F + 1]!, o.data[i * F + 2]!).normalize();
    b.set(o.data[i * F + 3]!, o.data[i * F + 4]!, o.data[i * F + 5]!).normalize();
    const len = a.distanceTo(b) * R;
    if (Math.min(a.distanceTo(center), b.distanceTo(center)) * R < range + len) near.push(i);
  }
  const p = new Vec3d();
  return (dir, final) => {
    if (near.length === 0) return false;
    p.copy(dir).scale(R + final);
    return near.some((i) => insideOpening(o, i, p, R));
  };
}

/** The causes `stepCause` names. */
export type StepCause = 'medial' | 'reach' | 'corridors' | 'holds';

/**
 * What tears the ground at a step between `a` and `b` (1 cm apart, the base `ha` and `hb`
 * there), given the full edits and the corridors alone:
 * - `holds`: the corridors alone are continuous there, so a later edit tears it (a mouth's cap,
 *   a bore's hold, a channel's protection);
 * - `medial`: one corridor reaches both sides with a different nearest segment on each: the
 *   inside of a bend or a hairpin's two legs, whose banks meet on their medial line at
 *   different heights (P-042's switchback case, for the stack's footprints, WP-2.92);
 * - `reach`: a corridor reaches one side and not the other (an edit cut off without its fade:
 *   the old priority denominator's switch);
 * - `corridors`: the corridors tear it some other way.
 */
export function stepCause(
  edits: TerrainEdits,
  corridorsOnly: TerrainEdits,
  a: Readonly<Vec3d>,
  b: Readonly<Vec3d>,
  ha: number,
  hb: number,
  bound: number,
): StepCause {
  if (Math.abs(corridorsOnly.apply(a, ha) - corridorsOnly.apply(b, hb)) <= bound) return 'holds';
  const sa = edits.stack.splinesAt(a);
  const sb = edits.stack.splinesAt(b);
  let reach = false;
  for (const x of sa) {
    const y = sb.find((q) => q.op === x.op);
    if (!y) reach = true;
    // The nearest stations on the two sides lie apart: two branches of one spline.
    else if (Math.abs(x.station - y.station) > MEDIAL_STATIONS) return 'medial';
  }
  if (sb.some((y) => !sa.some((x) => x.op === y.op))) reach = true;
  return reach ? 'reach' : 'corridors';
}

/** Two nearest stations this far apart across a step are two branches of a spline (m). */
const MEDIAL_STATIONS = 2;

/** A grade counts as over its class's maximum past this (m/m): the record's float32 rounding. */
export const GRADE_SLACK = 0.0005;

/** The grade bins' upper edges (m/m); the last bin is open. */
export const GRADE_BINS = [0.02, 0.05, 0.08, 0.12, 0.14, 0.2, 0.25, 0.3] as const;

/** Lengths (m) per grade bin, on the ground and in tunnels, and over the class's maximum. */
export interface GradeHistogram {
  cls: ClassKey | 'unrouted';
  maxGrade: number;
  open: number[];
  tunnel: number[];
  /** Length on the ground steeper than the class's maximum (m), and the steepest grade there. */
  overOpen: number;
  steepestOpen: number;
  steepestTunnel: number;
  /** The links with the most length over the maximum on the ground: [link, m]. */
  worst: [number, number][];
}

/** The grade histograms of every class (and of the unrouted pieces), from the design profile. */
export function gradeHistograms(al: Alignments): GradeHistogram[] {
  const keys: (ClassKey | 'unrouted')[] = [...CLASS_KEYS, 'unrouted'];
  const out = keys.map((cls): GradeHistogram => ({
    cls,
    maxGrade: cls === 'unrouted' ? Infinity : ROUTE_CLASSES[cls].maxGrade,
    open: GRADE_BINS.map(() => 0).concat(0),
    tunnel: GRADE_BINS.map(() => 0).concat(0),
    overOpen: 0,
    steepestOpen: 0,
    steepestTunnel: 0,
    worst: [],
  }));
  const bin = (g: number) => {
    const b = GRADE_BINS.findIndex((x) => g <= x);
    return b < 0 ? GRADE_BINS.length : b;
  };
  const a = new Vec3d();
  const b = new Vec3d();
  for (let k = 0; k < al.count; k++) {
    // The paths' grades are the terrain's own (D-066: a path rides the ground),
    // not a profile's achievement — they are no defect, and stay out of the roads' report.
    if (onGround(al.network[k]!)) continue;
    const over = new Map<number, number>();
    for (let i = al.offsets[k]! + 1; i < al.offsets[k + 1]!; i++) {
      const c = al.cls[i]!;
      const h = out[c === UNROUTED ? CLASS_KEYS.length : c]!;
      const len = alignedPoint(al, k, i - 1, a).distanceTo(alignedPoint(al, k, i, b)) * al.radius;
      if (len <= 0) continue;
      const g = Math.abs(al.design[i]! - al.design[i - 1]!) / len;
      const st0 = al.structure[i - 1]!;
      const st1 = al.structure[i]!;
      if (st0 === STRUCTURE.Tunnel || st1 === STRUCTURE.Tunnel) {
        h.tunnel[bin(g)]! += len;
        h.steepestTunnel = Math.max(h.steepestTunnel, g);
      } else if (st0 === STRUCTURE.Corridor && st1 === STRUCTURE.Corridor) {
        h.open[bin(g)]! += len;
        h.steepestOpen = Math.max(h.steepestOpen, g);
        // Over the maximum by more than the profile's rounding (a stored float32 design).
        if (g > h.maxGrade + GRADE_SLACK) {
          h.overOpen += len;
          over.set(c, (over.get(c) ?? 0) + len);
        }
      }
    }
    for (const [c, m] of over) out[c === UNROUTED ? CLASS_KEYS.length : c]!.worst.push([k, m]);
  }
  for (const h of out) h.worst = h.worst.sort((x, y) => y[1] - x[1]).slice(0, 8);
  return out;
}

/** Where a road's final surface leaves its design. */
export interface FidelityHit {
  dir: Vec3d;
  link: number;
  /** Final − design on the centerline (m). */
  off: number;
  /** The base there and the ground the aligner read at the nearer point (m). */
  base: number;
  aligned: number;
  where: 'mouth' | 'junction' | 'plain';
}

/** Lengths (m) of road on the ground whose final surface lies off the design by more than each bound. */
export interface Fidelity {
  /** Road sampled (m), per place. */
  sampled: Record<FidelityHit['where'], number>;
  /** Over 0.1 m and over 1 m, per place. */
  over01: Record<FidelityHit['where'], number>;
  over1: Record<FidelityHit['where'], number>;
  worst: Record<FidelityHit['where'], number>;
  /** The worst places, one per 50 m stretch, at most `keep`. */
  hits: FidelityHit[];
}

/** The fidelity check's places (m). */
export const FIDELITY = { mouthNear: 60, junctionNear: 30, step: 2, keep: 400 } as const;

/** A spatial hash of unit directions on cells of `cell` m. */
class PointHash {
  private readonly cells = new Map<string, { d: Vec3d; tag: number }[]>();
  constructor(
    private readonly cell: number,
    private readonly radius: number,
  ) {}
  private key(d: Readonly<Vec3d>, dx = 0, dy = 0, dz = 0): string {
    const s = this.radius / this.cell;
    return `${Math.floor(d.x * s) + dx},${Math.floor(d.y * s) + dy},${Math.floor(d.z * s) + dz}`;
  }
  add(d: Readonly<Vec3d>, tag: number): void {
    const k = this.key(d);
    let l = this.cells.get(k);
    if (!l) this.cells.set(k, (l = []));
    l.push({ d: new Vec3d(d.x, d.y, d.z), tag });
  }
  /** Whether a point within `r` m (r ≤ cell) has a tag other than `not`. */
  near(d: Readonly<Vec3d>, r: number, not = -1): boolean {
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++)
          for (const p of this.cells.get(this.key(d, dx, dy, dz)) ?? [])
            if (p.tag !== not && p.d.distanceTo(d) * this.radius <= r) return true;
    return false;
  }
}

/**
 * The formation's fidelity: along every routed road on the ground, every `step` m, the final
 * height `edits.apply(dir, base(dir))` on the centerline against the design.
 */
export function formationFidelity(
  al: Alignments,
  edits: TerrainEdits,
  /** The unedited ground; by default the ground the aligner read, between the record's points. */
  base: ((dir: Readonly<Vec3d>) => number) | null = null,
  step: number = FIDELITY.step,
): Fidelity {
  const R = al.radius;
  const zero = () => ({ mouth: 0, junction: 0, plain: 0 });
  const out: Fidelity = {
    sampled: zero(),
    over01: zero(),
    over1: zero(),
    worst: zero(),
    hits: [],
  };
  const mouths = new PointHash(FIDELITY.mouthNear, R);
  for (const m of tunnelMouths(al)) mouths.add(alignedPoint(al, m.link, m.apex), 0);
  const links = new PointHash(FIDELITY.junctionNear, R);
  const p = new Vec3d();
  for (let k = 0; k < al.count; k++)
    // A path edits nothing (D-066): there is no surface to hold to its design.
    if (!onGround(al.network[k]!))
      for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++)
        if (al.structure[i] === STRUCTURE.Corridor && al.cls[i] !== UNROUTED)
          links.add(alignedPoint(al, k, i, p), k);
  const a = new Vec3d();
  const b = new Vec3d();
  const d = new Vec3d();
  const hits: FidelityHit[] = [];
  for (let k = 0; k < al.count; k++) {
    // As above: a path's surface is the ground it follows, never an edit's to check.
    if (onGround(al.network[k]!)) continue;
    let best: FidelityHit | null = null;
    let stretch = 0;
    const flush = () => {
      if (best) hits.push(best);
      best = null;
      stretch = 0;
    };
    for (let i = al.offsets[k]! + 1; i < al.offsets[k + 1]!; i++) {
      const on = (q: number) => al.structure[q] === STRUCTURE.Corridor && al.cls[q] !== UNROUTED;
      if (!on(i - 1) || !on(i)) {
        flush();
        continue;
      }
      alignedPoint(al, k, i - 1, a);
      alignedPoint(al, k, i, b);
      const len = a.distanceTo(b) * R;
      const n = Math.max(1, Math.ceil(len / step));
      for (let q = 0; q < n; q++) {
        const f = (q + 0.5) / n;
        d.set(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f).normalize();
        const z = al.design[i - 1]! + (al.design[i]! - al.design[i - 1]!) * f;
        const h = base ? base(d) : al.ground[i - 1]! + (al.ground[i]! - al.ground[i - 1]!) * f;
        if (h <= 0) continue;
        const off = edits.apply(d, h) - z;
        const where = mouths.near(d, FIDELITY.mouthNear)
          ? 'mouth'
          : links.near(d, FIDELITY.junctionNear, k)
            ? 'junction'
            : 'plain';
        const l = len / n;
        out.sampled[where] += l;
        if (Math.abs(off) > 0.1) out.over01[where] += l;
        if (Math.abs(off) > 1) out.over1[where] += l;
        out.worst[where] = Math.max(out.worst[where], Math.abs(off));
        stretch += l;
        if (Math.abs(off) > 0.1 && (!best || Math.abs(off) > Math.abs(best.off)))
          best = {
            dir: d.clone(),
            link: k,
            off,
            base: h,
            aligned: al.ground[f < 0.5 ? i - 1 : i]!,
            where,
          };
        if (stretch >= 50) flush();
      }
    }
    flush();
  }
  out.hits = hits.sort((x, y) => Math.abs(y.off) - Math.abs(x.off)).slice(0, FIDELITY.keep);
  return out;
}

/** Where an edit raised the ground inside a protected channel. */
export interface ChannelHit {
  dir: Vec3d;
  /** Final − base (m). */
  raise: number;
}

/**
 * The channels' check: along every carved river segment an edit reaches (by the tile of level
 * `level` of its middle: 8 for the tools, a finer one for the build's quick check, WP-2.99), every
 * `step` m on the centerline and at half the protected zone to either side, the final height
 * against the base with the water plan's own channel in it, where the protection holds fully. A
 * raise over `bound` m is a violation. The plan's channels are no edits that reach a tile here:
 * they reach every river of the world.
 */
export function channelRaises(
  edits: TerrainEdits,
  segments: RiverSegments,
  base: (dir: Readonly<Vec3d>) => number,
  step = 2,
  bound = 0.01,
  level = 8,
): ChannelRaises {
  const steps = channelRaiseSteps(edits, segments, base, step, bound, level);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

export interface ChannelRaises {
  checked: number;
  violations: number;
  worst: number;
  hits: ChannelHit[];
}

/** `channelRaises` a segment at a time, for a caller that has other things to do between. */
export function* channelRaiseSteps(
  edits: TerrainEdits,
  segments: RiverSegments,
  base: (dir: Readonly<Vec3d>) => number,
  step: number,
  bound: number,
  level: number,
): Generator<void, ChannelRaises> {
  const R = edits.radius;
  const F = segments.fields ?? RIVER_SEGMENT_FIELDS;
  const P = CHANNEL_PROTECTION;
  const reaches = new Map<string, boolean>();
  const a = new Vec3d();
  const b = new Vec3d();
  const m = new Vec3d();
  const d = new Vec3d();
  let checked = 0;
  let violations = 0;
  let worst = 0;
  const hits: ChannelHit[] = [];
  for (let s = 0; s < segments.count; s++) {
    // Read anew: the pool of the segments may grow between two steps.
    const data = segments.data;
    const o = s * F;
    if (F > 8 && data[o + 8]! > NO_SURFACE * 0.5) continue;
    a.set(data[o]!, data[o + 1]!, data[o + 2]!);
    b.set(data[o + 3]!, data[o + 4]!, data[o + 5]!);
    m.copy(a).add(b).normalize();
    const t = tileForDirection(m, level);
    const key = tileKeyString(t);
    let near = reaches.get(key);
    if (near === undefined) {
      yield;
      reaches.set(key, (near = edits.tileLists(t, false) !== null));
    }
    if (!near) continue;
    yield;
    const len = a.distanceTo(b) * R;
    const n = Math.max(1, Math.ceil(len / step));
    const side = new Vec3d().copy(b).sub(a).cross(m).normalize();
    for (let q = 0; q <= n; q++) {
      const f = q / n;
      const w = data[o + 6]! + (data[o + 7]! - data[o + 6]!) * f;
      const zone = 0.5 * w + Math.max(P.minBank, P.bankShare * w);
      for (const x of [-0.5, 0, 0.5]) {
        d.set(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f)
          .normalize()
          .addScaled(side, (x * zone) / R)
          .normalize();
        if (channelHold(segments, [s], d, R) < 1) continue;
        const h = base(d);
        if (h <= 0) continue;
        checked++;
        const raise = edits.apply(d, h) - edits.carved(d, h);
        if (raise > bound) {
          violations++;
          worst = Math.max(worst, raise);
          if (hits.length < 400) hits.push({ dir: d.clone(), raise });
        }
      }
    }
  }
  return { checked, violations, worst, hits };
}
