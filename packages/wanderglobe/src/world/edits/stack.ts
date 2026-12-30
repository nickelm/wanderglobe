/**
 * The edit stack (P-042, D-491, WP-2.92): every change to the terrain's surface beyond the
 * tile kernel's own synthesis is an **operator** — a footprint given as a signed distance
 * field, a target height, a blend mode and a falloff — and the final ground is the base
 * surface followed by the operators in five fixed **layers**:
 *
 * | layer          | operators today                                   | within the layer          |
 * | -------------- | ------------------------------------------------- | ------------------------- |
 * | 1 landform     | the roads' berms (WP-2.103, `mound`), terraces    | min, max, add             |
 * | 2 formations   | road corridors, the mouths' cones, pads           | painted by priority       |
 * | 3 grading      | the mouths' terraform (D-475)                     | min, max, add             |
 * | 4 holds        | the bores' rock hold (D-476)                      | min, max, add             |
 * | 5 protection   | the carved river channels                         | min toward the base       |
 *
 * **Within a layer the result never depends on the operators' order.** Formations are
 * painted like layers of paint (P-042's continuous blend): by priority, lowest first, each
 * priority's weighted mean target pulling the ground so far in proportion to
 * W = 1 − Π(1 − w), so an operator fading out hands the ground back to what lies beneath it.
 * In the other layers every operator acts on the layer's input, and the layer keeps the
 * deepest cut, the highest raise and the sum of the offsets. Protection is last, so no
 * operator can raise the ground inside a carved channel.
 *
 * **Footprints** (`Footprint`): a spline with a station and an offset (roads, mouths' cones,
 * the bores' lines), a polygon (pads), a disc with an anisotropic radius (the mouths'
 * terraform), a capsule, and the river index's channels. **Targets**: a design profile per
 * spline point (running on at its grade past the ends), a plane with a tilt, an offset, the
 * base itself, and the mouth's cone. **Blends**: `set`, `add`, `max`, `min`, `smax`, `smin`
 * (P-042's polynomial smooth max of radius `k`, between the ground and the target).
 *
 * **A spline's station is continuous** (the medial blend, D-518): where two branches of one
 * spline lie within reach of a point — the inside of a bend, a switchback's two legs — the
 * operator blends their targets over a band about their medial line, by the difference of
 * their signed distances (widened as their targets spread), instead of switching at once to
 * the nearer one. Away from those bands the nearest point decides, as it always did. In the
 * min and max layers a spline (the bores' holds) weighs its nearest point once (D-520).
 *
 * **A road holds its own design** (the beds' hold, D-569, WP-2.93b): within its half-width, beside
 * its spline, a corridor marked `bed` keeps its own design against every other formation's reach —
 * another road's bank, shoulder or falloff, a mouth's cone of a higher priority. Once the
 * formations below `BED.top` are painted, the beds paint over them, by priority as the
 * formations do: each bed's weight β is 1 within the half-width and eases to 0 over `BED.fade` m
 * beyond it and past the spline's free ends (but for a mouth's cone, whose design runs on to the
 * portal's face). Where two beds overlap (a junction, two corridors'
 * legs side by side in plan) the higher priority's design wins, handing over within `BED.fade`
 * m of its edge, and beds of one priority are averaged weighted by β and their nearness to their
 * centerlines, so each holds its own on its centerline (D-570).
 * Where one corridor alone acts the beds change nothing; the pads (`BED.top` and above), the
 * grading, the holds and the protection still follow. Within one corridor the medial blend
 * (D-518) decides between its branches, as before.
 *
 * **No forced fade** (D-519): beside a spline, a bank that has not met the ground so far by
 * the operator's reach keeps its full weight while its target stands more than `CATCH.hi` off
 * that ground, out to the shoulder's `catchExtend` m further (operators.ts: 20 m for a road):
 * the catch line is found per point on the ground the tile draws, and the forced fade is left
 * only past that, where a structure belongs (WP-2.93).
 *
 * **Baked** (D-500): `EditStack` flattens the operators once into fixed records (a header
 * per operator, a segment table for the splines) and lists them per level-6 tile; the tiles,
 * the CPU twin (`evaluate`) and the GPU twin (gpuEdits.ts) read the same records, and nothing
 * at runtime solves, classifies or orders. Only land is edited: a height at or below the sea
 * is returned unchanged.
 */
import * as exact from '../../core/exact';
import {
  childTiles,
  neighborTile,
  tileForDirection,
  tileKey,
  tileKeyString,
  tileSampleDirection,
  TILE_TEXELS,
} from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { channelHold, channelsForTile } from './channels';
import type { ChannelSource } from './channels';
import { sectionsAt, sectionsForTile } from '../water/channelSection';
import type { SectionOut, SectionSource } from '../water/channelSection';
import { localFrame } from './frame';
import { CARVE_WORDS } from './carving';
import {
  organicShoulder,
  sectionLift,
  SECTION_WORDS,
  SHAPE_WORDS,
  shapeRecord,
  undulationAt,
  UNDULATION_PARAMS,
} from './organic';
import type { ShoulderShape } from './organic';
import { terraceHeight } from './terrace';

const NO_SECTIONS: readonly number[] = [];

/** The five layers, in the order the stack applies them. */
export const LAYER = { landform: 1, formation: 2, grading: 3, hold: 4, protection: 5 } as const;
export type Layer = 1 | 2 | 3 | 4 | 5;

/** A footprint: where an operator acts, as a signed distance (m, negative inside). */
export type Footprint =
  /** A polyline of unit directions with a half-width per point: its core is within the half-width. */
  | {
      kind: 'spline';
      points: Float64Array;
      halfWidth: Float64Array;
      /** The station per point (m); the arc length from the first point by default. */
      station?: Float64Array;
      /** Longest chord (m, SPLINE_MAX_SEGMENT by default): longer ones are split. */
      maxSegment?: number;
      /**
       * The carving by the ground per point (carving.ts, CARVE_WORDS each, WP-2.95a): the runs,
       * the rockhead, the berm, the benches and the crest the organic shoulder takes; none keeps
       * the operator's own runs.
       */
      carve?: Float64Array;
      /**
       * The organic road's surface per point (organic.ts, SECTION_WORDS each, WP-2.104a): the
       * crossfall, the crown and the undulation's scale; none keeps the formation level.
       */
      section?: Float64Array;
    }
  /** A polygon in the frame of `center` turned to `heading` (radians clockwise from north): ring
   * of (along, across) pairs in meters, across positive to the right; corners rounded outward. */
  | {
      kind: 'polygon';
      center: Readonly<Vec3d>;
      heading: number;
      ring: Float64Array;
      cornerRadius: number;
    }
  /** A disc of `radius`; with `axis` (a unit tangent at the center), the radius eases to
   * `radiusAlong` on the axis ahead of the center by the square of the angle's cosine. */
  | {
      kind: 'disc';
      center: Readonly<Vec3d>;
      radius: number;
      axis?: Readonly<Vec3d>;
      radiusAlong?: number;
    }
  /** A capsule: the segment a–b (unit directions) grown by `radius`. */
  | { kind: 'capsule'; a: Readonly<Vec3d>; b: Readonly<Vec3d>; radius: number };

/** A target height. */
export type Target =
  /** A design height per spline point, run on at `extend` (m/m outward) past the first and last. */
  | {
      kind: 'profile';
      z: Float64Array;
      extend?: readonly [number, number];
      /** The undulation's waves (organic.ts's UNDULATION_PARAMS values, WP-2.104a). */
      waves?: readonly number[];
    }
  /** A plane through the footprint's center at `z`, rising `tilt` m/m along its frame (along, across). */
  | { kind: 'plane'; z: number; tilt?: readonly [number, number] }
  /** The ground so far, moved by `delta` m. */
  | { kind: 'offset'; delta: number }
  /** The base surface, before every operator (protection). */
  | { kind: 'base' }
  /**
   * The mouth's cone (D-475): `z` over the disc's `flat` radius, rising beyond it at `across`
   * m/m across the axis easing to `along` on it (by the square of the angle's cosine), plus
   * `back` m/m behind the center and `ahead` m/m in front of it along the axis.
   */
  | {
      kind: 'cone';
      z: number;
      flat: number;
      across: number;
      along: number;
      back: number;
      ahead: number;
    }
  /**
   * A berm (WP-2.103, D-720): the ground so far raised by a mound of height `z` per spline point,
   * flat over the spline's half-width and falling at its flanks by the tangent per point carried
   * in the carving's first word, its crest and toe rounded (`moundAt`); a spline in the landform
   * layer, blended by `add`.
   */
  | { kind: 'mound'; z: Float64Array }
  /**
   * Terraces (WP-2.64b, terrace.ts): the low ground so far cut into steps of `step` m from `z0`,
   * each riser over the last `riser` of its step, the treads keeping `keep` of the high band;
   * `stone` marks stone-faced risers (WP-2.64c reads it; the height does not).
   */
  | { kind: 'terrace'; z0: number; step: number; riser: number; stone: boolean; keep: number };

export type Blend = 'set' | 'add' | 'max' | 'min' | 'smax' | 'smin';

/** The weight across the footprint: 1 out to `inner`, 0 from `outer` (signed distance, m). */
export interface Falloff {
  inner: number;
  outer: number;
  /** `smooth` fades by a smoothstep, `smoother` by a smootherstep (pads, C²). */
  curve?: 'smooth' | 'smoother';
}

/** A ramp along a spline's station: 0 before `from`, 1 from `from + length` to `to − length`. */
export interface Ramp {
  from: number;
  to: number;
  length: number;
}

/**
 * A spline's banks beyond its core: the profile's height held between the fill bank below,
 * falling 1 m per `fillRun` m, and the cut bank above, rising 1 m per `cutRun` m.
 */
export interface Shoulder {
  fillRun: number;
  cutRun: number;
  /** How far past the falloff's outer edge a bank that has not met the ground keeps its
   * weight (m, D-519); 0 keeps the falloff as it is. */
  catchExtend?: number;
  /** The fade past the catch line's extension (m). */
  catchFade?: number;
  /** The organic shape (organic.ts, D-492, WP-2.94a): rounded crests and toes, runs varying
   * along the station, a warped outline and a widened edge; none keeps the plain banks. */
  organic?: ShoulderShape;
}

export interface EditOperator {
  layer: Layer;
  /** Within the formations, higher priorities paint over lower ones. */
  priority: number;
  source: {
    kind:
      | 'road'
      | 'mouth'
      | 'gorge'
      | 'pad'
      | 'bench'
      | 'hold'
      | 'terraform'
      | 'nudge'
      | 'wonder'
      | 'berm'
      | 'wall'
      | 'dam'
      | 'terrace'
      | 'settlement'
      | 'site';
    ref: number;
    /** A settlement's operators (`ref` its index), and a host's site's: its own number for each, which with `ref`
     * orders those of one priority (`EditStack.adopt`), so no order of arrival is ever read. */
    part?: number;
  };
  footprint: Footprint;
  target: Target;
  blend: Blend;
  /** The smooth radius of `smax` and `smin` (m). */
  k?: number;
  falloff: Falloff;
  ramp?: Ramp;
  shoulder?: Shoulder;
  /** What the operator lays bare (`cover`): the formation's edge (`edge`), or its weight
   * (`weight`), or a berm's raise (`mound`, WP-2.103: fresh spoil carries no trees). */
  cover?: 'edge' | 'weight' | 'mound';
  /** A formation spline with a profile: its design holds within its half-width over every other
   * formation's reach (the beds' hold, D-569), easing out past its free ends; `runOn`: past its
   * ends too, where its design runs on (a mouth's cone to the portal's face). */
  bed?: boolean | 'runOn';
  /** 0 fresh to 1 old (D-508): what made the shoulder's shape (organic.ts); not in the record. */
  age?: number;
  /** A profile spline's detail retention (`Retention`, P-043, D-535, WP-2.102); none keeps 0. */
  retain?: Retention;
  /** The coarsest tile level that draws it (0 by default, every level the stack edits): what is
   * finer than a level's vertices drops out of its tiles. Point queries always read it. From 8
   * on: the levels drawn from the baked pages have no parent of their own to leave it out of. */
  minLevel?: number;
}

