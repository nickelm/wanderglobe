/**
 * The edit kinds ported to the stack's operators (WP-2.92, P-042): each source record the world
 * builds — a road's corridor, a tunnel mouth's cone and terraform, a bore's rock hold, a pad —
 * becomes one `EditOperator` of stack.ts, with the formula of its old kind as its footprint,
 * target, blend and falloff, so each reproduces its old surface (tests/editStack.test.ts) away
 * from the defects the stack answers (the medial lines, D-518; the forced fades, D-519).
 * The river channels' protection is the stack's own last layer (`EditStack.channels`).
 */
import { BORE_HOLD, BORE_ROOF } from './boreHold';
import type { BoreHoldEdit } from './boreHold';
import type { CorridorEdit } from './corridor';
import { TERRAFORM } from './mouth';
import type { MouthEdit } from './mouth';
import { AGE, organicReach, shoulderShape } from './organic';
import type { PadEdit } from './pad';
import { CARVE_WORDS } from './carving';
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
 *
 * A road's corridor with an organic draw (`c.organic`, D-492, D-573, WP-2.94a) takes the organic
 * shoulder (organic.ts): its runs lengthened by its age, its banks rounded, varied and warped,
 * its reach grown by as much as they can carry the banks further. A mouth's cone keeps the plain
 * banks (D-572): its face and the cutting box are fitted to them until the seams (WP-2.96); and a
 * road's shape, its age's runs included, fades to plain before one (`c.plain`, D-572 (f)).
 */
export function corridorOperator(c: CorridorEdit, ref: number): EditOperator {
  const n = c.elevation.length;
  const mouth = c.priority >= MOUTH_PRIORITY;
  const draw = mouth ? undefined : c.organic;
  const shape = draw && shoulderShape(draw);
  const age = draw?.age ?? 0;
  const older = 1 + AGE.run * age;
  const fillRun = c.fillRun * older;
  const cutRun = c.cutRun * older;
  // The banks' share of the reach (the aligner's: the deepest bank's width, the fade and 2 m),
  // grown by the age's runs and the organic shape's reach.
  const fade0 = Math.min(c.fade, c.reach - c.halfWidth);
  const bank = Math.max(0, c.reach - c.halfWidth - fade0 - 2);
  const grow = shape ? bank * (older - 1) + organicReach(shape, bank * older, fillRun) : 0;
  const reach = c.reach + grow;
  const fade = Math.min(c.fade, reach - c.halfWidth);
  const organic = shape && {
    ...shape,
    ...(c.plain ? { plainTo: c.plain[0], plainFrom: c.plain[1] } : {}),
  };
  return {
    layer: LAYER.formation,
    priority: c.priority,
    source: { kind: mouth ? 'mouth' : 'road', ref },
    footprint: {
      kind: 'spline',
      points: c.points,
      halfWidth: c.surface?.halfWidth ?? new Float64Array(n).fill(c.halfWidth),
      // The ground's carving rides the organic shape (WP-2.95a).
      ...(draw && c.carve ? { carve: c.carve } : {}),
      // The organic road's surface (WP-2.104a): crossfall, crown, the undulation's scale.
      ...(c.surface ? { section: c.surface.section } : {}),
    },
    target: {
      kind: 'profile',
      z: c.elevation,
      extend: c.extend,
      ...(c.surface ? { waves: c.surface.waves } : {}),
    },
    blend: 'set',
    falloff: { inner: reach - fade - c.halfWidth, outer: reach - c.halfWidth },
    shoulder: {
      fillRun,
      cutRun,
      catchExtend: mouth ? 0 : CATCH_EXTEND,
      catchFade: Math.max(fade, 1),
      ...(organic ? { organic } : {}),
    },
    ...(draw ? { age } : {}),
    // The ground's detail on the road and its banks (WP-2.102); a mouth's cone keeps none.
    ...(!mouth && c.retain ? { retain: c.retain } : {}),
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
 * A bore's roof (WP-2.133, D-737): the floor's design plus the crown and `BORE_ROOF.cover`,
 * raised to (`max`) over the passage and `BORE_ROOF.side` m past its walls, fading laterally over
 * `BORE_ROOF.fade` m and ramping in over `BORE_ROOF.ramp` m from `BORE_ROOF.start` m in from each
 * face; the rock hold's
 * source, so the seams' excerpt carries it with its bore.
 */
export function boreRoofOperator(b: BoreHoldEdit, ref: number): EditOperator {
  const n = b.elevation.length;
  const cap = new Float64Array(n);
  for (let i = 0; i < n; i++) cap[i] = b.elevation[i]! + b.crown + BORE_ROOF.cover;
  const core = b.halfWidth + BORE_ROOF.side;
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
    falloff: { inner: 0, outer: BORE_ROOF.fade },
    ramp: {
      from: b.portals[0] + BORE_ROOF.start,
      to: b.portals[1] - BORE_ROOF.start,
      length: BORE_ROOF.ramp,
    },
  };
}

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

/** What `bermOperator` reads of a berm (networks/berms.ts's `BermEdit`). */
export interface BermShape {
  points: Float64Array;
  height: Float64Array;
  top: Float64Array;
  tan: Float64Array;
  reach: number;
}

/**
 * A road's berm (WP-2.103, D-720): a landform spline of its top's half-width, the ground so far
 * raised by its mound (`add`, so berms that meet sum), its flanks' tangent in the carving's first
 * word, its raise laying the ground bare; its weight 1 to its flanks' reach, where the mound ends.
 */
export function bermOperator(b: BermShape, ref: number): EditOperator {
  const n = b.height.length;
  const carve = new Float64Array(n * CARVE_WORDS);
  for (let i = 0; i < n; i++) carve[i * CARVE_WORDS] = b.tan[i]!;
  return {
    layer: LAYER.landform,
    priority: 0,
    source: { kind: 'berm', ref },
    footprint: { kind: 'spline', points: b.points, halfWidth: b.top, carve },
    target: { kind: 'mound', z: b.height },
    blend: 'add',
    falloff: { inner: b.reach, outer: b.reach + 0.01 },
    cover: 'mound',
  };
}
