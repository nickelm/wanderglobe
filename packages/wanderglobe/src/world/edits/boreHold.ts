/**
 * The bores' rock hold (WP-2.89): over every tunnel's tube the drawn ground is
 * held to at least the crown plus a margin of rock. The synthesized tiles carve
 * gullies and ridges that the bore's siting cannot see — its cover is measured
 * along its own line against the coarse pass — so a trench crossing the bore can
 * cut to its crown and hang the tube out of the flank, a dark streak on the
 * hillside. The hold is a pure raise: within `capRadius` of the bore's line the
 * height climbs to the cap (the floor's design plus the crown and the margin),
 * fading out laterally over `fade` and ramping in over `alongFade` from each
 * mouth's face, so the mouths' own shaping and the portal throats are untouched.
 * Like every edit it is pure in (direction, height), so the tiles, the ground
 * query and the renderer's CPU twin agree without exchanging data.
 */
import * as exact from '../../core/exact';
import type { Vec3d } from '../../core/vec3d';

export interface BoreHoldEdit {
  /** The bore's line, unit directions, xyz interleaved (at least two points). */
  points: Float64Array;
  /** The floor's design elevation at each point (physical m). */
  elevation: Float64Array;
  /** Arc length at each point (m along the bore). */
  s: Float64Array;
  /** The s of each mouth's face: [entry, exit]. */
  portals: [number, number];
  /** The tube's half-width (m). */
  halfWidth: number;
  /** The crown's height over the floor (m). */
  crown: number;
}

/** Defaults for a bore's hold: 8 m of rock over the crown, from halfWidth + 6 m out. */
export const BORE_HOLD = {
  /** Rock held over the crown (m). */
  margin: 8,
  /** The cap's radius beyond the tube's half-width (m). */
  capExtra: 6,
  /** Lateral fade of the cap beyond its radius (m). */
  fade: 18,
  /** The hold ramps in this far from each mouth's face (m). */
  alongFade: 60,
};

/**
 * The bore's roof (WP-2.133, D-737): the least the ground keeps over a bore's passage from a few
 * meters in from each face, where the rock hold (`BORE_HOLD`) has barely begun its 60 m ramp. A
 * road's bank beside the mouth (a hairpin's other leg cutting up the slope, the approach's own
 * cut running on past the face) could take the hill down through the passage there, the ground
 * standing into the bore past the openings' reach and the passage's wall bare outside. Over the
 * passage and `side` m beyond its walls the ground is raised (`max`) to the floor's design plus
 * the crown and `cover`, fading laterally over `fade` m and ramping in over `ramp` m from `start` m
 * in from each face, so the face, its headwall and the cutting before it are untouched.
 */
export const BORE_ROOF = {
  /** Rock held over the crown (m): over the lining's extrados. */
  cover: 2,
  /** The roof's core reaches this far past the passage's walls (m). */
  side: 2,
  /** Lateral fade beyond the core (m). */
  fade: 10,
  /** The roof starts this far in from each face (m) and ramps in over `ramp` m from there, full
   * just inside the openings' least reach (`TUNNEL.open`, 15 m), so the face, its sill and the
   * hole's seam are left to the mouth and the drawn ground off the seams stays as it was. */
  start: 6,
  ramp: 8,
};

/** Longest bore segment (m): longer ones are split, as the corridors' are. */
export const BORE_MAX_SEGMENT = 250;

/** Values per prepared segment: a.xyz, b.xyz, capA, capB, sA, sB, face0, face1, capRadius, reach. */
export const BORE_SEGMENT_FIELDS = 14;

/** Throws unless the hold `b` (number `bi`, for the message) is well formed. */
export function validateBoreHold(b: BoreHoldEdit, bi: number): void {
  if (
    b.elevation.length < 2 ||
    b.points.length !== b.elevation.length * 3 ||
    b.s.length !== b.elevation.length
  )
    throw new Error(
      `bore hold ${bi}: ${b.points.length / 3} points, ${b.elevation.length} elevations`,
    );
  if (!(b.halfWidth > 0) || !(b.crown > 0))
    throw new Error(`bore hold ${bi}: needs a width and a crown`);
  if (!(b.portals[1]! > b.portals[0]!)) throw new Error(`bore hold ${bi}: faces out of order`);
}