/**
 * Detail retention (P-043's _Detail-preserving strict edits_, D-535, D-546, WP-2.102): a profile
 * spline keeps `κ` of the unedited ground's high band `H` on its target, `h′ = (1 − w) h + w (T + κ H)`,
 * its target's ground read as the ground so far less that `κ H`, so a bank meets the drawn ground
 * at its catch line and `κ = 0` is the edit as before to the bit. `κ` is `surface` on the
 * formation and `bank` beyond its edge (handing over across `DETAIL.edge` m), and fades to 0 at
 * the stations `from` and `to` (the corridor's pinned ends: a portal's cone, an abutment, a
 * junction) over `fade[0]` to `fade[1]` m inward.
 */
export interface Retention {
  surface: number;
  bank: number;
  from: number;
  to: number;
  fade: readonly [number, number];
}

/**
 * The high band the strict edits keep (D-546, D-662): the render detail's octaves weighted by
 * `1 − 2^(−(cutoff / λ)²)` (a Gaussian low-pass's complement, at half power at `cutoff`), one
 * cutoff for every operator; `edge` the hand-over from the surface's `κ` to the bank's (m).
 */
export const DETAIL = { cutoff: 20, edge: 2 };

/** An octave of wavelength `lambda` (m)'s share of the high band at `cutoff` (m). */
export function highBandWeight(lambda: number, cutoff = DETAIL.cutoff): number {
  return 1 - exact.pow(2, -((cutoff / lambda) * (cutoff / lambda)));
}

/**
 * The medial blend (D-518): its band's width is `base + share` × the signed distance (m), widened
 * per candidate by `spread` × its target's distance from the band's mean, at most `spreadMax` m,
 * so two legs far apart in height meet over a wider band and never more steeply than about
 * 3 / `spread` m/m.
 */
export const MEDIAL = {
  base: 1,
  share: 0.25,
  spread: 0.3,
  spreadMax: 20,
  /** How close to a shared vertex a clamped candidate yields to its neighbor (m): this, plus as
   * much as its band was widened by its target's spread, so a far leg hands over gently; for
   * the reference mean, plus `gateShare` × the distance to the vertex. */
  gate: 0.1,
  gateShare: 0.5,
  /** The least weight of a candidate inside the band (keeps the blend's sum positive). */
  floor: 1e-4,
};

/** No forced fade (D-519): a bank keeps its weight while its target stands more than `hi` m off
 * the ground so far, fading from `hi` to `lo`. */
export const CATCH = {
  lo: 0.15,
  hi: 3,
  /** At a free end the hold gives way over the gap it holds (m), at least the fade and at most
   * this, so the bank it drops is never a cliff. */
  endMax: 20,
  /**
   * A free end has its say only where it is the spline's nearest point, or nearly (WP-2.133,
   * D-736): its say eases out as the point's distance from the end (less the half-width there)
   * exceeds its nearest distance from the spline by 0 to this many m. Past a hairpin's end, beside
   * the spline's other leg, the end's chord no longer lets go of a bank that leg still holds;
   * under `endMax` less the widest half-width, so the end's say is gone before its 1 m cutoff.
   */
  endBeside: 10,
};

/**
 * The beds' hold (D-569, D-570): a bed's weight eases from 1 at its half-width to 0 `fade` m
 * beyond it (and `fade` m past a free end); its design is weighted by the weight times
 * (`near` / (`near` + its distance from the centerline))², so on each centerline its own design
 * dominates where beds overlap; the beds paint over the formations below priority `top` (the
 * pads, operators.ts's PAD_PRIORITY, paint over them).
 */
export const BED = { fade: 3, near: 1, top: 16 };

/** Coarsest tile level the stack edits: level-5 vertices are about 380 m apart. */
export const EDIT_MIN_LEVEL = 5;
/** The level of the baked lists (D-500). */
export const STACK_INDEX_LEVEL = 6;
/**
 * The level of the lists a point query reads where a settlement's operators lie (P-065): 390 m
 * across, a few hundred pieces in a dense town where its level-6 tile lists thousands. Elsewhere
 * a point reads its level-6 tile's list.
 */
export const STACK_POINT_LEVEL = 11;
/** Longest spline segment (m): longer ones are split, so a chord sags at most L² / 8R. */
export const SPLINE_MAX_SEGMENT = 500;

/** Codes in the records (the GPU twin reads the same). */
export const FOOTPRINT_CODE = { spline: 0, polygon: 1, disc: 2, capsule: 3 } as const;
export const BLEND_CODE = { set: 0, add: 1, max: 2, min: 3, smax: 4, smin: 5 } as const;
export const TARGET_CODE = {
  profile: 0,
  plane: 1,
  offset: 2,
  base: 3,
  cone: 4,
  mound: 5,
  terrace: 6,
} as const;
export const COVER_CODE = { none: 0, edge: 1, weight: 2, mound: 3 } as const;

/**
 * A berm's shape (WP-2.103, D-720): its crest and toe rounded by P-042's smooth min and max over
 * `round` × its height, so its cross-section is its height times a fixed profile of
 * `sd · tan / height`; its raise lays the ground bare (`cover: 'mound'`) from `bare[0]` to
 * `bare[1]` m, to `bare[2]` at most (under 0.99, so the settle pass never holds it as a formation).
 */
export const BERM_SHAPE = { round: 0.35, bare: [0.3, 1.5, 0.9] as const };

/**
 * A berm's raise (m) at signed distance `sd` from its top's edge (negative on the top), its
 * height `h` and its flanks' tangent `tan` (both twins: gpuEdits.ts's `eMound`).
 */
export function moundAt(h: number, sd: number, tan: number): number {
  if (!(h > 0) || !(tan > 0)) return 0;
  const k = BERM_SHAPE.round * h;
  return smax(0, smin(h, h - sd * tan, k), k);
}

/**
 * The cross-section of a berm of height `h`, top half-width `t` and flanks' tangent `tan` (m²),
 * where `t` is at least `round · h / tan` (the crest's rounding within the top): the top, the two
 * flanks and their roundings in closed form, `2 h t + MOUND_FLANKS · h² / tan`.
 */
export function moundArea(h: number, t: number, tan: number): number {
  return 2 * h * t + (MOUND_FLANKS * h * h) / tan;
}

/**
 * The flanks' share of a berm's section, `2 ∫ (f(y) − [y < 0]) dy` over y = sd·tan/h from
 * −round on, with f = `moundAt(1, y, 1)` (a constant of the shape: the flanks' triangle, 1,
 * less the crest's rounding plus the toe's).
 */
export const MOUND_FLANKS = (() => {
  const c = BERM_SHAPE.round;
  const n = 20000;
  const hi = 1 + 2 * c;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const y = -c + ((i + 0.5) / n) * (hi + c);
    sum += moundAt(1, y, 1) - (y < 0 ? 1 : 0);
  }
  return 2 * sum * ((hi + c) / n);
})();

/**
 * An operator's header (OP_HEAD values): footprint, blend, priority, count (segments or ring
 * corners), falloff inner, outer, curve (0 smooth, 1 smoother), k, target kind, fill run,
 * cut run (0: no shoulder), the catch's outer edge, its fade, the ramp's from, to and length
 * (length 0: none), cover, bed (1: the beds' hold, D-569; 2: run on past the ends), and the
 * shoulder's organic shape (SHAPE_WORDS values, organic.ts's `shapeRecord`: crest, toe, round,
 * run noise, run wavelength, warp, warp wavelength, edge, edge wavelength, three phases, the age's
 * run factor, the plain ends' stations and the fade before a mouth; the run wavelength 0 for
 * none), its detail retention (six values at OP_DETAIL, `retentionAt`) and the coarsest level that
 * draws it (OP_MIN_LEVEL); then OP_PARAMS target values: plane z, tilt along, tilt across / offset delta / cone z,
 * flat, across, along, back, ahead; then, for the footprints other than splines, OP_GEOMETRY
 * values: the center (unit direction), the frame's along and
 * across unit tangents, four shape values (polygon: corner radius; disc: radius, radius
 * along; capsule: length, radius), then the polygon's ring.
 */
export const OP_HEAD = 18 + SHAPE_WORDS + 7;
/** Where an operator's organic shape starts in its record (WP-2.94a). */
export const OP_SHAPE = 18;
/**
 * Where its detail retention starts (WP-2.102, `Retention`): the surface's and the bank's `κ`,
 * the pinned stations from and to, the fade's inner and outer distance (all 0 for none).
 */
export const OP_DETAIL = 18 + SHAPE_WORDS;
/** Where the coarsest tile level that draws it stands (P-065); 0 for every level. */
export const OP_MIN_LEVEL = 18 + SHAPE_WORDS + 6;
export const OP_PARAMS = 6;
export const OP_GEOMETRY = 13;

/**
 * Values per spline segment: a.xyz, b.xyz (unit directions), zA, zB, half-widths at a and b,
 * stations at a and b, the previous segment's and the next one's unit chord directions (0
 * where none), the profile's grades past a (first segment) and past b (last), the operator, two
 * spare values; then the carving at a and at b (CARVE_WORDS each from `SEG_CARVE`, carving.ts;
 * all zero for none, WP-2.95a).
 */
export const SEG_CARVE = 23;
/**
 * Then the organic road's surface (WP-2.104a): the chord's plane's unit normal (a × b, to the
 * left of a → b), and the section at a and at b (SECTION_WORDS each, organic.ts); all zero for
 * none.
 */
export const SEG_SECTION = SEG_CARVE + 2 * CARVE_WORDS;
export const SEG_FIELDS = SEG_SECTION + 3 + 2 * SECTION_WORDS;

