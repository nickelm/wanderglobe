/**
 * The channel's cross-section: the bed, the banks and the strip beside them, at the scale a tile's
 * finest levels draw (3 to 48 m). It is the first step of the one edit stack (docs/water, D-995):
 * roads, pads and holds act on the carved ground, and the protection holds them to it.
 *
 * Across the flow, from the thalweg out:
 * - the **bed**, deepest toward the outer bank of a bend and in its pools; a braided or multi-thread
 *   belt has threads that part and meet, with bars between them;
 * - the **bank**: steep and near the water on a bend's outside, a long gentle bar on its inside;
 * - the **strip**: a levee on large lowland rivers, then the floodplain's height held for a little
 *   way, or in a narrow valley the foot of its wall.
 *
 * Each reach gives an upper and a lower line. The ground is first raised to the highest lower line,
 * then cut to the lowest upper line, so a channel always runs through the banks of another.
 *
 * `sectionsAt` (float64) and `CHANNEL_SECTION_WGSL` (float32, positions from an anchor) are twins: change
 * both. They agree within a centimeter (tests/gpu/channelSection.test.ts).
 */
import * as exact from '../../core/exact';
import type { TileKey } from '../../core/tiles';
import type { Vec3d } from '../../core/vec3d';
import { RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { RiverSegments } from '../riverIndex';
import { segmentDistance, tileCap } from './segmentBins';
import { EX, EX_FLAGS, EXTRA_FIELDS, PATTERN_PERIOD } from './types';

/** What the sections need of the water (`WaterSource`). */
export interface SectionSource {
  readonly segments: RiverSegments;
  readonly extra: Float32Array;
  forTile(k: TileKey, marginM: number, radius?: number): number[];
  /**
   * The segments [from, to) of the stream link that holds segment `id`, or null for a river's.
   * Links stand in the pool in the order they were asked for, so a link's neighbor by id means
   * nothing: only within this range do ids follow the water.
   */
  run?(id: number): readonly [number, number] | null;
  /** Changes when the streams are let go (`WaterIndex.trimStreams`): drop the ids kept from before. */
  readonly era?: number;
}

export const CHANNEL_SECTION = {
  /** The coarsest level that draws the sections: its vertices stand 96 m apart. */
  minLevel: 7,
  /** The farthest a section reaches past its half-width (m). */
  margin: 240,
  /** The widest channel's half-width (m), its ragged edge included: the listing's margin. */
  widest: 460,
  /** The section holds in full over this share of its reach past the half-width, then fades. */
  whole: 0.65,
  /** Ragged edges: share of the half-width at two wavelengths, in cycles per pattern period. */
  edge: [0.1, 0.06] as [number, number],
  edgeCycles: [9, 23] as [number, number],
  /** Pools at the bends: extra depth, and how far the deepest line moves to the outside. */
  pool: 0.35,
  skew: 0.55,
  /** The bank's run over its height: straight, a cut bank, a point bar. */
  run: [1.5, 0.4, 9] as [number, number, number],
  /** The strip beside the bank: how wide the floodplain's height is held (m + half-widths). */
  hold: [22, 0.4] as [number, number],
  /** Where a bank past a segment's end fades: the sine of the angle from its normal. */
  ends: [0.55, 0.85] as [number, number],
  /**
   * The steepest reach (m/m) whose bank's level runs on past its ends, under the step of a beaver
   * dam (0.4), and how far the level goes with it at most (in bank heights). A stream's reach whose
   * neighbor falls about as steeply (`EX_FLAGS.runsUp`, `runsDown`) runs on without either bound:
   * down a wall the ends' level would else stand meters over and under the bank beside the next
   * reach, a row of bumps along the water.
   */
  runOn: 0.35,
  runOnMost: 1.5,
  /**
   * Down a wall a stream has no level strip beside it: over these slopes (m/m) of a reach that runs
   * on, the strip narrows to nothing and the ground beyond it is met at `wallSide` times the slope.
   */
  wallSlope: [0.2, 0.6] as [number, number],
  wallSide: 2,
  /**
   * Scroll bars on the inside of bends, the ridges a migrating bend leaves behind it: their height
   * as a share of the bank's and at most (m), their spacing in half-widths and at least (m), how far
   * past the bank they run (half-widths), and the bend over which they come in.
   */
  scroll: {
    height: [0.2, 0.75] as [number, number],
    spacing: [0.5, 26] as [number, number],
    run: 1.5,
    bend: [0.22, 0.6] as [number, number],
  },
  /** Slope down from the held strip to lower ground (m/m). */
  apron: 0.12,
  /** Least slope of the ground let stand beyond the ledge, and a canyon's. */
  wall: 0.3,
  canyonWall: 3.2,
  /** Threads of a braided belt: count, share of the belt each may sway, its cycles, its width. */
  threads: 4,
  sway: 0.3,
  /** Segments per run of the packed records, each with a bounding sphere. */
  run8: 8,
};

/** Floats per packed section. */
export const CHANNEL_SECTION_WORDS = 32;
/** Floats per run's sphere: center, radius with the section's reach. */
export const SECTION_RUN_WORDS = 4;

export interface SectionOut {
  /** The carved ground (m). */
  h: number;
  /** The water's level where the channel holds water, else −Infinity. */
  water: number;
}

const TAU = 2 * Math.PI;

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** How strongly scroll bars stand on the inside of a bend of skew `k`, 0 to 1. */
const scrollShare = (k: number): number =>
  smooth(CHANNEL_SECTION.scroll.bend[0], CHANNEL_SECTION.scroll.bend[1], Math.abs(k));

/** The reach (m) of a section from its line; `k` its bend's skew. */
export function sectionReach(
  half: number,
  bank: number,
  cut: number,
  canyon: number,
  k: number,
): number {
  const s = CHANNEL_SECTION;
  const strip = s.run[2] * bank + s.hold[0] + (s.hold[1] + s.scroll.run * scrollShare(k)) * half;
  return half + Math.min(s.margin, strip + 20 + Math.min(60, cut * (1 - 0.6 * canyon) * 1.5));
}

/** Whether a segment has a section: not in lakes. */
export function hasSection(extra: Float32Array, id: number): boolean {
  return (extra[id * EXTRA_FIELDS + EX.type]! & EX_FLAGS.drowned) === 0;
}

/** Whether segment `id` is a small stream. */
const isStream = (extra: Float32Array, id: number): boolean =>
  (extra[id * EXTRA_FIELDS + EX.type]! & EX_FLAGS.stream) !== 0;

/** The farthest a segment's section reaches from its chord (m). */
export function segmentReach(src: SectionSource, id: number): number {
  const o = id * RIVER_SEGMENT_FIELDS;
  const x = id * EXTRA_FIELDS;
  const d = src.segments.data;
  const e = src.extra;
  // The sharper end's bend for both ends: the reach between them is no farther.
  const k = Math.max(Math.abs(e[x + EX.skewA]!), Math.abs(e[x + EX.skewB]!));
  const at = (w: number, l: number, r: number) =>
    sectionReach(
      0.58 * d[o + w]!,
      0.5 * (e[x + l]! + e[x + r]!),
      e[x + EX.cut]!,
      e[x + EX.canyon]!,
      k,
    );
  return Math.max(at(6, EX.leftA, EX.rightA), at(7, EX.leftB, EX.rightB));
}

/**
 * The segments whose sections reach tile `t`; none at levels coarser than `CHANNEL_SECTION.minLevel`,
 * and no streams at it: its vertices lie 96 m apart, and one that falls into a stream would lift a
 * pond to the stream's level round itself.
 */
export function sectionsForTile(src: SectionSource, t: TileKey, radius: number): number[] {
  if (t.level < CHANNEL_SECTION.minLevel) return [];
  const ids = src.forTile(t, CHANNEL_SECTION.widest + CHANNEL_SECTION.margin, radius);
  const cap = tileCap(t);
  const r = exact.sin(cap.angle) * radius + 1;
  const d = src.segments.data;
  return ids.filter(
    (id) =>
      hasSection(src.extra, id) &&
      (t.level > CHANNEL_SECTION.minLevel || !isStream(src.extra, id)) &&
      segmentDistance(d, id, cap.center, radius) <= r + segmentReach(src, id),
  );
}

/**
 * How deep the bed lies at `xi` (−1 the right edge to 1 the left) of a many-threaded belt, 0 to 1,
 * or below 0 on the bars between the threads, −1 at their middles. `turns` is the pattern's clock.
 */
export function threadDepth(xi: number, turns: number, phase: number): number {
  const s = CHANNEL_SECTION;
  let best = -1;
  for (let i = 0; i < s.threads; i++) {
    const a = phase * 7 + i * 0.37;
    const th = (TAU * turns) / PATTERN_PERIOD;
    const c =
      -0.72 +
      (1.44 * i) / (s.threads - 1) +
      s.sway *
        (0.62 * exact.sin(th * (7 + 4 * i) + TAU * a) +
          0.38 * exact.sin(th * (13 + 6 * i) + TAU * 1.7 * a));
    const w = 0.15 + 0.07 * exact.sin(th * (5 + 3 * i) + TAU * 2.3 * a) + (i === 1 ? 0.07 : 0);
    const y = (xi - Math.min(0.84, Math.max(-0.84, c))) / w;
    best = Math.max(best, 1 - y * y);
  }
  return Math.max(-1, best);
}

/** Thirty-two well-mixed bits from a whole number. */
function mixBits(key: number): number {
  let v = Math.imul(key ^ (key >>> 16), 0x45d9f3b);
  v = Math.imul(v ^ (v >>> 16), 0x45d9f3b);
  return (v ^ (v >>> 16)) >>> 0;
}

/**
 * The boulders of a rapid: the bed's height over the water (m) at `xi` across and `turns` along a
 * channel of half-width `half`, at least `bed`. One boulder at most stands in each cell of half a
 * width by a quarter; `white` sets how many do.
 */
export function rapidRock(
  xi: number,
  turns: number,
  half: number,
  bed: number,
  phase: number,
  white: number,
): number {
  const much = smooth(0.2, 0.75, white);
  if (much <= 0) return bed;
  const x = Math.min(3.999, Math.max(0, 2 * xi + 2));
  const y = 2 * turns;
  const i = Math.floor(x);
  const j = Math.floor(y);
  const v = mixBits((j * 4 + i + Math.floor(phase * 65536) * 512) >>> 0);
  const a = (v & 1023) / 1023;
  const b = ((v >>> 10) & 1023) / 1023;
  const c = ((v >>> 20) & 1023) / 1023;
  if (c >= 0.8 * much) return bed;
  const r = Math.min(4.5, 0.25 * half * (0.6 + 0.4 * b));
  const dx = (x - i - 0.5 - 0.3 * (a - 0.5)) * 0.5 * half;
  const dy = (y - j - 0.5 - 0.4 * (b - 0.5)) * half;
  const q = 1 - (dx * dx + dy * dy) / (r * r);
  if (q <= 0) return bed;
  return Math.max(bed, bed + ((0.12 + 0.3 * a) * r - bed) * Math.min(1, 1.7 * q));
}

/** The ragged edge: the water's half-width as a share of the reach's own, `turns` along it. */
export function raggedEdge(turns: number, phase: number): number {
  const s = CHANNEL_SECTION;
  const th = (TAU * turns) / PATTERN_PERIOD;
  return (
    1 +
    s.edge[0] * exact.sin(th * s.edgeCycles[0] + TAU * phase) +
    s.edge[1] * exact.sin(th * s.edgeCycles[1] + TAU * 3.7 * phase)
  );
}

/** A reach's section at a point: how much of it holds there, its two lines and its water. */
interface Line {
  fade: number;
  upper: number;
  lower: number;
  water: number;
  /** Distance from the thalweg (m) inside a belt of threads, −2 beside one, else −1. */
  belt: number;
  /** Distance past the water's edge (m), negative inside. */
  past: number;
  /** Height of the scroll bars there (m): the nearest reach's count. */
  ridge: number;
}
const LINE: Line = { fade: 0, upper: 0, lower: 0, water: 0, belt: -1, past: 0, ridge: 0 };

/** The section of segment `id` at `dir`; false where it does not reach. */
function sectionLine(
  src: SectionSource,
  id: number,
  dir: Readonly<Vec3d>,
  radius: number,
  out: Line,
): boolean {
  const d = src.segments.data;
  const e = src.extra;
  const s = CHANNEL_SECTION;
  const o = id * RIVER_SEGMENT_FIELDS;
  const x0 = id * EXTRA_FIELDS;
  const ax = d[o]!;
  const ay = d[o + 1]!;
  const az = d[o + 2]!;
  const ux = d[o + 3]! - ax;
  const uy = d[o + 4]! - ay;
  const uz = d[o + 5]! - az;
  const px = dir.x - ax;
  const py = dir.y - ay;
  const pz = dir.z - az;
  const len2 = ux * ux + uy * uy + uz * uz;
  const along = len2 > 1e-30 ? (px * ux + py * uy + pz * uz) / len2 : 0;
  // A plunge pool ends at the face of its fall.
  if (along < 0 && (e[x0 + EX.type]! & EX_FLAGS.foot) !== 0) return false;
  const t = Math.min(1, Math.max(0, along));
  const mix = (a: number, b: number) => a + (b - a) * t;
  const hw = mix(0.5 * d[o + 6]!, 0.5 * d[o + 7]!);
  const bank = mix(
    0.5 * (e[x0 + EX.leftA]! + e[x0 + EX.rightA]!),
    0.5 * (e[x0 + EX.leftB]! + e[x0 + EX.rightB]!),
  );
  const canyon = e[x0 + EX.canyon]!;
  const wide = 1.16 * hw;
  const k = mix(e[x0 + EX.skewA]!, e[x0 + EX.skewB]!);
  const reach = sectionReach(wide, bank, e[x0 + EX.cut]!, canyon, k);
  // Most segments listed lie too far off, by more than rounding hides.
  const ox = px - t * ux;
  const oy = py - t * uy;
  const oz = pz - t * uz;
  if ((ox * ox + oy * oy + oz * oz) * radius * radius > 1.0001 * reach * reach) return false;
  const x = exact.hypot(ox, oy, oz) * radius;
  if (x >= reach) return false;
  // Left of the flow is positive: the normal of the chord's plane, up × along.
  const mx = ay * uz - az * uy;
  const my = az * ux - ax * uz;
  const mz = ax * uy - ay * ux;
  const ml = exact.hypot(mx, my, mz) || 1;
  const left = ((px * mx + py * my + pz * mz) / ml) * radius;
  const turns = mix(e[x0 + EX.turnsA]!, e[x0 + EX.turnsB]!);
  const phase = e[x0 + EX.phase]!;
  const half = hw * raggedEdge(turns, phase);
  const side = Math.min(1, Math.max(-1, left / (0.3 * half)));
  const w = mix(d[o + 10]!, d[o + 11]!);
  const wet = (e[x0 + EX.type]! & EX_FLAGS.dry) === 0;
  out.water = -Infinity;
  out.belt = -1;
  out.past = x - half;
  out.ridge = 0;
  if (x < half) {
    const depth = mix(e[x0 + EX.depthA]!, e[x0 + EX.depthB]!) * (1 + s.pool * Math.abs(k));
    const xi = side * (x / half);
    let bed = -depth * Math.max(0, (1 - xi * xi) * (1 + s.skew * k * xi));
    const braid = smooth(0.3, 0.6, e[x0 + EX.braid]!);
    if (braid > 0) {
      const c = threadDepth(xi, turns, phase);
      const belt = c > 0 ? -depth * c : e[x0 + EX.bar]! * smooth(0, 1, -2.2 * c);
      bed += (belt - bed) * braid;
      out.belt = x;
    }
    const white = 0.5 * (e[x0 + EX.whiteA]! + e[x0 + EX.whiteB]!);
    bed = rapidRock(xi, turns, hw, bed, phase, white * (1 - braid));
    out.upper = out.lower = w + bed;
    if (wet) out.water = w;
  } else {
    const b = x - half;
    const q = k * side;
    const run =
      Math.max(0.3, bank) *
      (q > 0 ? s.run[0] + (s.run[1] - s.run[0]) * q : s.run[0] + (s.run[0] - s.run[2]) * q);
    const r = Math.min(1, b / run);
    // Round a bend the bank's level runs on past the reach's end, but not over a fall.
    const drop = d[o + 11]! - d[o + 10]!;
    const most = s.runOnMost * bank;
    const runs = (e[x0 + EX.type]! & (along < t ? EX_FLAGS.runsUp : EX_FLAGS.runsDown)) !== 0;
    const on = runs
      ? drop * (along - t)
      : Math.abs(drop) < s.runOn * Math.sqrt(len2) * radius
        ? Math.min(most, Math.max(-most, drop * (along - t)))
        : 0;
    const top = w + on + bank * 0.5 * (r + r * r * (3 - 2 * r));
    const levee = e[x0 + EX.levee]! * r * (1 - smooth(run, run + 30 + 1.2 * half, b));
    const floor = mix(
      Math.min(e[x0 + EX.floorA]!, e[x0 + EX.rightFloorA]!),
      Math.min(e[x0 + EX.floorB]!, e[x0 + EX.rightFloorB]!),
    );
    // The inside of a bend: how far its scroll bars run, and their height here.
    const inner = q < 0 ? scrollShare(k) * Math.abs(side) : 0;
    const more = s.scroll.run * inner * half;
    const fall = Math.abs(drop) / Math.max(1e-6, Math.sqrt(len2) * radius);
    const strip =
      (e[x0 + EX.type]! & (EX_FLAGS.runsUp | EX_FLAGS.runsDown)) !== 0
        ? 1 - smooth(s.wallSlope[0], s.wallSlope[1], fall)
        : 1;
    const ledge = Math.min(floor, 12 + 0.6 * half + more) * strip;
    const side1 = (1 - strip) * s.wallSide * fall;
    const past = b - run;
    out.ridge =
      inner *
      Math.min(s.scroll.height[1], s.scroll.height[0] * bank) *
      exact.cos(
        (TAU * past) / Math.max(s.scroll.spacing[1], s.scroll.spacing[0] * half) +
          1.3 * exact.sin(((TAU * turns) / PATTERN_PERIOD) * 5 + TAU * 1.9 * phase),
      ) *
      smooth(0, 6, past) *
      (1 -
        smooth(0.75, 1, past / Math.max(1, Math.min(floor, s.hold[0] + s.hold[1] * half + more))));
    const wall0 = Math.max(s.wall, 0.5 * (e[x0 + EX.wallA]! + e[x0 + EX.wallB]!));
    const wall = wall0 + (s.canyonWall - wall0) * canyon;
    out.upper = top + levee + 0.25 * r + (wall + side1) * Math.max(0, past - ledge);
    out.lower =
      top +
      levee -
      Math.min(0.25, 0.4 * bank) * r -
      (s.apron + side1) * Math.max(0, past - (s.hold[0] + s.hold[1] * half + more) * strip);
    if (wet && b < run + 18 * strip) out.water = w;
    if (e[x0 + EX.braid]! > 0.3) out.belt = -2;
  }
  out.fade = 1 - smooth(wide + s.whole * (reach - wide), reach, x);
  // Past its ends a reach shapes no bank but round the bend: down a rapid the next one's stands
  // meters lower.
  if (x > 1e-6)
    out.fade *=
      1 - smooth(s.ends[0], s.ends[1], (Math.abs(along - t) * Math.sqrt(len2) * radius) / x);
  return out.fade > 1e-3;
}

/** The carved ground and the water at `dir` over the ground `h`, by the sections `ids`. */
export function sectionsAt(
  src: SectionSource,
  ids: readonly number[],
  dir: Readonly<Vec3d>,
  h: number,
  radius: number,
  out: SectionOut,
): SectionOut {
  out.h = h;
  out.water = -Infinity;
  if (h <= 0) return out;
  const l = LINE;
  let raise = 0;
  let v = h;
  // Of a belt's reaches only the nearest counts: its threads follow one line, and the banks of
  // the reaches before and after do not cut its bars.
  let belt = Infinity;
  let bed = 0;
  let beside = h;
  // The water is the nearest reach's: down a rapid the next one's stands meters lower.
  let edge = Infinity;
  let nearest = Infinity;
  let ridge = 0;
  for (const id of ids) {
    if (!sectionLine(src, id, dir, radius, l)) continue;
    if (l.past < nearest) {
      nearest = l.past;
      ridge = l.ridge * l.fade;
    }
    if (l.past < edge && l.water > -1e20) {
      edge = l.past;
      out.water = l.water;
    }
    if (l.belt >= 0) {
      if (l.belt < belt) {
        belt = l.belt;
        bed = l.upper;
      }
      continue;
    }
    raise = Math.max(raise, l.fade * (l.lower - h));
    const cut = h - l.fade * Math.max(0, h - l.upper);
    if (l.belt < -1) beside = Math.min(beside, cut);
    else v = Math.min(v, cut);
  }
  if (belt < Infinity) raise = Math.max(raise, bed - h);
  v = Math.min(v, belt < Infinity ? bed : beside);
  if (raise > 0) {
    // The cuts again, from the raised ground.
    const g = h + raise;
    v = belt < Infinity ? Math.min(g, bed) : g;
    for (const id of ids)
      if (
        sectionLine(src, id, dir, radius, l) &&
        (l.belt === -1 || (l.belt < 0 && belt === Infinity))
      )
        v = Math.min(v, g - l.fade * Math.max(0, g - l.upper));
  }
  v += ridge;
  // Beside the nearest channel no other's cut takes the ground under its water.
  if (edge > 0 && v < out.water) v = out.water + 0.05 * Math.min(edge, 2);
  out.h = v;
  return out;
}

/**
 * Appends the sections `ids` near anchor `a` (unit direction) to `out`: their records, positions
 * in meters from the anchor and heights over its ground `z`, then a sphere per run of `run8`.
 */
export function packSections(
  src: SectionSource,
  ids: readonly number[],
  a: Readonly<Vec3d>,
  z: number,
  radius: number,
  out: number[],
): void {
  const d = src.segments.data;
  const e = src.extra;
  const R = radius;
  const spheres: number[] = [];
  for (let from = 0; from < ids.length; from += CHANNEL_SECTION.run8) {
    const run = ids.slice(from, from + CHANNEL_SECTION.run8);
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const id of run) {
      const o = id * RIVER_SEGMENT_FIELDS;
      cx += (d[o]! + d[o + 3]!) / (2 * run.length);
      cy += (d[o + 1]! + d[o + 4]!) / (2 * run.length);
      cz += (d[o + 2]! + d[o + 5]!) / (2 * run.length);
    }
    let r = 0;
    for (const id of run) {
      const o = id * RIVER_SEGMENT_FIELDS;
      const x = id * EXTRA_FIELDS;
      const bank = [
        0.5 * (e[x + EX.leftA]! + e[x + EX.rightA]!),
        0.5 * (e[x + EX.leftB]! + e[x + EX.rightB]!),
      ];
      const reach = segmentReach(src, id);
      for (const k of [0, 3])
        r = Math.max(
          r,
          exact.hypot(d[o + k]! - cx, d[o + k + 1]! - cy, d[o + k + 2]! - cz) * R + reach,
        );
      const ux = d[o + 3]! - d[o]!;
      const uy = d[o + 4]! - d[o + 1]!;
      const uz = d[o + 5]! - d[o + 2]!;
      const mx = d[o + 1]! * uz - d[o + 2]! * uy;
      const my = d[o + 2]! * ux - d[o]! * uz;
      const mz = d[o]! * uy - d[o + 1]! * ux;
      const ml = exact.hypot(mx, my, mz) || 1;
      out.push(
        (d[o]! - a.x) * R,
        (d[o + 1]! - a.y) * R,
        (d[o + 2]! - a.z) * R,
        (d[o + 3]! - a.x) * R,
        (d[o + 4]! - a.y) * R,
        (d[o + 5]! - a.z) * R,
        mx / ml,
        my / ml,
        mz / ml,
        0.5 * d[o + 6]!,
        0.5 * d[o + 7]!,
        d[o + 10]! - z,
        d[o + 11]! - z,
        e[x + EX.depthA]!,
        e[x + EX.depthB]!,
        bank[0]!,
        bank[1]!,
        e[x + EX.skewA]!,
        e[x + EX.skewB]!,
        e[x + EX.turnsA]!,
        e[x + EX.turnsB]!,
        e[x + EX.cut]!,
        e[x + EX.canyon]!,
        e[x + EX.phase]!,
        smooth(0.3, 0.6, e[x + EX.braid]!),
        e[x + EX.bar]!,
        e[x + EX.levee]!,
        Math.min(e[x + EX.floorA]!, e[x + EX.rightFloorA]!),
        Math.min(e[x + EX.floorB]!, e[x + EX.rightFloorB]!),
        Math.max(CHANNEL_SECTION.wall, 0.5 * (e[x + EX.wallA]! + e[x + EX.wallB]!)),
        (e[x + EX.type]! & EX_FLAGS.dry) !== 0 ? 1 : 0,
        // White water under 2, and over it twice the marks: 1 a foot, 2 and 4 what runs on.
        ((e[x + EX.type]! & EX_FLAGS.foot) !== 0 ? 2 : 0) +
          ((e[x + EX.type]! & EX_FLAGS.runsUp) !== 0 ? 4 : 0) +
          ((e[x + EX.type]! & EX_FLAGS.runsDown) !== 0 ? 8 : 0) +
          0.5 * (e[x + EX.whiteA]! + e[x + EX.whiteB]!),
      );
    }
    spheres.push((cx - a.x) * R, (cy - a.y) * R, (cz - a.z) * R, r + 1);
  }
  out.push(...spheres);
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
const S = CHANNEL_SECTION;

/** WGSL of `threadDepth`: `xi` −1 to 1 across the belt from right to left, the clock in widths. */
export const THREADS_WGSL = /* wgsl */ `
fn threadDepth(xi: f32, turns: f32, phase: f32) -> f32 {
  var best = -1.0;
  let th = ${f(TAU / PATTERN_PERIOD)} * turns;
  for (var i = 0; i < ${S.threads}; i++) {
    let fi = f32(i);
    let a = phase * 7.0 + fi * 0.37;
    let c = -0.72 + 1.44 * fi / ${f(S.threads - 1)} + ${f(S.sway)}
      * (0.62 * sin(th * (7.0 + 4.0 * fi) + ${f(TAU)} * a) + 0.38 * sin(th * (13.0 + 6.0 * fi) + ${f(TAU * 1.7)} * a));
    let w = 0.15 + 0.07 * sin(th * (5.0 + 3.0 * fi) + ${f(TAU * 2.3)} * a) + select(0.0, 0.07, i == 1);
    let y = (xi - clamp(c, -0.84, 0.84)) / w;
    best = max(best, 1.0 - y * y);
  }
  return max(-1.0, best);
}
`;

/** WGSL of `rapidRock`. */
export const ROCKS_WGSL = /* wgsl */ `
fn rapidSmooth(a: f32, b: f32, x: f32) -> f32 {
  let t = clamp((x - a) / (b - a), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
fn rapidRock(xi: f32, turns: f32, half: f32, bed: f32, phase: f32, white: f32) -> f32 {
  let much = rapidSmooth(0.2, 0.75, white);
  if (much <= 0.0) { return bed; }
  let x = clamp(2.0 * xi + 2.0, 0.0, 3.999);
  let y = 2.0 * turns;
  let i = floor(x);
  let j = floor(y);
  let key = u32(i32(j) * 4 + i32(i)) + u32(floor(phase * 65536.0)) * 512u;
  var v = (key ^ (key >> 16u)) * 0x45d9f3bu;
  v = (v ^ (v >> 16u)) * 0x45d9f3bu;
  v = v ^ (v >> 16u);
  let a = f32(v & 1023u) / 1023.0;
  let b = f32((v >> 10u) & 1023u) / 1023.0;
  let c = f32((v >> 20u) & 1023u) / 1023.0;
  if (c >= 0.8 * much) { return bed; }
  let r = min(4.5, 0.25 * half * (0.6 + 0.4 * b));
  let dx = (x - i - 0.5 - 0.3 * (a - 0.5)) * 0.5 * half;
  let dy = (y - j - 0.5 - 0.4 * (b - 0.5)) * half;
  let q = 1.0 - (dx * dx + dy * dy) / (r * r);
  if (q <= 0.0) { return bed; }
  return max(bed, bed + ((0.12 + 0.3 * a) * r - bed) * min(1.0, 1.7 * q));
}
`;

/**
 * WGSL of `sectionsAt`. The including kernel gives `jf(i)`, `eVec(i)`, `eSmooth(a, b, x)` and
 * `eTally(n)` (gpuEdits.ts). `eSections(p, h, at, count)`: `p` in meters from the anchor, `h` and
 * the result over the anchor's ground; the water's level goes to `eWater`, -1e30 where there is none.
 */
export const CHANNEL_SECTION_WGSL = /* wgsl */ `
${THREADS_WGSL}
${ROCKS_WGSL}
var<private> eWater: f32 = -1.0e30;
struct SectionLine { fade: f32, upper: f32, lower: f32, water: f32, belt: f32, past: f32, ridge: f32 };
fn eSectionLine(p: vec3f, r: u32) -> SectionLine {
  let a = eVec(r);
  let u = eVec(r + 3u) - a;
  let q0 = p - a;
  let len2 = dot(u, u);
  var along = 0.0;
  if (len2 > 1e-12) { along = dot(q0, u) / len2; }
  let marks = u32(0.5 * jf(r + 31u));
  if (along < 0.0 && (marks & 1u) != 0u) { return SectionLine(0.0, 0.0, 0.0, -1.0e30, -1.0, 0.0, 0.0); }
  let t = clamp(along, 0.0, 1.0);
  let x = length(q0 - t * u);
  let hw = jf(r + 9u) + (jf(r + 10u) - jf(r + 9u)) * t;
  let bank = jf(r + 15u) + (jf(r + 16u) - jf(r + 15u)) * t;
  let canyon = jf(r + 22u);
  let wide = 1.16 * hw;
  let k = jf(r + 17u) + (jf(r + 18u) - jf(r + 17u)) * t;
  let scroll = eSmooth(${f(S.scroll.bend[0])}, ${f(S.scroll.bend[1])}, abs(k));
  let strip0 = ${f(S.run[2])} * bank + ${f(S.hold[0])} + (${f(S.hold[1])} + ${f(S.scroll.run)} * scroll) * wide;
  let reach = wide + min(${f(S.margin)}, strip0 + 20.0 + min(60.0, jf(r + 21u) * (1.0 - 0.6 * canyon) * 1.5));
  if (x >= reach) { return SectionLine(0.0, 0.0, 0.0, -1.0e30, -1.0, 0.0, 0.0); }
  let left = dot(q0, eVec(r + 6u));
  let turns = jf(r + 19u) + (jf(r + 20u) - jf(r + 19u)) * t;
  let phase = jf(r + 23u);
  let th = ${f(TAU / PATTERN_PERIOD)} * turns;
  let half = hw * (1.0 + ${f(S.edge[0])} * sin(th * ${f(S.edgeCycles[0])} + ${f(TAU)} * phase)
    + ${f(S.edge[1])} * sin(th * ${f(S.edgeCycles[1])} + ${f(TAU * 3.7)} * phase));
  let side = clamp(left / (0.3 * half), -1.0, 1.0);
  let w = jf(r + 11u) + (jf(r + 12u) - jf(r + 11u)) * t;
  let wet = jf(r + 30u) < 0.5;
  var o = SectionLine(1.0 - eSmooth(wide + ${f(S.whole)} * (reach - wide), reach, x), 0.0, 0.0, -1.0e30, -1.0, x - half, 0.0);
  if (x < half) {
    let depth = (jf(r + 13u) + (jf(r + 14u) - jf(r + 13u)) * t) * (1.0 + ${f(S.pool)} * abs(k));
    let xi = side * (x / half);
    var bed = -depth * max(0.0, (1.0 - xi * xi) * (1.0 + ${f(S.skew)} * k * xi));
    let braid = jf(r + 24u);
    if (braid > 0.0) {
      let c = threadDepth(xi, turns, phase);
      let belt = select(jf(r + 25u) * eSmooth(0.0, 1.0, -2.2 * c), -depth * c, c > 0.0);
      bed += (belt - bed) * braid;
      o.belt = x;
    }
    let white = jf(r + 31u) - 2.0 * f32(marks);
    bed = rapidRock(xi, turns, hw, bed, phase, white * (1.0 - braid));
    o.upper = w + bed;
    o.lower = o.upper;
    if (wet) { o.water = w; }
  } else {
    let b = x - half;
    let q = k * side;
    let run = max(0.3, bank) * select(${f(S.run[0])} + ${f(S.run[0] - S.run[2])} * q, ${f(S.run[0])} + ${f(S.run[1] - S.run[0])} * q, q > 0.0);
    let s = min(1.0, b / run);
    let drop = jf(r + 12u) - jf(r + 11u);
    let most = ${f(S.runOnMost)} * bank;
    let runs = (marks & select(4u, 2u, along < t)) != 0u;
    let on = select(select(0.0, clamp(drop * (along - t), -most, most), abs(drop) < ${f(S.runOn)} * sqrt(len2)),
      drop * (along - t), runs);
    let top = w + on + bank * 0.5 * (s + s * s * (3.0 - 2.0 * s));
    let levee = jf(r + 26u) * s * (1.0 - eSmooth(run, run + 30.0 + 1.2 * half, b));
    let inner = select(0.0, scroll * min(1.0, abs(side)), q < 0.0);
    let more = ${f(S.scroll.run)} * inner * half;
    let floor = jf(r + 27u) + (jf(r + 28u) - jf(r + 27u)) * t;
    let fall = abs(drop) / max(1e-6, sqrt(len2));
    let strip = select(1.0, 1.0 - eSmooth(${f(S.wallSlope[0])}, ${f(S.wallSlope[1])}, fall), (marks & 6u) != 0u);
    let ledge = min(floor, 12.0 + 0.6 * half + more) * strip;
    let side1 = (1.0 - strip) * ${f(S.wallSide)} * fall;
    let past = b - run;
    o.ridge = inner * min(${f(S.scroll.height[1])}, ${f(S.scroll.height[0])} * bank)
      * cos(${f(TAU)} * past / max(${f(S.scroll.spacing[1])}, ${f(S.scroll.spacing[0])} * half)
        + 1.3 * sin(th * 5.0 + ${f(TAU * 1.9)} * phase))
      * eSmooth(0.0, 6.0, past)
      * (1.0 - eSmooth(0.75, 1.0, past / max(1.0, min(floor, ${f(S.hold[0])} + ${f(S.hold[1])} * half + more))));
    let wall = jf(r + 29u) + (${f(S.canyonWall)} - jf(r + 29u)) * canyon;
    o.upper = top + levee + 0.25 * s + (wall + side1) * max(0.0, past - ledge);
    o.lower = top + levee - min(0.25, 0.4 * bank) * s - (${f(S.apron)} + side1) * max(0.0, past - (${f(S.hold[0])} + ${f(S.hold[1])} * half + more) * strip);
    if (wet && b < run + 18.0 * strip) { o.water = w; }
    if (jf(r + 24u) > 0.0) { o.belt = -2.0; }
  }
  if (x > 1e-6) {
    o.fade *= 1.0 - eSmooth(${f(S.ends[0])}, ${f(S.ends[1])}, abs(along - t) * sqrt(len2) / x);
  }
  return o;
}
fn eSections(p: vec3f, h: f32, at: u32, count: u32) -> f32 {
  let spheres = at + count * ${CHANNEL_SECTION_WORDS}u;
  var raise = 0.0;
  var v = h;
  var water = -1.0e30;
  var belt = 1.0e30;
  var bed = 0.0;
  var beside = h;
  var edge = 1.0e30;
  var near = false;
  var nearest = 1.0e30;
  var ridge = 0.0;
  for (var s = 0u; s < count; s++) {
    if (s % ${S.run8}u == 0u) {
      let c = spheres + s / ${S.run8}u * ${SECTION_RUN_WORDS}u;
      eTally(1u);
      near = length(p - eVec(c)) < jf(c + 3u);
    }
    if (near) {
      eTally(1u);
      let l = eSectionLine(p, at + s * ${CHANNEL_SECTION_WORDS}u);
      if (l.fade > 1.0e-3) {
        if (l.past < nearest) { nearest = l.past; ridge = l.ridge * l.fade; }
        if (l.past < edge && l.water > -1.0e20) { edge = l.past; water = l.water; }
        if (l.belt >= 0.0) {
          if (l.belt < belt) { belt = l.belt; bed = l.upper; }
        } else {
          raise = max(raise, l.fade * (l.lower - h));
          let cut = h - l.fade * max(0.0, h - l.upper);
          if (l.belt < -1.5) { beside = min(beside, cut); } else { v = min(v, cut); }
        }
      }
    }
  }
  let threads = belt < 1.0e29;
  if (threads) { raise = max(raise, bed - h); }
  v = min(v, select(beside, bed, threads));
  if (raise > 0.0) {
    let g = h + raise;
    v = select(g, min(g, bed), threads);
    for (var s = 0u; s < count; s++) {
      if (s % ${S.run8}u == 0u) {
        let c = spheres + s / ${S.run8}u * ${SECTION_RUN_WORDS}u;
        eTally(1u);
        near = length(p - eVec(c)) < jf(c + 3u);
      }
      if (near) {
        eTally(1u);
        let l = eSectionLine(p, at + s * ${CHANNEL_SECTION_WORDS}u);
        if (l.fade > 1.0e-3 && l.belt < 0.0 && (l.belt > -1.5 || !threads)) { v = min(v, g - l.fade * max(0.0, g - l.upper)); }
      }
    }
  }
  v += ridge;
  if (edge > 0.0 && v < water) { v = water + 0.05 * min(edge, 2.0); }
  eWater = water;
  return v;
}
`;
