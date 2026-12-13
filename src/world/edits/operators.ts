/**
 * The edit kinds ported to the stack's operators (WP-2.92, P-042): each source record the world
 * builds — a road's corridor, a tunnel mouth's cone and terraform, a bore's rock hold, a pad —
 * becomes one `EditOperator` of stack.ts, with the formula of its old kind as its footprint,
 * target, blend and falloff, so each reproduces its old surface (tests/editStack.test.ts) away
 * from the defects the stack answers (the medial lines, D-518; the forced fades, D-519).
 * The river channels' protection is the stack's own last layer (`EditStack.channels`).
 */
import { BORE_HOLD } from './boreHold';
import type { BoreHoldEdit } from './boreHold';
import type { CorridorEdit } from './corridor';
import { TERRAFORM } from './mouth';
import type { MouthEdit } from './mouth';
import type { PadEdit } from './pad';
import { LAYER } from './stack';
import type { EditOperator } from './stack';

/** Pads paint over every road (they were applied last before the stack), the beds' hold
 * included (stack.ts, `BED.top`). */
export const PAD_PRIORITY = 16;

/** How far a road's bank that has not met the ground keeps its weight past its reach (m, D-519). */
export const CATCH_EXTEND = 20;

/** The mouths' cones are corridors of this priority and above (alignments.ts, `MOUTH`). */
const MOUTH_PRIORITY = 8;

/**
 * A corridor (a road's formation and its banks, or a mouth's cone): a spline of its half-width,
 * the design profile held between the fill and cut banks, set by priority, its weight 1 out to
 * `reach − fade` from the centerline and 0 from `reach`; a bank still off the ground there
 * keeps its weight `CATCH_EXTEND` m further (D-519). A mouth's cone keeps the old fade: its
 * hillside belongs to the mouth's terraform (layer 3), which grades it to the portal. Both are
 * beds (D-569): within the half-width the design holds over every other corridor's reach.
 */
export function corridorOperator(c: CorridorEdit, ref: number): EditOperator {
  const n = c.elevation.length;
  const fade = Math.min(c.fade, c.reach - c.halfWidth);
  const mouth = c.priority >= MOUTH_PRIORITY;
  return {
    layer: LAYER.formation,
    priority: c.priority,
    source: { kind: mouth ? 'mouth' : 'road', ref },
    footprint: {
      kind: 'spline',
      points: c.points,
      halfWidth: new Float64Array(n).fill(c.halfWidth),
    },
    target: { kind: 'profile', z: c.elevation, extend: c.extend },
    blend: 'set',
    falloff: { inner: c.reach - fade - c.halfWidth, outer: c.reach - c.halfWidth },
    shoulder: {
      fillRun: c.fillRun,
      cutRun: c.cutRun,
      catchExtend: mouth ? 0 : CATCH_EXTEND,
      catchFade: Math.max(fade, 1),
    },
    cover: 'edge',
    // Its design holds within its half-width over every other corridor's reach (D-569); a mouth's
    // cone holds on past its apex to the portal's face, where its design runs on.
    bed: mouth ? 'runOn' : true,
  };
}

/**
 * A mouth's terraform (D-475): a disc round the apex whose radius is the bench and the skirt
 * across the bore, the bench alone along it; the cone's cap under which the hillside is cut
 * (a pure `min`), faded at the rim.
 */
export function mouthOperator(m: MouthEdit, ref: number): EditOperator {
  const fade = Math.max(1e-6, Math.min(m.fade, m.skirt));
  return {
    layer: LAYER.grading,
    priority: 0,
    source: { kind: 'terraform', ref },
    footprint: {
      kind: 'disc',
      center: m.apex,
      radius: m.halfWidth + m.skirt,
      axis: m.axis,
      radiusAlong: m.halfWidth,
    },
    target: {
      kind: 'cone',
      z: m.floor,
      flat: m.halfWidth,
      across: 1 / TERRAFORM.run,
      along: 1,
      back: m.gradeOut,
      ahead: m.gradeIn ?? 0,
    },
    blend: 'min',
    falloff: { inner: -fade, outer: 0 },
  };
}

/**
 * A bore's rock hold (D-476): a spline along the bore's line, the cap (the floor's design plus
 * the crown and the margin) raised to (`max`) within the cap's radius, fading laterally to
 * `capExtra + fade` m from the line and ramping in over `alongFade` m from each face.
 */
export function boreHoldOperator(b: BoreHoldEdit, ref: number): EditOperator {
  const n = b.elevation.length;
  const cap = new Float64Array(n);
  for (let i = 0; i < n; i++) cap[i] = b.elevation[i]! + b.crown + BORE_HOLD.margin;
  const core = b.halfWidth + BORE_HOLD.capExtra;
  return {
    layer: LAYER.hold,
    priority: 0,
    source: { kind: 'hold', ref },
    footprint: {
      kind: 'spline',
      points: b.points,
      halfWidth: new Float64Array(n).fill(core),
      station: b.s,
      maxSegment: BORE_HOLD_SEGMENT,
    },
    target: { kind: 'profile', z: cap },
    blend: 'max',
    falloff: { inner: 0, outer: BORE_HOLD.capExtra + BORE_HOLD.fade - core },
    ramp: { from: b.portals[0], to: b.portals[1], length: BORE_HOLD.alongFade },
  };
}

/** The bores' chords are split finer than the roads' (boreHold.ts, `BORE_MAX_SEGMENT`). */
const BORE_HOLD_SEGMENT = 250;

/**
 * A pad (level ground a game asks for): a rectangle in its heading's frame, set to its
 * elevation, fading back to the ground over its margin by a smootherstep.
 */
export function padOperator(p: PadEdit, ref: number): EditOperator {
  return {
    layer: LAYER.formation,
    priority: PAD_PRIORITY,
    source: { kind: 'pad', ref },
    footprint: {
      kind: 'polygon',
      center: p.center,
      heading: p.heading,
      ring: Float64Array.from([
        p.along0,
        p.across0,
        p.along1,
        p.across0,
        p.along1,
        p.across1,
        p.along0,
        p.across1,
      ]),
      cornerRadius: 0,
    },
    target: { kind: 'plane', z: p.elevation },
    blend: 'set',
    falloff: { inner: 0, outer: p.margin, curve: 'smoother' },
    cover: 'weight',
  };
}