function smoothstep(a: number, b: number, x: number): number {
  if (b <= a) return x < a ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Flattens the holds into one segment table: chords no longer than
 * `BORE_MAX_SEGMENT`, the cap (floor + crown + margin) and the arc lengths at
 * each end baked per chord, the faces carried for the ramp. The along-ramp is
 * a smoothstep over 60 m and no chord-interpolation of it would follow, so it
 * is evaluated exactly in the raise, from the arc length and the faces.
 */
export function boreSegments(holds: readonly BoreHoldEdit[], radius: number): Float64Array {
  let n = 0;
  holds.forEach((b, bi) => validateBoreHold(b, bi));
  const counts = holds.map((b) => {
    let m = 0;
    for (let i = 0; i + 1 < b.elevation.length; i++) {
      const len = exact.hypot(
        (b.points[i * 3 + 3]! - b.points[i * 3]!) * radius,
        (b.points[i * 3 + 4]! - b.points[i * 3 + 1]!) * radius,
        (b.points[i * 3 + 5]! - b.points[i * 3 + 2]!) * radius,
      );
      m += Math.max(1, Math.ceil(len / BORE_MAX_SEGMENT));
    }
    return m;
  });
  for (const m of counts) n += m;
  const out = new Float64Array(n * BORE_SEGMENT_FIELDS);
  let o = 0;
  const capRadius = BORE_HOLD.capExtra;
  const reach = capRadius + BORE_HOLD.fade;
  holds.forEach((b) => {
    for (let i = 0; i + 1 < b.elevation.length; i++) {
      const ax = b.points[i * 3]!;
      const ay = b.points[i * 3 + 1]!;
      const az = b.points[i * 3 + 2]!;
      const bx = b.points[i * 3 + 3]!;
      const by = b.points[i * 3 + 4]!;
      const bz = b.points[i * 3 + 5]!;
      const len = exact.hypot((bx - ax) * radius, (by - ay) * radius, (bz - az) * radius);
      const parts = Math.max(1, Math.ceil(len / BORE_MAX_SEGMENT));
      for (let k = 0; k < parts; k++) {
        const f0 = k / parts;
        const f1 = (k + 1) / parts;
        out[o] = ax + (bx - ax) * f0;
        out[o + 1] = ay + (by - ay) * f0;
        out[o + 2] = az + (bz - az) * f0;
        out[o + 3] = ax + (bx - ax) * f1;
        out[o + 4] = ay + (by - ay) * f1;
        out[o + 5] = az + (bz - az) * f1;
        const z0 = b.elevation[i]! + (b.elevation[i + 1]! - b.elevation[i]!) * f0;
        const z1 = b.elevation[i]! + (b.elevation[i + 1]! - b.elevation[i]!) * f1;
        out[o + 6] = z0 + b.crown + BORE_HOLD.margin;
        out[o + 7] = z1 + b.crown + BORE_HOLD.margin;
        out[o + 8] = b.s[i]! + (b.s[i + 1]! - b.s[i]!) * f0;
        out[o + 9] = b.s[i]! + (b.s[i + 1]! - b.s[i]!) * f1;
        out[o + 10] = b.portals[0]!;
        out[o + 11] = b.portals[1]!;
        out[o + 12] = b.halfWidth + capRadius;
        out[o + 13] = reach;
        o += BORE_SEGMENT_FIELDS;
      }
    }
  });
  return out;
}

/** Distance (m) from `dir` to bore segment `s`, the cap and the arc length at its nearest point. */
function boreNearest(
  seg: Float64Array,
  s: number,
  dir: Readonly<Vec3d>,
  radius: number,
): { d: number; cap: number; s: number } {
  const o = s * BORE_SEGMENT_FIELDS;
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
  const t = len2 > 1e-30 ? Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / len2)) : 0;
  const d = exact.hypot(px - t * bx, py - t * by, pz - t * bz) * radius;
  return {
    d,
    cap: seg[o + 6]! + (seg[o + 7]! - seg[o + 6]!) * t,
    s: seg[o + 8]! + (seg[o + 9]! - seg[o + 8]!) * t,
  };
}

/**
 * The holds' raise at a point over the segments `ids` near it: the height
 * climbs to the cap within the chord's radius, fading laterally and ramping
 * in from each face over `alongFade`, both exactly, from the segment record.
 */
export function boreHoldRaise(
  seg: Float64Array,
  ids: readonly number[],
  dir: Readonly<Vec3d>,
  h: number,
  radius: number,
): number {
  let e = h;
  for (const s of ids) {
    const o = s * BORE_SEGMENT_FIELDS;
    const n = boreNearest(seg, s, dir, radius);
    if (n.d >= seg[o + 13]!) continue;
    let w =
      smoothstep(0, BORE_HOLD.alongFade, n.s - seg[o + 10]!) *
      smoothstep(0, BORE_HOLD.alongFade, seg[o + 11]! - n.s);
    if (w <= 0) continue;
    w *= 1 - smoothstep(seg[o + 12]!, seg[o + 13]!, n.d);
    if (w <= 0) continue;
    e += w * Math.max(0, n.cap - e);
  }
  return e;
}