function smoothstep(a: number, b: number, x: number): number {
  if (b <= a) return x < a ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function smootherstep(a: number, b: number, x: number): number {
  if (b <= a) return x < a ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** P-042's polynomial smooth max of radius k (k = 0: the max). */
export function smax(a: number, b: number, k: number): number {
  if (k <= 0) return Math.max(a, b);
  const q = Math.max(k - Math.abs(a - b), 0);
  return Math.max(a, b) + (q * q) / (4 * k);
}

export function smin(a: number, b: number, k: number): number {
  return -smax(-a, -b, k);
}

/**
 * The `κ` of the operator at `ops[o]` at signed distance `sd` from its formation's edge and
 * station `s` (`Retention`; both twins: gpuEdits.ts's `eKappa`).
 */
export function retentionAt(ops: ArrayLike<number>, o: number, sd: number, s: number): number {
  const a = o + OP_DETAIL;
  const surface = ops[a]!;
  const bank = ops[a + 1]!;
  if (surface === 0 && bank === 0) return 0;
  const k = surface + (bank - surface) * smoothstep(0, DETAIL.edge, sd);
  const inner = ops[a + 4]!;
  const outer = ops[a + 5]!;
  return k * smoothstep(inner, outer, s - ops[a + 2]!) * smoothstep(inner, outer, ops[a + 3]! - s);
}

/** The ground after one operator of weight `w` and target `t` over `e`. */
export function blendHeight(code: number, e: number, t: number, w: number, k: number): number {
  switch (code) {
    // `add` moves the ground by the target's offset from it, as `set` does, but sums with the
    // other offsets of its layer instead of competing with the cuts and raises.
    case BLEND_CODE.set:
    case BLEND_CODE.add:
      return e + w * (t - e);
    case BLEND_CODE.max:
      return e + w * Math.max(0, t - e);
    case BLEND_CODE.min:
      return e - w * Math.max(0, e - t);
    case BLEND_CODE.smax:
      return e + w * (smax(e, t, k) - e);
    default:
      return e + w * (smin(e, t, k) - e);
  }
}

/** A tile's lists: the pieces (operator records and spline segments) and the channels. */
export interface StackLists {
  /** Piece ids in stack order. */
  pieces: Int32Array;
  /** Protected channel segments (the river index's), listed on first need. */
  channels: () => readonly number[];
  /** The channels' sections that reach the tile (water/channelSection.ts), carved first. */
  sections?: readonly number[];
  /** Layer 0's deformation records and pins that reach the tile (deform.ts), where any does. */
  warps?: Int32Array;
  pins?: Int32Array;
}

/** One operator's evaluation: its target, weight and what it lays bare; for a bed (D-569), the
 * bed's weight and its weight in the beds' mean. */
interface OpOut {
  target: number;
  weight: number;
  cover: number;
  bed: number;
  near: number;
}

const NONE: OpOut = { target: 0, weight: 0, cover: 0, bed: 0, near: 0 };

/** The bounding cap of tile `k` with its border: center and angular radius. */
export function tileCap(k: TileKey): { c: Vec3d; angle: number } {
  const c = tileSampleDirection(k, TILE_TEXELS / 2, TILE_TEXELS / 2);
  let capCos = 1;
  const corner = new Vec3d();
  for (const [sx, sy] of [
    [-2, -2],
    [TILE_TEXELS + 2, -2],
    [-2, TILE_TEXELS + 2],
    [TILE_TEXELS + 2, TILE_TEXELS + 2],
  ] as const) {
    tileSampleDirection(k, sx, sy, corner);
    capCos = Math.min(capCos, c.dot(corner));
  }
  return { c, angle: exact.acos(Math.min(1, capCos)) };
}

/** The (along, across) frame at `center` turned to `heading` (radians clockwise from north). */
export function headingFrame(center: Readonly<Vec3d>, heading: number): { u: Vec3d; v: Vec3d } {
  const { east, north } = localFrame(center);
  const s = exact.sin(heading);
  const k = exact.cos(heading);
  return {
    u: east.clone().scale(s).addScaled(north, k),
    v: east.clone().scale(k).addScaled(north, -s),
  };
}

/**
 * A baked stack, or the part of one that reaches some tiles, as plain data for another thread
 * (`EditStack.bakedFor`): the same records, so it evaluates as the whole stack does on those tiles.
 */
export interface BakedStack {
  ops: Float64Array;
  opAt: Int32Array;
  opLayer: Uint8Array;
  opReach: Float64Array;
  opSource: EditOperator['source'][];
  seg: Float64Array;
  pieceOp: Int32Array;
  pieceSeg: Int32Array;
  pieceCap: Float64Array;
  /** Per level-6 tile (`tileKeyString`), its pieces. */
  index: [string, Int32Array][];
}

/** The word of a spline segment that holds its operator's number. */
const SEG_OP = 20;

/**
 * The operators, baked: fixed records, a segment table and the per-tile lists. `adopt` adds
 * operators later (P-065): the tables grow at their ends, so an operator keeps its number and a
 * piece its id, and the lists of the tiles reached are merged in stack order. The tables are the
 * class's to replace; a reader takes them afresh from the stack.
 */
export class EditStack {
  readonly radius: number;
  /** The operators' records, in stack order (`opAt` gives each one's start). */
  ops: Float64Array;
  opAt: Int32Array;
  opLayer: Uint8Array;
  /** How far beyond its core an operator can act (m): its reach, catch and medial band. */
  opReach: Float64Array;
  opSource: readonly EditOperator['source'][];
  /** Spline segments (SEG_FIELDS each), in stack order. */
  seg: Float64Array;
  /** Per piece: its operator and its segment (−1 for operators other than splines). */
  pieceOp: Int32Array;
  pieceSeg: Int32Array;
  /** Per piece: a bounding cap's center (unit direction) and angular radius. */
  private pieceCap: Float64Array;
  private readonly index = new Map<string, Int32Array>();
  readonly channels: ChannelSource | null;
  /** The planned channels whose sections `carve` draws; null where the world has none. */
  readonly sections: SectionSource | null;
  /** The carving of one candidate (CARVE_WORDS), interpolated along its segment. */
  private readonly carveScratch = new Float64Array(CARVE_WORDS);
  /** The high band of the ground at the point being evaluated (`evaluate`'s `hi`). */
  private hiBand = 0;

  constructor(
    radius: number,
    operators: readonly EditOperator[] | BakedStack,
    channels: ChannelSource | null,
  ) {
    this.radius = radius;
    this.channels = channels;
    this.sections = channels?.source ?? null;
    if ('ops' in operators) {
      this.ops = operators.ops;
      this.opAt = operators.opAt;
      this.opLayer = operators.opLayer;
      this.opReach = operators.opReach;
      this.opSource = operators.opSource;
      this.seg = operators.seg;
      this.pieceOp = operators.pieceOp;
      this.pieceSeg = operators.pieceSeg;
      this.pieceCap = operators.pieceCap;
      for (const [key, list] of operators.index) {
        this.index.set(key, list);
        if (list.some((p) => this.settled(this.pieceOp[p]!))) this.dense.add(key);
      }
      this.leveled = this.opAt.some((o) => this.ops[o + OP_MIN_LEVEL]! > 0);
      return;
    }
    // Stack order: by layer, then priority, the settlements' last by their own numbers, then as
    // given (a stable sort).
    const order = operators
      .map((op, i) => ({ op, i }))
      .sort(
        (a, b) =>
          a.op.layer - b.op.layer ||
          a.op.priority - b.op.priority ||
          compareSources(a.op.source, b.op.source) ||
          a.i - b.i,
      )
      .map((x) => x.op);
    const ops: number[] = [];
    const opAt: number[] = [];
    const layers: number[] = [];
    const reach: number[] = [];
    const seg: number[] = [];
    const pieceOp: number[] = [];
    const pieceSeg: number[] = [];
    const caps: number[] = [];
    order.forEach((op, id) => {
      validateOperator(op);
      opAt.push(ops.length);
      layers.push(op.layer);
      const r = this.record(op, ops, seg, id, pieceOp, pieceSeg, caps);
      reach.push(r);
    });
    this.ops = Float64Array.from(ops);
    this.opAt = Int32Array.from(opAt);
    this.opLayer = Uint8Array.from(layers);
    this.opReach = Float64Array.from(reach);
    this.opSource = order.map((o) => o.source);
    this.seg = Float64Array.from(seg);
    this.pieceOp = Int32Array.from(pieceOp);
    this.pieceSeg = Int32Array.from(pieceSeg);
    this.pieceCap = Float64Array.from(caps);
    this.leveled = operators.some((op) => (op.minLevel ?? 0) > 0);
    this.buildIndex(0);
  }

  /** Whether any operator has a `minLevel`. */
  private leveled = false;
  /** The level-6 tiles whose points read finer lists (`STACK_POINT_LEVEL`), and those lists. */
  private readonly dense = new Set<string>();
  private readonly points = new Map<string, Int32Array>();
  /** The lists without the settlements' pieces, by the list (`baseOf`). */
  private readonly bases = new WeakMap<Int32Array, Int32Array>();

  /**
   * Adds operators to the built stack (P-065): their records at the tables' ends, their pieces
   * merged into the lists of the level-6 tiles they reach. The ground is then what a stack built
   * with all of them gives, bit for bit, whatever the order of the adoptions, as long as each
   * settlement's or site's operator's (`ref`, `part`) is its own: ties of layer and priority are settled by
   * those. Returns the level-6 tiles whose lists changed; every other tile keeps its list.
   */
  adopt(operators: readonly EditOperator[]): TileKey[] {
    if (operators.length === 0) return [];
    for (const op of operators) {
      validateOperator(op);
      if (lateRank(op.source.kind) === 0 || op.source.part === undefined)
        throw new Error('edit stack: only numbered operators of settlements and sites are adopted');
    }
    const order = [...operators].sort(
      (a, b) => a.layer - b.layer || a.priority - b.priority || compareSources(a.source, b.source),
    );
    const op0 = this.opAt.length;
    const word0 = this.ops.length;
    const seg0 = this.seg.length / SEG_FIELDS;
    const piece0 = this.pieceOp.length;
    const ops: number[] = [];
    const opAt: number[] = [];
    const reach: number[] = [];
    const seg: number[] = [];
    const pieceOp: number[] = [];
    const pieceSeg: number[] = [];
    const caps: number[] = [];
    order.forEach((op, i) => {
      opAt.push(word0 + ops.length);
      reach.push(this.record(op, ops, seg, op0 + i, pieceOp, pieceSeg, caps));
    });
    this.ops = grown(this.ops, ops, Float64Array);
    this.opAt = grown(this.opAt, opAt, Int32Array);
    this.opLayer = grown(
      this.opLayer,
      order.map((o) => o.layer),
      Uint8Array,
    );
    this.opReach = grown(this.opReach, reach, Float64Array);
    this.opSource = [...this.opSource, ...order.map((o) => o.source)];
    this.seg = grown(this.seg, seg, Float64Array);
    this.pieceOp = grown(this.pieceOp, pieceOp, Int32Array);
    this.pieceSeg = grown(
      this.pieceSeg,
      pieceSeg.map((s) => (s < 0 ? s : seg0 + s)),
      Int32Array,
    );
    this.pieceCap = grown(this.pieceCap, caps, Float64Array);
    this.leveled ||= operators.some((op) => (op.minLevel ?? 0) > 0);
    this.points.clear();
    this.noteAdoption(op0, piece0);
    return this.buildIndex(piece0);
  }

  /** Whether operator `op` is a settlement's or a site's: the ground those are planned on leaves it out. */
  private settled(op: number): boolean {
    return lateRank(this.opSource[op]!.kind) > 0;
  }

  /** Stack order between two pieces: their operators' order, then along the operator. */
  private readonly comparePieces = (p: number, q: number): number => {
    const a = this.pieceOp[p]!;
    const b = this.pieceOp[q]!;
    if (a === b) return p - q;
    return (
      this.opLayer[a]! - this.opLayer[b]! ||
      this.ops[this.opAt[a]! + 2]! - this.ops[this.opAt[b]! + 2]! ||
      compareSources(this.opSource[a]!, this.opSource[b]!) ||
      a - b
    );
  };

  /** A list without the settlements' and sites' pieces; the list itself where it holds none. */
  baseOf(pieces: Int32Array): Int32Array {
    let base = this.bases.get(pieces);
    if (!base) {
      base = pieces.filter((p) => !this.settled(this.pieceOp[p]!));
      if (base.length === pieces.length) base = pieces;
      this.bases.set(pieces, base);
    }
    return base;
  }

  /**
   * Whether an operator adopted since the stack held `since` of them reaches tile `t` and is drawn
   * at its level (or `level`): a mesh built then is out of date.
   */
  reachedSince(t: TileKey, since: number, level = t.level): boolean {
    if (since >= this.opAt.length) return false;
    const { c, angle } = tileCap(t);
    // By the chord, which is never longer than the arc: a hair more than the lists' own test.
    const meets = (x: number, y: number, z: number, cap: number) => {
      const far = angle + cap;
      return 2 - 2 * (c.x * x + c.y * y + c.z * z) <= far * far;
    };
    for (const a of this.adoptions) {
      if (a.op + a.count <= since || !meets(a.center.x, a.center.y, a.center.z, a.angle)) continue;
      for (let p = a.piece; p < a.piece + a.pieces; p++) {
        const op = this.pieceOp[p]!;
        if (op < since || this.ops[this.opAt[op]! + OP_MIN_LEVEL]! > level) continue;
        const o = 4 * p;
        const cap = this.pieceCap;
        if (meets(cap[o]!, cap[o + 1]!, cap[o + 2]!, cap[o + 3]!)) return true;
      }
    }
    return false;
  }

  /** Every adoption's operators and pieces, and a cap round them all (`reachedSince`). */
  private readonly adoptions: {
    op: number;
    count: number;
    piece: number;
    pieces: number;
    center: Vec3d;
    angle: number;
  }[] = [];

  /** Notes the operators from `op` and the pieces from `piece` on as one adoption. */
  private noteAdoption(op: number, piece: number): void {
    const cap = this.pieceCap;
    const center = new Vec3d();
    for (let o = 4 * piece; o < cap.length; o += 4) {
      center.x += cap[o]!;
      center.y += cap[o + 1]!;
      center.z += cap[o + 2]!;
    }
    center.normalize();
    let angle = 0;
    for (let o = 4 * piece; o < cap.length; o += 4) {
      const dot = center.x * cap[o]! + center.y * cap[o + 1]! + center.z * cap[o + 2]!;
      angle = Math.max(angle, exact.acos(Math.min(1, dot)) + cap[o + 3]!);
    }
    const [count, pieces] = [this.opAt.length - op, this.pieceOp.length - piece];
    this.adoptions.push({ op, count, piece, pieces, center, angle });
  }

  /**
   * The part of the stack that reaches the level-6 tiles `keys`, as plain data of its own: their
   * pieces with the operators and segments they name, renumbered in the stack's order.
   */
  bakedFor(keys: readonly TileKey[]): BakedStack {
    const lists = keys.map((k): [string, Int32Array] => {
      if (k.level !== STACK_INDEX_LEVEL) throw new Error('bakedFor: level-6 tiles only');
      return [tileKeyString(k), this.index.get(tileKeyString(k)) ?? EMPTY];
    });
    const pieces = [...new Set(lists.flatMap(([, l]) => [...l]))].sort(this.comparePieces);
    const pieceNo = new Map(pieces.map((p, i) => [p, i]));
    const ops = [...new Set(pieces.map((p) => this.pieceOp[p]!))];
    const opNo = new Map(ops.map((o, i) => [o, i]));
    const segs = [...new Set(pieces.map((p) => this.pieceSeg[p]!))]
      .filter((s) => s >= 0)
      .sort((a, b) => a - b);
    const segNo = new Map(segs.map((s, i) => [s, i]));
    const words: number[] = [];
    const opAt = ops.map((o) => {
      const at = words.length;
      const end = o + 1 < this.opAt.length ? this.opAt[o + 1]! : this.ops.length;
      for (let i = this.opAt[o]!; i < end; i++) words.push(this.ops[i]!);
      return at;
    });
    const seg = new Float64Array(segs.length * SEG_FIELDS);
    segs.forEach((s, i) => {
      seg.set(this.seg.subarray(s * SEG_FIELDS, (s + 1) * SEG_FIELDS), i * SEG_FIELDS);
      seg[i * SEG_FIELDS + SEG_OP] = opNo.get(this.seg[s * SEG_FIELDS + SEG_OP]!)!;
    });
    const caps = new Float64Array(pieces.length * 4);
    pieces.forEach((p, i) => caps.set(this.pieceCap.subarray(p * 4, p * 4 + 4), i * 4));
    return {
      ops: Float64Array.from(words),
      opAt: Int32Array.from(opAt),
      opLayer: Uint8Array.from(ops, (o) => this.opLayer[o]!),
      opReach: Float64Array.from(ops, (o) => this.opReach[o]!),
      opSource: ops.map((o) => ({ ...this.opSource[o]! })),
      seg,
      pieceOp: Int32Array.from(pieces, (p) => opNo.get(this.pieceOp[p]!)!),
      pieceSeg: Int32Array.from(pieces, (p) => segNo.get(this.pieceSeg[p]!) ?? -1),
      pieceCap: caps,
      index: lists.map(([key, l]) => [key, l.map((p) => pieceNo.get(p)!)]),
    };
  }

  get operatorCount(): number {
    return this.opAt.length;
  }

  get pieceCount(): number {
    return this.pieceOp.length;
  }

  /** Writes operator `op` (number `id`) into the records; returns its reach beyond its core (m). */
  private record(
    op: EditOperator,
    ops: number[],
    seg: number[],
    id: number,
    pieceOp: number[],
    pieceSeg: number[],
    caps: number[],
  ): number {
    const R = this.radius;
    const f = op.footprint;
    const t = op.target;
    const sh = op.shoulder;
    const outer = op.falloff.outer;
    const catchOuter = sh && (sh.catchExtend ?? 0) > 0 ? outer + sh.catchExtend! : outer;
    const catchFade = sh?.catchFade ?? 0;
    const far = Math.max(outer, catchOuter);
    // The medial band can reach a segment this much farther than the nearest one.
    const band = MEDIAL.base + MEDIAL.share * Math.max(0, far) + MEDIAL.spreadMax;
    const head = [
      FOOTPRINT_CODE[f.kind],
      BLEND_CODE[op.blend],
      op.priority,
      f.kind === 'spline' ? f.halfWidth.length - 1 : f.kind === 'polygon' ? f.ring.length / 2 : 0,
      op.falloff.inner,
      outer,
      op.falloff.curve === 'smoother' ? 1 : 0,
      op.k ?? 0,
      TARGET_CODE[t.kind],
      sh?.fillRun ?? 0,
      sh?.cutRun ?? 0,
      catchOuter,
      catchFade,
      op.ramp?.from ?? 0,
      op.ramp?.to ?? 0,
      op.ramp?.length ?? 0,
      COVER_CODE[op.cover ?? 'none'],
      op.bed === 'runOn' ? 2 : op.bed ? 1 : 0,
      ...shapeRecord(sh?.organic),
      ...(op.retain
        ? [
            op.retain.surface,
            op.retain.bank,
            op.retain.from,
            op.retain.to,
            op.retain.fade[0],
            op.retain.fade[1],
          ]
        : [0, 0, 0, 0, 0, 0]),
      op.minLevel ?? 0,
    ];
    const params = [0, 0, 0, 0, 0, 0];
    if (t.kind === 'plane') params.splice(0, 3, t.z, t.tilt?.[0] ?? 0, t.tilt?.[1] ?? 0);
    else if (t.kind === 'offset') params[0] = t.delta;
    else if (t.kind === 'cone')
      params.splice(0, 6, t.z, t.flat, t.across, t.along, t.back, t.ahead);
    else if (t.kind === 'terrace')
      params.splice(0, 5, t.z0, t.step, t.riser, t.stone ? 1 : 0, t.keep);
    else if (t.kind === 'profile' && t.waves)
      params.splice(0, UNDULATION_PARAMS, ...t.waves.slice(0, UNDULATION_PARAMS));
    ops.push(...head, ...params);
    if (f.kind === 'spline') {
      if (t.kind !== 'profile' && t.kind !== 'offset' && t.kind !== 'base' && t.kind !== 'mound')
        throw new Error('edit stack: a spline takes a profile, an offset, the base or a mound');
      return this.recordSpline(f, t, seg, id, pieceOp, pieceSeg, caps, far, band);
    }
    if (t.kind === 'profile' || t.kind === 'mound')
      throw new Error(`edit stack: a ${t.kind} needs a spline`);
    // The frame: the center, the along and across tangents, the shape.
    let center: Vec3d;
    let u: Vec3d;
    let v: Vec3d;
    const shape = [0, 0, 0, 0];
    let bound: number;
    if (f.kind === 'polygon') {
      center = new Vec3d(f.center.x, f.center.y, f.center.z);
      ({ u, v } = headingFrame(center, f.heading));
      shape[0] = f.cornerRadius;
      bound = 0;
      for (let i = 0; i < f.ring.length; i += 2)
        bound = Math.max(bound, exact.hypot(f.ring[i]!, f.ring[i + 1]!));
      bound += f.cornerRadius;
    } else if (f.kind === 'disc') {
      center = new Vec3d(f.center.x, f.center.y, f.center.z);
      if (f.axis) {
        u = new Vec3d(f.axis.x, f.axis.y, f.axis.z);
        v = center.clone().cross(u).normalize();
      } else {
        const fr = localFrame(center);
        u = fr.north;
        v = fr.east;
      }
      shape[0] = f.radius;
      shape[1] = f.radiusAlong ?? f.radius;
      bound = Math.max(shape[0], shape[1]);
    } else {
      center = new Vec3d(f.a.x, f.a.y, f.a.z);
      const b = new Vec3d(f.b.x, f.b.y, f.b.z);
      const len = center.distanceTo(b) * R;
      u = b.clone().sub(center);
      // The capsule's axis in the tangent plane at a.
      u.addScaled(center, -u.dot(center));
      if (u.lengthSq() < 1e-30) u = localFrame(center).north;
      u.normalize();
      v = center.clone().cross(u).normalize();
      shape[0] = len;
      shape[1] = f.radius;
      bound = len + f.radius;
    }
    ops.push(center.x, center.y, center.z, u.x, u.y, u.z, v.x, v.y, v.z, ...shape);
    if (f.kind === 'polygon') ops.push(...f.ring);
    pieceOp.push(id);
    pieceSeg.push(-1);
    const c =
      f.kind === 'capsule'
        ? center
            .clone()
            .add(new Vec3d(f.b.x, f.b.y, f.b.z))
            .normalize()
        : center;
    const capR = f.kind === 'capsule' ? bound / 2 + f.radius : bound;
    caps.push(c.x, c.y, c.z, (capR + far) / R);
    return bound + far;
  }

  private recordSpline(
    f: Extract<Footprint, { kind: 'spline' }>,
    t: Extract<Target, { kind: 'profile' | 'offset' | 'base' | 'mound' }>,
    seg: number[],
    id: number,
    pieceOp: number[],
    pieceSeg: number[],
    caps: number[],
    far: number,
    band: number,
  ): number {
    const R = this.radius;
    const n = f.halfWidth.length;
    if (f.points.length !== n * 3 || n < 2) throw new Error(`edit stack: a spline of ${n} points`);
    const perPoint = t.kind === 'profile' || t.kind === 'mound' ? t.z : null;
    if (perPoint && perPoint.length !== n) throw new Error(`edit stack: a ${t.kind} per point`);
    if (f.carve && f.carve.length !== n * CARVE_WORDS)
      throw new Error('edit stack: a carving per point');
    if (f.section && f.section.length !== n * SECTION_WORDS)
      throw new Error('edit stack: a section per point');
    // Split long chords (they sag L² / 8R under the sphere), interpolating every value.
    const pts: Vec3d[] = [];
    const z: number[] = [];
    const hw: number[] = [];
    const st: number[] = [];
    const cv: number[][] = [];
    const sc: number[][] = [];
    const sectionAt = (i: number, q: number): number[] => {
      const out = new Array<number>(SECTION_WORDS).fill(0);
      if (!f.section) return out;
      for (let w = 0; w < SECTION_WORDS; w++) {
        const c1 = f.section[i * SECTION_WORDS + w]!;
        const c0 = i > 0 ? f.section[(i - 1) * SECTION_WORDS + w]! : c1;
        out[w] = c0 + (c1 - c0) * q;
      }
      return out;
    };
    const carveAt = (i: number, q: number): number[] => {
      const out = new Array<number>(CARVE_WORDS).fill(0);
      if (!f.carve) return out;
      for (let w = 0; w < CARVE_WORDS; w++) {
        const c1 = f.carve[i * CARVE_WORDS + w]!;
        const c0 = i > 0 ? f.carve[(i - 1) * CARVE_WORDS + w]! : c1;
        out[w] = c0 + (c1 - c0) * q;
      }
      return out;
    };
    const a = new Vec3d();
    const b = new Vec3d();
    let s = 0;
    for (let i = 0; i < n; i++) {
      b.set(f.points[i * 3]!, f.points[i * 3 + 1]!, f.points[i * 3 + 2]!);
      const zi = perPoint ? perPoint[i]! : 0;
      if (i > 0) {
        const len = a.distanceTo(b) * R;
        const parts = Math.ceil(len / (f.maxSegment ?? SPLINE_MAX_SEGMENT));
        const z0 = perPoint ? perPoint[i - 1]! : 0;
        const s0 = f.station ? f.station[i - 1]! : s;
        const s1 = f.station ? f.station[i]! : s + len;
        for (let k = 1; k < parts; k++) {
          const q = k / parts;
          pts.push(
            new Vec3d(
              a.x + (b.x - a.x) * q,
              a.y + (b.y - a.y) * q,
              a.z + (b.z - a.z) * q,
            ).normalize(),
          );
          z.push(z0 + (zi - z0) * q);
          hw.push(f.halfWidth[i - 1]! + (f.halfWidth[i]! - f.halfWidth[i - 1]!) * q);
          st.push(s0 + (s1 - s0) * q);
          cv.push(carveAt(i, q));
          sc.push(sectionAt(i, q));
        }
        s += len;
      }
      pts.push(b.clone());
      z.push(zi);
      hw.push(f.halfWidth[i]!);
      st.push(f.station ? f.station[i]! : s);
      cv.push(carveAt(i, 1));
      sc.push(sectionAt(i, 1));
      a.copy(b);
    }
    const m = pts.length - 1;
    const dirs: Vec3d[] = [];
    for (let i = 0; i < m; i++) dirs.push(pts[i + 1]!.clone().sub(pts[i]!).normalize());
    const ext = t.kind === 'profile' ? (t.extend ?? [0, 0]) : [0, 0];
    let widest = 0;
    for (const w of hw) widest = Math.max(widest, w);
    const reach = widest + far + band;
    for (let i = 0; i < m; i++) {
      const p = pts[i]!;
      const q = pts[i + 1]!;
      const prev = i > 0 ? dirs[i - 1]! : null;
      const next = i + 1 < m ? dirs[i + 1]! : null;
      pieceOp.push(id);
      pieceSeg.push(seg.length / SEG_FIELDS);
      // The chord's plane's normal, for the section's offset across (none without a section).
      const nrm = f.section ? p.clone().cross(q).normalize() : null;
      seg.push(
        p.x,
        p.y,
        p.z,
        q.x,
        q.y,
        q.z,
        z[i]!,
        z[i + 1]!,
        hw[i]!,
        hw[i + 1]!,
        st[i]!,
        st[i + 1]!,
        prev?.x ?? 0,
        prev?.y ?? 0,
        prev?.z ?? 0,
        next?.x ?? 0,
        next?.y ?? 0,
        next?.z ?? 0,
        i === 0 ? ext[0]! : 0,
        i === m - 1 ? ext[1]! : 0,
        id,
        0,
        0,
        ...cv[i]!,
        ...cv[i + 1]!,
        nrm?.x ?? 0,
        nrm?.y ?? 0,
        nrm?.z ?? 0,
        ...sc[i]!,
        ...sc[i + 1]!,
      );
      const c = p.clone().add(q).normalize();
      const half = (p.distanceTo(q) * R) / 2;
      caps.push(c.x, c.y, c.z, (half + reach) / R);
    }
    return reach;
  }

  /**
   * The per-tile lists at STACK_INDEX_LEVEL: every piece whose cap meets a tile's cap, for the
   * pieces from `from` on, merged into the lists at hand. Returns the tiles reached.
   */
  private buildIndex(from: number): TileKey[] {
    const n = this.pieceOp.length;
    const lists = new Map<string, { tile: TileKey; list: number[] }>();
    const capOf = new Map<string, { c: Vec3d; angle: number }>();
    const d = new Vec3d();
    const L = STACK_INDEX_LEVEL;
    for (let p = from; p < n; p++) {
      d.set(this.pieceCap[p * 4]!, this.pieceCap[p * 4 + 1]!, this.pieceCap[p * 4 + 2]!);
      const angle = this.pieceCap[p * 4 + 3]!;
      const home = tileForDirection(d, L);
      // A piece reaches at most a few hundred meters; a level-6 tile is about 12 km.
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const k = dx === 0 && dy === 0 ? home : neighborTile(home, dx, dy);
          const key = tileKeyString(k);
          let cap = capOf.get(key);
          if (!cap) capOf.set(key, (cap = tileCap(k)));
          const between = exact.acos(Math.min(1, cap.c.dot(d)));
          if (between > cap.angle + angle) continue;
          let entry = lists.get(key);
          if (!entry) lists.set(key, (entry = { tile: k, list: [] }));
          if (entry.list[entry.list.length - 1] !== p) entry.list.push(p);
        }
    }
    for (const [key, { list }] of lists) {
      const old = this.index.get(key);
      // The new pieces are in stack order among themselves: one merge with the old list.
      this.index.set(key, old ? merged(old, list, this.comparePieces) : Int32Array.from(list));
      if (list.some((p) => this.settled(this.pieceOp[p]!))) this.dense.add(key);
    }
    return [...lists.values()].map((e) => e.tile);
  }

  /** The pieces that reach tile `t` (any level from EDIT_MIN_LEVEL) and that its level draws, in
   * stack order. */
  piecesForTile(t: TileKey): Int32Array {
    if (this.pieceOp.length === 0 || t.level < EDIT_MIN_LEVEL) return EMPTY;
    if (t.level < STACK_INDEX_LEVEL) {
      // The union of the level-6 lists under the tile.
      const seen = new Set<number>();
      const under = (k: TileKey): void => {
        if (k.level === STACK_INDEX_LEVEL) {
          for (const p of this.index.get(tileKeyString(k)) ?? EMPTY) seen.add(p);
        } else for (const c of childTiles(k)) under(c);
      };
      under(t);
      return this.drawnAt(
        t.level,
        this.filterByCap(Int32Array.from([...seen].sort(this.comparePieces)), t),
      );
    }
    const shift = t.level - STACK_INDEX_LEVEL;
    const anc = tileKey(t.face, STACK_INDEX_LEVEL, t.x >> shift, t.y >> shift);
    const list = this.index.get(tileKeyString(anc)) ?? EMPTY;
    return this.drawnAt(t.level, shift === 0 ? list : this.filterByCap(list, t));
  }

  /** The pieces of a list whose operators level `level` draws (`EditOperator.minLevel`). */
  drawnAt(level: number, list: Int32Array): Int32Array {
    if (!this.leveled) return list;
    const out = list.filter((p) => this.ops[this.opAt[this.pieceOp[p]!]! + OP_MIN_LEVEL]! <= level);
    return out.length === list.length ? list : out;
  }

  /** The tile whose lists a point query reads: its level-6 tile, or a finer one in a settlement. */
  tileAt(dir: Readonly<Vec3d>): TileKey {
    const t = tileForDirection(dir, STACK_INDEX_LEVEL);
    return this.dense.has(tileKeyString(t)) ? tileForDirection(dir, STACK_POINT_LEVEL) : t;
  }

  /** The pieces of a point's tile (`tileAt`), what a point query evaluates: of every level. */
  piecesAt(dir: Readonly<Vec3d>): Int32Array {
    if (this.pieceOp.length === 0) return EMPTY;
    const home = tileKeyString(tileForDirection(dir, STACK_INDEX_LEVEL));
    const list = this.index.get(home) ?? EMPTY;
    if (!this.dense.has(home)) return list;
    const t = tileForDirection(dir, STACK_POINT_LEVEL);
    const key = tileKeyString(t);
    let near = this.points.get(key);
    if (!near) {
      if (this.points.size >= 4096) this.points.clear();
      // An array of its own: readers keep what they find for a tile by its list.
      near = this.filterByCap(list, t);
      this.points.set(key, (near = near === list ? list.slice() : near));
    }
    return near;
  }

  private filterByCap(list: Int32Array, t: TileKey): Int32Array {
    if (list.length === 0) return list;
    const { c, angle } = tileCap(t);
    const out: number[] = [];
    for (const p of list) {
      const o = p * 4;
      const dot =
        c.x * this.pieceCap[o]! + c.y * this.pieceCap[o + 1]! + c.z * this.pieceCap[o + 2]!;
      if (exact.acos(Math.min(1, dot)) <= angle + this.pieceCap[o + 3]!) out.push(p);
    }
    return out.length === list.length ? list : Int32Array.from(out);
  }

  /** The channels' sections that reach tile `t`, for `carve`; none without planned channels. */
  sectionsFor(t: TileKey): readonly number[] {
    return this.sections ? sectionsForTile(this.sections, t, this.radius) : NO_SECTIONS;
  }

  /**
   * The ground the layers start from: the unedited height `h` at `dir` with the bed and the banks
   * of the channels `ids` (`sectionsFor`). `water` is then the river's level there, −Infinity
   * where no channel holds water.
   */
  carve(ids: readonly number[], dir: Readonly<Vec3d>, h: number): number {
    if (ids.length === 0 || !this.sections) {
      this.water = -Infinity;
      return h;
    }
    const out = sectionsAt(this.sections, ids, dir, h, this.radius, this.carved);
    this.water = out.water;
    return out.h;
  }

  /** The river's level (m) at the last point `carve` was asked at. */
  water = -Infinity;
  private readonly carved: SectionOut = { h: 0, water: -Infinity };

  /** The protected channel segments near tile `t`, listed on first need. */
  channelLister(t: TileKey): () => readonly number[] {
    const src = this.channels;
    if (!src) return () => [];
    let ids: number[] | null = null;
    return () => (ids ??= channelsForTile(src, t, this.radius));
  }

  /**
   * The edited height at `dir` over the base height `h`, from the pieces `pieces` (in stack
   * order) and the protected channel segments `channels` lists; `hi` is the high band of `h` at
   * `DETAIL.cutoff` (the render detail's share, tileSurface.ts's `renderDetailBands`), which the
   * profile splines keep `κ` of (`Retention`); 0 where the ground carries none (the height
   * service's grid).
   */
  evaluate(
    pieces: Int32Array,
    channels: () => readonly number[],
    dir: Readonly<Vec3d>,
    h: number,
    hi = 0,
  ): number {
    if (h <= 0) return h;
    this.hiBand = hi;
    let e = h;
    let i = 0;
    const n = pieces.length;
    while (i < n) {
      const layer = this.opLayer[this.pieceOp[pieces[i]!]!]!;
      let j = i;
      while (j < n && this.opLayer[this.pieceOp[pieces[j]!]!] === layer) j++;
      e =
        layer === LAYER.formation
          ? this.paint(pieces, i, j, dir, e, h)
          : this.minMax(pieces, i, j, dir, e, h);
      i = j;
    }
    if (e > h && this.channels) {
      const ids = channels();
      if (ids.length > 0) {
        const hold = channelHold(this.channels.segments, ids, dir, this.radius);
        if (hold > 0) e -= hold * (e - h);
      }
    }
    return e;
  }

  /** How much of the ground at `dir` is bare formation: 1 on a pad or a road's bed. */
  cover(pieces: Int32Array, dir: Readonly<Vec3d>): number {
    this.hiBand = 0;
    let c = 0;
    for (let i = 0; i < pieces.length;) {
      const op = this.pieceOp[pieces[i]!]!;
      let j = i;
      while (j < pieces.length && this.pieceOp[pieces[j]!] === op) j++;
      if (this.ops[this.opAt[op]! + 16]! !== COVER_CODE.none) {
        const out = this.op(op, pieces, i, j, dir, 0, 0);
        c = Math.max(c, out.cover);
        if (c >= 1) return c;
      }
      i = j;
    }
    return c;
  }

  /**
   * Layer 2: painted by priority, each priority's mean over the ground so far by W; then, before
   * the first priority from `BED.top` on (or at the end), the beds (D-569, D-570), painted the
   * same way over that ground: by priority, each priority's designs averaged by bed and nearness
   * and laid on by 1 − Π(1 − β). The beds' paint is kept as one affine map while the formations
   * are painted, so the walk stays one pass.
   */
  private paint(
    pieces: Int32Array,
    i0: number,
    i1: number,
    dir: Readonly<Vec3d>,
    e: number,
    base: number,
  ): number {
    let num = 0;
    let den = 0;
    let keep = 1;
    let prio = NaN;
    let start = e;
    // The beds of the priority at hand (their weighted designs, their weights, Π(1 − β)), and
    // the beds painted so far as the map e ↦ bedA · e + bedC.
    let bedNum = 0;
    let bedDen = 0;
    let bedKeep = 1;
    let bedA = 1;
    let bedC = 0;
    let held = false;
    for (let i = i0; i < i1;) {
      const op = this.pieceOp[pieces[i]!]!;
      let j = i;
      while (j < i1 && this.pieceOp[pieces[j]!] === op) j++;
      const o = this.opAt[op]!;
      const p = this.ops[o + 2]!;
      if (p !== prio) {
        if (den > 0) e += (1 - keep) * (num / den - e);
        num = 0;
        den = 0;
        keep = 1;
        if (bedDen > 0) {
          bedC = bedKeep * bedC + (1 - bedKeep) * (bedNum / bedDen);
          bedA *= bedKeep;
        }
        bedNum = 0;
        bedDen = 0;
        bedKeep = 1;
        prio = p;
        if (!held && p >= BED.top) {
          if (bedA < 1) e = bedA * e + bedC;
          held = true;
        }
        start = e;
      }
      const out = this.op(op, pieces, i, j, dir, start, base);
      if (out.weight > 0) {
        // Every blend paints the height it would leave at full weight.
        const goal = blendHeight(this.ops[o + 1]!, start, out.target, 1, this.ops[o + 7]!);
        num += out.weight * goal;
        den += out.weight;
        keep *= 1 - out.weight;
      }
      if (out.bed > 0) {
        bedNum += out.near * out.target;
        bedDen += out.near;
        bedKeep *= 1 - out.bed;
      }
      i = j;
    }
    if (den > 0) e += (1 - keep) * (num / den - e);
    if (bedDen > 0) {
      bedC = bedKeep * bedC + (1 - bedKeep) * (bedNum / bedDen);
      bedA *= bedKeep;
    }
    if (!held && bedA < 1) e = bedA * e + bedC;
    return e;
  }

  /** Layers 1, 3 and 4: each operator on the layer's input; the deepest cut, the highest raise, the sum of the offsets. */
  private minMax(
    pieces: Int32Array,
    i0: number,
    i1: number,
    dir: Readonly<Vec3d>,
    e: number,
    base: number,
  ): number {
    let lo = 0;
    let hi = 0;
    let add = 0;
    for (let i = i0; i < i1;) {
      const op = this.pieceOp[pieces[i]!]!;
      let j = i;
      while (j < i1 && this.pieceOp[pieces[j]!] === op) j++;
      const o = this.opAt[op]!;
      const code = this.ops[o + 1]!;
      const out = this.op(op, pieces, i, j, dir, e, base);
      if (out.weight > 0) {
        const r = blendHeight(code, e, out.target, out.weight, this.ops[o + 7]!) - e;
        if (code === BLEND_CODE.add) add += r;
        else if (r < 0) lo = Math.min(lo, r);
        else hi = Math.max(hi, r);
      }
      i = j;
    }
    return e + lo + hi + add;
  }

  /** Operator `op` at `dir` over its pieces i0..i1 of `pieces`, the ground so far `e`. */
  private op(
    op: number,
    pieces: Int32Array,
    i0: number,
    i1: number,
    dir: Readonly<Vec3d>,
    e: number,
    base: number,
  ): OpOut {
    const o = this.opAt[op]!;
    const fp = this.ops[o]!;
    return fp === FOOTPRINT_CODE.spline
      ? this.spline(o, pieces, i0, i1, dir, e, base)
      : this.shape(o, dir, e, base);
  }

  /** A spline operator: the medial blend of its branches (D-518), its shoulder, its catch. */
  private spline(
    o: number,
    pieces: Int32Array,
    i0: number,
    i1: number,
    dir: Readonly<Vec3d>,
    e: number,
    base: number,
  ): OpOut {
    const R = this.radius;
    const ops = this.ops;
    const seg = this.seg;
    // Pass 1: the nearest signed distance.
    let sdMin = Infinity;
    for (let i = i0; i < i1; i++) {
      const sd = segmentSd(seg, this.pieceSeg[pieces[i]!]!, dir, R);
      if (sd < sdMin) sdMin = sd;
    }
    const outer = ops[o + 5]!;
    const catchOuter = ops[o + 11]!;
    if (!(sdMin < Math.max(outer, catchOuter))) return NONE;
    const band = MEDIAL.base + MEDIAL.share * Math.max(0, sdMin);
    const tk = ops[o + 8]!;
    const fill = ops[o + 9]!;
    const cut = ops[o + 10]!;
    const organic = ops[o + OP_SHAPE + 4]! > 0;
    const carve = this.carveScratch;
    const hiBand = this.hiBand;
    // `lift`: the organic road's surface (WP-2.104a), the design lifted by the undulation and the
    // section at the offset across, the banks starting from the lifted edge. The medial blend's
    // mean (pass 2) reads the candidates without it: it only widens their bands, and the lift is
    // a few decimeters (WP-2.104a's cost, D-726).
    const targetOf = (gIn: Near, lift: boolean): number => {
      if (tk === TARGET_CODE.profile) {
        const dz = lift ? sectionLiftAt(ops, o, seg, gIn, dir, R) : 0;
        const g = dz === 0 ? gIn : { ...gIn, z: gIn.z + dz };
        // Detail retention (WP-2.102): the target over the ground so far less the detail it
        // keeps, k = κ H, and k on top; k = 0 leaves the arithmetic as it was.
        const k = hiBand !== 0 ? retentionAt(ops, o, g.sd, g.s) * hiBand : 0;
        const eg = e - k;
        if (g.sd > 0 && fill > 0) {
          if (organic) {
            // The carving by the ground (WP-2.95a), interpolated along the segment.
            const c = g.o + SEG_CARVE;
            const carved = seg[c]! > 0;
            if (carved)
              for (let w = 0; w < CARVE_WORDS; w++)
                carve[w] = seg[c + w]! + (seg[c + CARVE_WORDS + w]! - seg[c + w]!) * g.t;
            return (
              organicShoulder(
                ops,
                o + OP_SHAPE,
                fill,
                cut,
                g.sd,
                g.s,
                g.z,
                eg,
                carved ? carve : null,
              ) + k
            );
          }
          return Math.min(Math.max(eg, g.z - g.sd / fill), g.z + g.sd / cut) + k;
        }
        return g.z + k;
      }
      if (tk === TARGET_CODE.mound) {
        // A berm (WP-2.103): its flanks' tangent in the carving's first word.
        const c = gIn.o + SEG_CARVE;
        const tan = seg[c]! + (seg[c + CARVE_WORDS]! - seg[c]!) * gIn.t;
        return e + moundAt(gIn.z, gIn.sd, tan);
      }
      return tk === TARGET_CODE.offset ? e + ops[o + OP_HEAD]! : base;
    };
    // Pass 2: the mean target of the candidates within the widest band, weighted by their
    // distance and their gate: a reference that moves slowly, so the bands it widens do too.
    const wide = band + MEDIAL.spreadMax;
    let w0 = 0;
    let t0 = 0;
    for (let i = i0; i < i1; i++) {
      const s = this.pieceSeg[pieces[i]!]!;
      if (segmentSd(seg, s, dir, R) >= sdMin + wide) continue;
      const g = splineNear(seg, s, dir, R);
      if (g.sd >= sdMin + wide) continue;
      const w =
        (1 - smoothstep(0, 1, (g.sd - sdMin) / wide)) *
        Math.max(MEDIAL.floor, gate(seg, s, dir, R, g, -1));
      if (w <= 0) continue;
      w0 += w;
      t0 += w * targetOf(g, false);
    }
    if (!(w0 > 0)) return NONE;
    t0 /= w0;
    // Pass 3: each candidate's band widened by its target's distance from that mean.
    let sw = 0;
    let st = 0;
    let ss = 0;
    let shw = 0;
    let sb = 0;
    const bedCode = ops[o + 17]!;
    const bed = bedCode > 0;
    for (let i = i0; i < i1; i++) {
      const s = this.pieceSeg[pieces[i]!]!;
      if (segmentSd(seg, s, dir, R) >= sdMin + band + MEDIAL.spreadMax) continue;
      const g = splineNear(seg, s, dir, R);
      const t = targetOf(g, true);
      const own = band + Math.min(MEDIAL.spread * Math.abs(t - t0), MEDIAL.spreadMax);
      if (g.sd >= sdMin + own) continue;
      const w =
        (1 - smoothstep(0, 1, (g.sd - sdMin) / own)) *
        Math.max(MEDIAL.floor, gate(seg, s, dir, R, g, own - band));
      if (w <= 0) continue;
      sw += w;
      st += w * t;
      ss += w * g.s;
      shw += w * g.hw;
      if (bed) sb += w * (bedCode > 1 ? 1 : beside(seg, s, g));
    }
    if (!(sw > 0)) return NONE;
    const target = st / sw;
    let weight = falloff(ops, o, sdMin);
    // No forced fade (D-519): a bank still off the ground so far (its target more than
    // CATCH.lo to CATCH.hi m from it) keeps its weight to the catch's edge, beside the spline
    // only: past its own ends the road goes on as something else (a bore, a bridge, another
    // corridor), and the hold fades over the catch's fade there. The hold's share of the move is
    // held · (target − ground), which grows from 0 as the gap does, so it never steps.
    if (catchOuter > outer && tk === TARGET_CODE.profile && fill > 0 && sdMin > 0) {
      const catchFade = ops[o + 12]!;
      // The gap the hold keeps; the bank it lets go at the catch's edge or a free end eases out
      // over as many m (at least the fade, at most CATCH.endMax), so it is never a cliff (WP-2.133:
      // at the catch's edge as at the ends, where a fill never meets a hillside steeper than it).
      const gap = Math.abs(target - e);
      const run = Math.max(catchFade, Math.min(CATCH.endMax, gap));
      const held =
        smoothstep(CATCH.lo, CATCH.hi, gap) *
        (1 - smoothstep(catchOuter - run, catchOuter, sdMin)) *
        this.endHold(seg, pieces, i0, i1, dir, catchFade, run, Math.max(outer, catchOuter), sdMin);
      weight = Math.max(weight, held);
    }
    const rampLen = ops[o + 15]!;
    if (rampLen > 0) {
      const s = ss / sw;
      weight *= smoothstep(0, rampLen, s - ops[o + 13]!) * smoothstep(0, rampLen, ops[o + 14]! - s);
    }
    let cover = 0;
    const cc = ops[o + 16]!;
    if (cc === COVER_CODE.edge) {
      const hw = shw / sw;
      cover = 1 - smoothstep(0, Math.max(2, 0.5 * hw), sdMin);
    } else if (cc === COVER_CODE.weight) cover = weight;
    else if (cc === COVER_CODE.mound)
      cover =
        weight *
        BERM_SHAPE.bare[2] *
        smoothstep(BERM_SHAPE.bare[0], BERM_SHAPE.bare[1], target - e);
    if (!bed) return { target, weight, cover, bed: 0, near: 0 };
    // The beds' hold (D-569): within the half-width beside the spline, easing out over BED.fade.
    const b = weight * (1 - smoothstep(0, BED.fade, sdMin)) * (sb / sw);
    if (!(b > 0)) return { target, weight, cover, bed: 0, near: 0 };
    const q = BED.near / (BED.near + Math.max(0, sdMin + shw / sw));
    return { target, weight, cover, bed: b, near: b * q * q };
  }

  /**
   * How much of a catch's hold is left at `dir` by the spline's free ends (D-519): 0 more than
   * `fade` m past either end along its chord, easing in over `run` m back from there (the gap the
   * hold keeps, so the bank it lets go is never a cliff); the end counts only within `far` +
   * `CATCH.endMax` m (and a meter) of its point, so an end out of reach, which another tile may
   * not list, has no say, and only where it is the spline's nearest point, or nearly (`sdMin`, the
   * point's nearest signed distance; `CATCH.endBeside`, WP-2.133).
   */
  private endHold(
    seg: Float64Array,
    pieces: Int32Array,
    i0: number,
    i1: number,
    dir: Readonly<Vec3d>,
    fade: number,
    run: number,
    far: number,
    sdMin: number,
  ): number {
    const R = this.radius;
    let hold = 1;
    for (let i = i0; i < i1; i++) {
      const o = this.pieceSeg[pieces[i]!]! * SEG_FIELDS;
      const free0 = seg[o + 12] === 0 && seg[o + 13] === 0 && seg[o + 14] === 0;
      const free1 = seg[o + 15] === 0 && seg[o + 16] === 0 && seg[o + 17] === 0;
      if (!free0 && !free1) continue;
      const ux = seg[o + 3]! - seg[o]!;
      const uy = seg[o + 4]! - seg[o + 1]!;
      const uz = seg[o + 5]! - seg[o + 2]!;
      const len = exact.hypot(ux, uy, uz);
      if (!(len > 0)) continue;
      for (const [free, at, sign, hw] of [
        [free0, 0, -1, 8],
        [free1, 3, 1, 9],
      ] as const) {
        if (!free) continue;
        const px = dir.x - seg[o + at]!;
        const py = dir.y - seg[o + at + 1]!;
        const pz = dir.z - seg[o + at + 2]!;
        const over = ((sign * (px * ux + py * uy + pz * uz)) / len) * R;
        const dist = exact.hypot(px, py, pz) * R;
        hold *=
          1 -
          smoothstep(fade - run, fade, over) *
            (1 - smoothstep(far + CATCH.endMax, far + CATCH.endMax + 1, dist)) *
            (1 - smoothstep(0, CATCH.endBeside, dist - seg[o + hw]! - sdMin));
      }
    }
    return hold;
  }

  /** A polygon, disc or capsule operator. */
  private shape(o: number, dir: Readonly<Vec3d>, e: number, base: number): OpOut {
    const R = this.radius;
    const ops = this.ops;
    const g = o + OP_HEAD + OP_PARAMS;
    const dx = dir.x - ops[g]!;
    const dy = dir.y - ops[g + 1]!;
    const dz = dir.z - ops[g + 2]!;
    const x = (dx * ops[g + 3]! + dy * ops[g + 4]! + dz * ops[g + 5]!) * R;
    const y = (dx * ops[g + 6]! + dy * ops[g + 7]! + dz * ops[g + 8]!) * R;
    const fp = ops[o]!;
    let sd: number;
    let r = 0;
    let keep = 0;
    if (fp === FOOTPRINT_CODE.polygon) {
      sd = polygonDistance(ops, g + OP_GEOMETRY, ops[o + 3]!, x, y) - ops[g + 9]!;
    } else if (fp === FOOTPRINT_CODE.disc) {
      r = exact.hypot(x, y);
      const bore = r > 1e-9 ? Math.max(0, x / r) : 0;
      keep = bore * bore;
      sd = r - (ops[g + 9]! + (ops[g + 10]! - ops[g + 9]!) * keep);
    } else {
      const len = ops[g + 9]!;
      const t = Math.min(len, Math.max(0, x));
      sd = exact.hypot(x - t, y) - ops[g + 10]!;
    }
    const weight = falloff(ops, o, sd);
    if (weight <= 0) return NONE;
    const p = o + OP_HEAD;
    let target: number;
    switch (ops[o + 8]!) {
      case TARGET_CODE.plane:
        target = ops[p]! + ops[p + 1]! * x + ops[p + 2]! * y;
        break;
      case TARGET_CODE.offset:
        target = e + ops[p]!;
        break;
      case TARGET_CODE.base:
        target = base;
        break;
      case TARGET_CODE.terrace:
        target = terraceHeight(e, this.hiBand, ops[p]!, ops[p + 1]!, ops[p + 2]!, ops[p + 4]!);
        break;
      default: {
        // The cone: about the disc's center, along its axis.
        if (fp !== FOOTPRINT_CODE.disc) {
          r = exact.hypot(x, y);
          const bore = r > 1e-9 ? Math.max(0, x / r) : 0;
          keep = bore * bore;
        }
        const slope = ops[p + 2]! + (ops[p + 3]! - ops[p + 2]!) * keep;
        target =
          ops[p]! +
          Math.max(0, r - ops[p + 1]!) * slope +
          Math.max(0, -x) * ops[p + 4]! +
          Math.max(0, x) * ops[p + 5]!;
      }
    }
    return {
      target,
      weight,
      cover: ops[o + 16]! === COVER_CODE.weight ? weight : 0,
      bed: 0,
      near: 0,
    };
  }

  /**
   * The spline operators of the formations at `dir`: each one's nearest station and signed
   * distance (for the checks' causes). Within an operator's reach only.
   */
  splinesAt(dir: Readonly<Vec3d>): { op: number; station: number; sd: number }[] {
    const pieces = this.piecesAt(dir);
    const out: { op: number; station: number; sd: number }[] = [];
    for (let i = 0; i < pieces.length;) {
      const op = this.pieceOp[pieces[i]!]!;
      let j = i;
      while (j < pieces.length && this.pieceOp[pieces[j]!] === op) j++;
      const o = this.opAt[op]!;
      if (this.opLayer[op] === LAYER.formation && this.ops[o] === FOOTPRINT_CODE.spline) {
        let best = Infinity;
        let station = 0;
        for (let k = i; k < j; k++) {
          const g = splineNear(this.seg, this.pieceSeg[pieces[k]!]!, dir, this.radius);
          if (g.sd < best) {
            best = g.sd;
            station = g.s;
          }
        }
        if (best < this.ops[o + 5]!) out.push({ op, station, sd: best });
      }
      i = j;
    }
    return out;
  }
}

const EMPTY = new Int32Array(0);

/** The kinds adopted after the stack is built, in the order they paint in: sites, then settlements; 0 for the rest. */
const lateRank = (kind: EditOperator['source']['kind']): number =>
  kind === 'settlement' ? 2 : kind === 'site' ? 1 : 0;

/** Ties of layer and priority: a site's operator and then a settlement's after every other, by their own numbers. */
function compareSources(a: EditOperator['source'], b: EditOperator['source']): number {
  const late = lateRank(a.kind);
  if (late !== lateRank(b.kind)) return late - lateRank(b.kind);
  return late > 0 ? a.ref - b.ref || (a.part ?? 0) - (b.part ?? 0) : 0;
}

/** `old` followed by `more`, in the room behind `old` where its buffer has it, else in a larger one. */
function grown<T extends Float64Array | Int32Array | Uint8Array>(
  old: T,
  more: ArrayLike<number>,
  Kind: new (buffer: ArrayBuffer, offset: number, length: number) => T,
): T {
  const n = old.length + more.length;
  const size = old.BYTES_PER_ELEMENT;
  let out: T;
  if (old.byteOffset === 0 && old.buffer.byteLength >= n * size)
    out = new Kind(old.buffer as ArrayBuffer, 0, n);
  else {
    out = new Kind(new ArrayBuffer(Math.ceil(1.5 * n) * size), 0, n);
    out.set(old);
  }
  out.set(more, old.length);
  return out;
}

/** Two lists in the order of `cmp` as one. */
function merged(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  cmp: (p: number, q: number) => number,
): Int32Array {
  const out = new Int32Array(a.length + b.length);
  let i = 0;
  let j = 0;
  for (let k = 0; k < out.length; k++)
    out[k] = j >= b.length || (i < a.length && cmp(a[i]!, b[j]!) <= 0) ? a[i++]! : b[j++]!;
  return out;
}

/** The weight of the falloff at signed distance `sd`. */
/**
 * The organic road's lift (m) over a profile's candidate (WP-2.104a, organic.ts): the undulation
 * (the operator's waves at OP_HEAD times the segment's scale) and the section's lift at the
 * offset across (`sectionLift`; at the edge for a point beside the formation, so the banks start
 * from the lifted edge). 0 where the segment's section is all zero.
 */
export function sectionLiftAt(
  ops: ArrayLike<number>,
  o: number,
  seg: Float64Array,
  g: Near,
  dir: Readonly<Vec3d>,
  R: number,
): number {
  const q = g.o + SEG_SECTION;
  const nx = seg[q]!;
  const ny = seg[q + 1]!;
  const nz = seg[q + 2]!;
  if (nx === 0 && ny === 0 && nz === 0) return 0;
  const a = q + 3;
  const b = a + SECTION_WORDS;
  const c = seg[a]! + (seg[b]! - seg[a]!) * g.t;
  const k = seg[a + 1]! + (seg[b + 1]! - seg[a + 1]!) * g.t;
  const m = seg[a + 2]! + (seg[b + 2]! - seg[a + 2]!) * g.t;
  // The offset across: the distance from the chord's plane through the planet's center.
  const x = (dir.x * nx + dir.y * ny + dir.z * nz) * R;
  return sectionLift(x, g.hw, c, k) + (m !== 0 ? m * undulationAt(ops, o + OP_HEAD, g.s) : 0);
}

function falloff(ops: Float64Array, o: number, sd: number): number {
  const inner = ops[o + 4]!;
  const outer = ops[o + 5]!;
  if (sd <= inner) return 1;
  if (sd >= outer) return 0;
  return ops[o + 6]! > 0 ? 1 - smootherstep(inner, outer, sd) : 1 - smoothstep(inner, outer, sd);
}

/** One spline segment at a point: signed distance, design height, station, half-width. */
interface Near {
  sd: number;
  z: number;
  s: number;
  hw: number;
  /** Where along the segment the nearest point lies (0 at a, 1 at b), and the segment's record. */
  t: number;
  o: number;
  /** The point past b (+) or before a (+) along the segment's chord (m). */
  overB: number;
  overA: number;
}

/**
 * Segment `s` at `dir`: the nearest point's distance (the chord's, × R) less the half-width
 * there, the design height there — past a spline's end, the end's run on at its grade along
 * the segment's line (`extend`) — and the station, likewise.
 */
export function splineNear(seg: Float64Array, s: number, dir: Readonly<Vec3d>, R: number): Near {
  const o = s * SEG_FIELDS;
  const ax = seg[o]!;
  const ay = seg[o + 1]!;
  const az = seg[o + 2]!;
  const bx = seg[o + 3]! - ax;
  const by = seg[o + 4]! - ay;
  const bz = seg[o + 5]! - az;
  const px = dir.x - ax;
  const py = dir.y - ay;
  const pz = dir.z - az;
  const len2 = bx * bx + by * by + bz * bz;
  const raw = len2 > 1e-30 ? (px * bx + py * by + pz * bz) / len2 : 0;
  const t = Math.min(1, Math.max(0, raw));
  const d = exact.hypot(px - t * bx, py - t * by, pz - t * bz) * R;
  const len = Math.sqrt(len2) * R;
  let z = seg[o + 6]! + (seg[o + 7]! - seg[o + 6]!) * t;
  let st = seg[o + 10]! + (seg[o + 11]! - seg[o + 10]!) * t;
  if (raw < 0 && seg[o + 12] === 0 && seg[o + 13] === 0 && seg[o + 14] === 0) {
    z += seg[o + 18]! * -raw * len;
    st += raw * len;
  } else if (raw > 1 && seg[o + 15] === 0 && seg[o + 16] === 0 && seg[o + 17] === 0) {
    z += seg[o + 19]! * (raw - 1) * len;
    st += (raw - 1) * len;
  }
  const hw = seg[o + 8]! + (seg[o + 9]! - seg[o + 8]!) * t;
  return { sd: d - hw, z, s: st, hw, t, o, overB: (raw - 1) * len, overA: -raw * len };
}

/**
 * How much of segment `s`'s candidate `g` lies beside its spline (D-569): 1 but past a free end
 * (no neighbor there), where it eases to 0 over `BED.fade` m along the chord.
 */
function beside(seg: Float64Array, s: number, g: Near): number {
  const o = s * SEG_FIELDS;
  let b = 1;
  if (seg[o + 15] === 0 && seg[o + 16] === 0 && seg[o + 17] === 0)
    b *= 1 - smoothstep(0, BED.fade, g.overB);
  if (seg[o + 12] === 0 && seg[o + 13] === 0 && seg[o + 14] === 0)
    b *= 1 - smoothstep(0, BED.fade, g.overA);
  return b;
}

/** Segment `s`'s signed distance at `dir` alone (splineNear's `sd`, the same arithmetic). */
function segmentSd(seg: Float64Array, s: number, dir: Readonly<Vec3d>, R: number): number {
  const o = s * SEG_FIELDS;
  const ax = seg[o]!;
  const ay = seg[o + 1]!;
  const az = seg[o + 2]!;
  const bx = seg[o + 3]! - ax;
  const by = seg[o + 4]! - ay;
  const bz = seg[o + 5]! - az;
  const px = dir.x - ax;
  const py = dir.y - ay;
  const pz = dir.z - az;
  const len2 = bx * bx + by * by + bz * bz;
  const raw = len2 > 1e-30 ? (px * bx + py * by + pz * bz) / len2 : 0;
  const t = Math.min(1, Math.max(0, raw));
  const d = exact.hypot(px - t * bx, py - t * by, pz - t * bz) * R;
  return d - (seg[o + 8]! + (seg[o + 9]! - seg[o + 8]!) * t);
}

/**
 * The gate of segment `s`'s candidate at a point (D-518), so a vertex two segments share is
 * counted once: a candidate whose foot comes within `MEDIAL.gate` m of its end b, where a next
 * segment goes on, yields to that next segment; and a candidate clamped at its start a yields
 * to the previous segment wherever that one's foot lies before a (the previous segment is
 * nearer: the inside of a bend, or a straight run on). Across a vertex the two gates sum to 1,
 * so only the local minima of the distance along the spline compete in the medial blend.
 */
function gate(
  seg: Float64Array,
  s: number,
  dir: Readonly<Vec3d>,
  R: number,
  g: Near,
  widen: number,
): number {
  const o = s * SEG_FIELDS;
  // The handover's width: `widen` m more than the least, or with `widen` < 0, `gateShare` × the
  // distance to the vertex more.
  const eps = (at: number): number =>
    MEDIAL.gate +
    (widen >= 0
      ? widen
      : MEDIAL.gateShare *
        exact.hypot(dir.x - seg[o + at]!, dir.y - seg[o + at + 1]!, dir.z - seg[o + at + 2]!) *
        R);
  let w = 1;
  // At b: the next segment takes the vertex.
  if (seg[o + 15] !== 0 || seg[o + 16] !== 0 || seg[o + 17] !== 0) {
    const eb = eps(3);
    w *= 1 - smoothstep(-eb, 0, g.overB);
  }
  // At a: the previous segment's foot before a.
  const qx = seg[o + 12]!;
  const qy = seg[o + 13]!;
  const qz = seg[o + 14]!;
  if (qx !== 0 || qy !== 0 || qz !== 0) {
    const ea = eps(0);
    const rho =
      ((seg[o]! - dir.x) * qx + (seg[o + 1]! - dir.y) * qy + (seg[o + 2]! - dir.z) * qz) * R;
    w *= 1 - smoothstep(0, ea, rho) * smoothstep(-ea, 0, g.overA);
  }
  return w;
}

/** The signed distance (m) from (x, y) to the polygon of `count` corners at `at` (x, y pairs). */
function polygonDistance(
  ops: Float64Array,
  at: number,
  count: number,
  x: number,
  y: number,
): number {
  let best = Infinity;
  let inside = false;
  for (let i = 0, j = count - 1; i < count; j = i++) {
    const xi = ops[at + 2 * i]!;
    const yi = ops[at + 2 * i + 1]!;
    const xj = ops[at + 2 * j]!;
    const yj = ops[at + 2 * j + 1]!;
    const ex = xi - xj;
    const ey = yi - yj;
    const wx = x - xj;
    const wy = y - yj;
    const l2 = ex * ex + ey * ey;
    const t = l2 > 0 ? Math.min(1, Math.max(0, (wx * ex + wy * ey) / l2)) : 0;
    best = Math.min(best, exact.hypot(wx - t * ex, wy - t * ey));
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside ? -best : best;
}

/** Throws unless the operator is well formed. */
export function validateOperator(op: EditOperator): void {
  const level = op.minLevel ?? 0;
  if (level !== 0 && !(level >= 8))
    throw new Error("edit stack: an operator's minLevel is 0 or at least 8");
  if (!(op.falloff.outer >= op.falloff.inner)) throw new Error('edit stack: falloff outer < inner');
  if (op.layer === LAYER.protection) throw new Error('edit stack: protection is the channels');
  if (
    (op.target.kind === 'mound' || op.cover === 'mound') &&
    (op.target.kind !== 'mound' ||
      op.cover !== 'mound' ||
      op.layer !== LAYER.landform ||
      op.blend !== 'add' ||
      op.footprint.kind !== 'spline' ||
      !op.footprint.carve)
  )
    throw new Error("edit stack: a mound is a landform spline's, added, its flanks in its carving");
  if (
    op.target.kind === 'terrace' &&
    (op.layer !== LAYER.landform ||
      op.blend !== 'add' ||
      op.footprint.kind === 'spline' ||
      !(op.target.step > 0) ||
      !(op.target.riser > 0 && op.target.riser < 1))
  )
    throw new Error(
      'edit stack: terraces are a landform shape, added, with a step and a riser share',
    );
  if (op.blend === 'set' && op.layer !== LAYER.formation && op.layer !== LAYER.landform)
    throw new Error('edit stack: set paints only in the formations and the landform');
  if (op.shoulder && (!(op.shoulder.fillRun > 0) || !(op.shoulder.cutRun > 0)))
    throw new Error('edit stack: a shoulder needs positive runs');
  if (
    op.bed &&
    (op.layer !== LAYER.formation ||
      op.footprint.kind !== 'spline' ||
      op.target.kind !== 'profile' ||
      op.priority >= BED.top)
  )
    throw new Error('edit stack: a bed is a formation spline with a profile below BED.top');
  const sh = op.shoulder?.organic;
  if (
    sh &&
    (op.footprint.kind !== 'spline' ||
      op.target.kind !== 'profile' ||
      !(sh.runWave > 0 && sh.warpWave > 0 && sh.edgeWave > 0) ||
      !(sh.crest >= 0 && sh.toe >= 0 && sh.round >= 0 && sh.warp >= 0 && sh.edge >= 0) ||
      !(sh.runNoise >= 0 && sh.runNoise < 1) ||
      !((sh.older ?? 1) >= 1))
  )
    throw new Error("edit stack: an organic shoulder is a profile spline's, with positive waves");
}
