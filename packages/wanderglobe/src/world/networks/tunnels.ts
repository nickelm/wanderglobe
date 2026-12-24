/**
 * The carved tunnels (D-100, D-102), from the alignment record, which the world view draws
 * and the layered ground walks (`world/edits/ground.ts`, D-262):
 * one per run of `Tunnel` points, along the road's design line (the bore's floor),
 * winding with its plan.
 *
 * - **Portals.** Each mouth's portal face stands where the open cutting ends: the
 *   corridor edit of the road on the ground ends in a cone round its last point, and the
 *   world grades each mouth once more over every other edit (`MOUTH`, `tunnelMouths`), on
 *   a formation at least half a meter wider than the bore, so the face stands as far in
 *   as that formation's round end still holds the opening's full width (the jambs' feet
 *   stand in the cone). A mouth with no corridor beside it (a bridge, an unrouted
 *   piece) has its face at the run's end point.
 * - **The bore** runs from face to face, `TUNNEL.margin` m wider than the road, walls
 *   rising `TUNNEL.spring` m to a flattened round arch.
 * - **Torches** on the walls every 12–20 m, alternating sides (`torchLayout`).
 * - **Mouths in the terrain** (`tunnelMouthSegments`): from each face, openings
 *   (`world/edits/openings.ts`) along the bore `TUNNEL.open` m into the hill, inside which the
 *   terrain's fragment shader discards the ground (`RoadShading.openingHole`), so the bore shows and can be
 *   entered; over the apron and the cutting before each face, the ground standing over the floor too
 *   (a coarse tile's bank, or a cutting narrower than the bore: a chord whose spring is
 *   negative — the cutting's banks are the road corridor's own carve and no walls stand
 *   there (D-456); the box keeps the cutting's paved floor open over the coarser tiles).
 *   Further in, the ground stands above the roof (a tunnel cuts more than
 *   TUNNEL_CUT m).
 *
 * Arc lengths `s` are measured along the design line in three dimensions from the run's
 * first point (the neighbor on the ground before it). Pure: no three.js.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { BORE_SPRING, crownHeight, STRUCTURE } from './alignment';
import { alignedPoint, boreHalfWidth, MOUTH, TUNNEL_MARGIN, structureRuns } from './alignments';
import type { Alignments } from './alignments';
import { CLASS_KEYS, UNROUTED } from './link';
import { FORMATION_HALF_WIDTH } from './pieces';
import { archHeight, OPENING, OPENING_KIND, OpeningList } from '../edits/openings';
import type { Openings } from '../edits/openings';
import { onLine } from '../edits/ground';
import type { BoreInterior, CuttingInterior, GroundInteriors } from '../edits/ground';
import type { BoreHoldEdit } from '../edits/boreHold';
import { archProfile, ChordCutter, CUTTER } from '../edits/cutters';
import { SEAM, seamFromTrace, seamPoint, traceSeam } from '../edits/seams';
import type { Seam, SeamHeight, SeamStart, SeamTrace } from '../edits/seams';

/** The tunnels' proportions and spacings (m). */
export const TUNNEL = {
  /** The bore is this much wider than its road (the world's TUNNEL_MARGIN). */
  margin: TUNNEL_MARGIN,
  /** Walls rise this far from the floor to the arch's springing. */
  spring: BORE_SPRING,
  /** The arch rises at most this far over the springing (a flattened round arch). */
  rise: OPENING.rise,
  /** Rings of the bore's rough-hewn rock this far apart along it. */
  ring: 3,
  /** Each ring's vertices move in or out by up to this much (seeded), and a slow swell. */
  jitter: 0.32,
  swell: 0.35,
  /** Longest stretch of bore built as one mesh. */
  chunk: 400,
  /** Torches about this far apart, and never closer or further. */
  torch: 16,
  torchMin: 12,
  torchMax: 20,
  /** The torches' flames stand this high over the floor, this far off the wall. */
  torchHeight: 2.9,
  torchInset: 0.45,
  /** The terrain opens this far into the hill from each portal face, in this many chords. */
  open: 15,
  chords: 3,
  /**
   * Where a mouth has a seam (WP-2.96b), its openings into the hill reach this far (m) past the
   * seam's furthest vertex from the face, and never less than `open`: past the hole the true
   * ground stands over the crown, but a coarser level's drawn ground still sags into the bore
   * there and could close the view through it (D-620).
   */
  holePast: 1,
  /**
   * The bore's openings' arch stands this far (m) under the arch's margin (`OPENING.margin`),
   * halfway into a seamed lining's thickness rather than on its extrados (WP-2.97a, D-635).
   */
  archInset: 0.15,
  /** The opening is this much larger than the bore all round. */
  holeMargin: OPENING.margin,
  /** The sett apron before each portal, over which the terrain opens above the floor (m). */
  apron: 2.5,
  /** The apron reaches this far past the bore's walls to either side (m). */
  apronSide: 1.2,
  /** The aprons' and the cuttings' paving stands this far over the floor (m). */
  pave: 0.05,
} as const;

/**
 * The open cutting before each portal (m): along the last `length` m of road, sampled
 * every `step` m, the cut's depth over the floor at each sample (from the alignment's
 * ground), and no discard box where it is shallower than `least`. The road's corridor and
 * the mouth's grade (`MOUTH`) carve the cut into the ground and the ground's own banks
 * hold it — no walls are built (D-456) — but the coarser tiles' chords (24 m and more
 * between vertices) cannot draw a cutting a dozen meters wide, so a discard box as wide as
 * the throat (half the bore plus its margin, what the mouth's cone holds flat at the face)
 * clears the cut's airspace alone: from just over the floor to `above` m over the bank
 * tops, never the ground beside. The finer tiles draw the banks whole, and the grass on
 * them stands on drawn ground.
 */
export const CUTTING = {
  length: 36,
  step: 4,
  least: 1.5,
  above: 2.5,
} as const;

/** The road before a portal: its cutting's samples from the face out. */
export interface MouthApproach {
  /** Unit directions and floor elevations (m) from the face out, `CUTTING.step` m apart or less. */
  points: Vec3d[];
  floor: number[];
  /** Distance (m) of each sample from the face, along the road. */
  d: number[];
  /** The cut's depth over the floor at each sample (m; 0 under `CUTTING.least`). */
  depth: number[];
  /** Half the cutting's width: the mouth's formation (m). */
  halfWidth: number;
}

/**
 * Before a portal's face the terrain opens only from this far (m) over the floor up: under the
 * cutting's paved floor, which lies 0.05 m over it (`tunnelKit.ts`), so where the finest
 * level's 3 m facets draw the mouth corridor's formation within centimeters of the floor
 * (WP-2.14c) the paving hides what is left of the ground and nothing pokes through it (0.1
 * before WP-2.14).
 */
export const MOUTH_FRONT_FLOOR = OPENING.frontFloor;

/** A carved tunnel: a run of tunnel points and its neighbors on either side. */
export interface TunnelRecord {
  link: number;
  /** Point range in the record, with the neighbor on either side (`structureRuns`). */
  i0: number;
  i1: number;
  /** Unit directions, floor elevations (m) and arc lengths (m) of the line's points. */
  points: Vec3d[];
  design: number[];
  s: number[];
  /** Whether the road is of the main class (the bore's floor takes its gravel). */
  main: boolean;
  /** Half the bore's width at the floor (m). */
  halfWidth: number;
  /** Arc lengths of the entry and exit portal faces; the bore lies between them. */
  portals: [number, number];
  /** Middle of the bore (unit direction) and its length (m). */
  center: Vec3d;
  length: number;
  /** The walled cutting before the entry and the exit, where a road on the ground meets them. */
  approaches: [MouthApproach | null, MouthApproach | null];
}

export { crownHeight } from './alignment';

/**
 * The height of the bore's profile (its wall or arch) over the floor at `lateral` m from
 * its axis; −1 beyond the wall.
 */
export function profileHeight(halfWidth: number, lateral: number): number {
  return archHeight(halfWidth, TUNNEL.spring, lateral);
}

/** Every carved tunnel of `al`, in link order. */
export function tunnelRecords(al: Alignments): TunnelRecord[] {
  const R = al.radius;
  const out: TunnelRecord[] = [];
  const main = CLASS_KEYS.indexOf('main');
  const a = new Vec3d();
  const b = new Vec3d();
  const onCorridor = (q: number) =>
    al.structure[q] === STRUCTURE.Corridor && al.cls[q] !== UNROUTED;
  const formation = (q: number) => FORMATION_HALF_WIDTH[CLASS_KEYS[al.cls[q]!]!];
  for (let k = 0; k < al.count; k++) {
    for (const [i0, i1] of structureRuns(al, k, STRUCTURE.Tunnel)) {
      const points: Vec3d[] = [];
      const design: number[] = [];
      const s: number[] = [];
      for (let i = i0; i <= i1; i++) {
        const p = alignedPoint(al, k, i);
        points.push(p);
        design.push(al.design[i]!);
        if (i === i0) s.push(0);
        else {
          a.copy(points[points.length - 2]!).scale(R + design[design.length - 2]!);
          b.copy(p).scale(R + al.design[i]!);
          s.push(s[s.length - 1]! + a.distanceTo(b));
        }
      }
      // The run's tunnel points: the first after i0 unless the run starts the link.
      const first = al.structure[i0] === STRUCTURE.Tunnel ? i0 : i0 + 1;
      const c = al.cls[first]!;
      const isMain = c === main;
      const halfWidth = boreHalfWidth(isMain);
      // The corridor before the run ends at its first tunnel point, the one after starts at
      // the run's last point, each widened at the mouth (`MOUTH`) and ending in a cone round
      // that point: the face stands where the cone's round end still holds the opening's width.
      const mouthHalf = (q: number) => Math.max(formation(q), halfWidth + MOUTH.side);
      const foot = (q: number) =>
        Math.sqrt(
          Math.max(0, exact.pow(mouthHalf(q), 2) - exact.pow(halfWidth + TUNNEL.holeMargin, 2)),
        );
      let sIn = onCorridor(i0) ? s[first - i0]! + foot(i0) : 0;
      let sOut = onCorridor(i1) ? s[i1 - i0]! - foot(i1) : s.at(-1)!;
      if (sOut - sIn < 6) {
        const mid = (s[first - i0]! + s[Math.max(first, i1 - 1) - i0]!) / 2;
        sIn = Math.max(0, mid - 3);
        sOut = Math.min(s.at(-1)!, mid + 3);
      }
      const rec: TunnelRecord = {
        link: k,
        i0,
        i1,
        points,
        design,
        s,
        main: isMain,
        halfWidth,
        portals: [sIn, sOut],
        center: new Vec3d(),
        length: sOut - sIn,
        approaches: [null, null],
      };
      rec.center = tunnelDirection(rec, (sIn + sOut) / 2);
      if (onCorridor(i0) && i0 !== first)
        rec.approaches[0] = mouthApproach(al, rec, 0, mouthHalf(i0));
      if (onCorridor(i1)) rec.approaches[1] = mouthApproach(al, rec, 1, mouthHalf(i1));
      out.push(rec);
    }
  }
  return out;
}

/**
 * The road before portal `end` of `t` (0 the entry, 1 the exit): from the face out along the
 * link, `CUTTING.length` m (or half the way to the next structure along the road) resampled
 * every `CUTTING.step` m or less, with the cut's depth there (the alignment's ground less
 * the design).
 */
export function mouthApproach(
  al: Alignments,
  t: TunnelRecord,
  end: 0 | 1,
  halfWidth: number,
): MouthApproach {
  const R = al.radius;
  const k = t.link;
  const o = al.offsets[k]!;
  const e = al.offsets[k + 1]!;
  const face = t.portals[end];
  // The road's line from the face out: the face, then the link's points beyond it.
  const line: { p: Vec3d; z: number; g: number }[] = [];
  const at = (i: number) => ({ p: alignedPoint(al, k, i), z: al.design[i]!, g: al.ground[i]! });
  const sAt = (i: number) => t.s[i - t.i0]!;
  const step = end === 0 ? -1 : 1;
  let i = end === 0 ? t.i1 : t.i0;
  // The first point beyond the face.
  if (end === 0) while (i > t.i0 && sAt(i) > face) i--;
  else while (i < t.i1 && sAt(i) < face) i++;
  // The face, its ground between the points either side of it.
  {
    const j = Math.min(t.i1, Math.max(t.i0, i - step));
    const f = sAt(j) === sAt(i) ? 0 : (face - sAt(i)) / (sAt(j) - sAt(i));
    const gf = al.ground[i]! + (al.ground[j]! - al.ground[i]!) * Math.min(1, Math.max(0, f));
    line.push({ p: tunnelDirection(t, face), z: tunnelFloor(t, face), g: gf });
  }
  // Out to CUTTING.length, or halfway to the next structure along the road (a tunnel facing
  // this one across a cutting, a bridge), whose own end takes the other half.
  let length: number = CUTTING.length;
  let run = 0;
  for (; i >= o && i < e; i += step) {
    const next = at(i);
    run += next.p.distanceTo(line[line.length - 1]!.p) * R;
    line.push(next);
    if ((i < t.i0 || i > t.i1) && al.structure[i] !== STRUCTURE.Corridor) {
      length = Math.min(length, run / 2);
      break;
    }
    if (run >= length) break;
  }
  const L = Math.max(CUTTING.step, length);
  const out: MouthApproach = { points: [], floor: [], d: [], depth: [], halfWidth };
  const push = (p: Vec3d, z: number, g: number, d: number) => {
    out.points.push(p);
    out.floor.push(z);
    out.d.push(d);
    const cut = g - z;
    out.depth.push(cut < CUTTING.least ? 0 : cut);
  };
  push(line[0]!.p.clone(), line[0]!.z, line[0]!.g, 0);
  let d = 0;
  for (let q = 1; q < line.length && d < L - 1e-6; q++) {
    const a = line[q - 1]!;
    const b = line[q]!;
    const len = a.p.distanceTo(b.p) * R;
    const n = Math.max(1, Math.ceil(len / CUTTING.step));
    for (let m = 1; m <= n; m++) {
      const f = m / n;
      const dd = d + len * f;
      if (dd > L + 1e-6) {
        const g = (L - d) / len;
        push(
          a.p
            .clone()
            .scale(1 - g)
            .addScaled(b.p, g)
            .normalize(),
          a.z + (b.z - a.z) * g,
          a.g + (b.g - a.g) * g,
          L,
        );
        d = L;
        break;
      }
      push(
        a.p
          .clone()
          .scale(1 - f)
          .addScaled(b.p, f)
          .normalize(),
        a.z + (b.z - a.z) * f,
        a.g + (b.g - a.g) * f,
        dd,
      );
    }
    if (d < L) d += len;
  }
  return out;
}

/**
 * The link's points that lie in the walled cutting before portal `end` (within its length
 * of the face along the road), and the cutting's outer end (unit
 * direction): the road's paint on the terrain stops there, the cutting's own floor paved.
 */
export function cuttingPoints(
  al: Alignments,
  t: TunnelRecord,
  end: 0 | 1,
): { inside: number[]; outer: Vec3d } | null {
  const ap = t.approaches[end];
  if (!ap) return null;
  const R = al.radius;
  const k = t.link;
  const o = al.offsets[k]!;
  const e = al.offsets[k + 1]!;
  const step = end === 0 ? -1 : 1;
  const sAt = (i: number) => t.s[i - t.i0]!;
  let i = end === 0 ? t.i1 : t.i0;
  if (end === 0) while (i > t.i0 && sAt(i) > t.portals[0]) i--;
  else while (i < t.i1 && sAt(i) < t.portals[1]) i++;
  const inside: number[] = [];
  let prev = tunnelDirection(t, t.portals[end]);
  let d = 0;
  for (; i >= o && i < e; i += step) {
    const p = alignedPoint(al, k, i);
    d += p.distanceTo(prev) * R;
    if (d >= ap.d[ap.d.length - 1]!) break;
    inside.push(i);
    prev = p;
  }
  return { inside, outer: ap.points[ap.points.length - 1]!.clone() };
}

/** The line's segment holding arc length `s`, and the fraction along it. */
function locate(t: TunnelRecord, s: number): { i: number; f: number } {
  const n = t.s.length;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (t.s[m]! <= s) lo = m;
    else hi = m;
  }
  const i = Math.min(lo, n - 2);
  const len = t.s[i + 1]! - t.s[i]!;
  return { i, f: Math.min(1, Math.max(0, len > 0 ? (s - t.s[i]!) / len : 0)) };
}

/** Unit direction of the axis at arc length `s`. */
export function tunnelDirection(t: TunnelRecord, s: number, out = new Vec3d()): Vec3d {
  const { i, f } = locate(t, s);
  return out
    .copy(t.points[i]!)
    .scale(1 - f)
    .addScaled(t.points[i + 1]!, f)
    .normalize();
}

/** The floor's elevation (m) at arc length `s`. */
export function tunnelFloor(t: TunnelRecord, s: number): number {
  const { i, f } = locate(t, s);
  return t.design[i]! + (t.design[i + 1]! - t.design[i]!) * f;
}

/** The planet-centered point (m) on the axis `v` m over the floor at arc length `s`. */
export function tunnelPoint(t: TunnelRecord, s: number, R: number, v = 0): Vec3d {
  return tunnelDirection(t, s).scale(R + tunnelFloor(t, s) + v);
}

/**
 * The frame at arc length `s`: up (radial), forward (level, along increasing s) and right
 * (forward × up), each a unit vector.
 */
export function tunnelFrame(t: TunnelRecord, s: number): { u: Vec3d; f: Vec3d; r: Vec3d } {
  const u = tunnelDirection(t, s);
  const { i } = locate(t, s);
  const f = t.points[i + 1]!.clone().sub(t.points[i]!);
  f.addScaled(u, -f.dot(u)).normalize();
  const r = f.clone().cross(u).normalize();
  return { u, f, r };
}

export interface TorchLayout {
  /** Arc length of the first torch, and the spacing (m). */
  first: number;
  spacing: number;
  count: number;
  /** Side of the first torch: +1 right, −1 left; the next is on the other side. */
  side: number;
}

/**
 * The torches of a bore: `count` evenly spaced, about `TUNNEL.torch` m apart (12–20 m),
 * half a spacing in from each face, alternating sides; a bore shorter than the least
 * spacing has one torch in its middle.
 */
export function torchLayout(t: TunnelRecord): TorchLayout {
  const len = Math.max(0, t.length);
  let count = Math.max(1, Math.round(len / TUNNEL.torch));
  while (count > 1 && len / count < TUNNEL.torchMin) count--;
  while (len / count > TUNNEL.torchMax) count++;
  const spacing = len / count;
  return {
    first: t.portals[0] + spacing / 2,
    spacing: Math.max(spacing, 1e-3),
    count,
    side: (t.link + t.i0) % 2 === 0 ? 1 : -1,
  };
}

/** The plug of tunnel `index`'s entry (`end` 0) or exit (1): its openings open and close together. */
export function mouthPlug(index: number, end: 0 | 1): number {
  return 2 * index + end;
}

/**
 * How far (m) the terrain opens into the hill from a portal's face (`tunnelMouthSegments`): to
 * the seam's hole where the mouth has one (WP-2.96b, `hole` its reach, `seamHoles`) and
 * `TUNNEL.holePast` more, never less than `TUNNEL.open`, which a mouth without one keeps
 * (D-620); never past the other mouth's face. A seamed lining's extrados covers this far and a
 * little more (WP-2.97a, D-635).
 */
export function mouthOpenReach(t: TunnelRecord, hole: number | undefined): number {
  const open =
    hole !== undefined && Number.isFinite(hole)
      ? Math.max(TUNNEL.open, hole + TUNNEL.holePast)
      : TUNNEL.open;
  return Math.min(open, Math.max(1, t.length));
}

/**
 * The openings at each mouth (`world/edits/openings.ts`), plugged by `mouthPlug`: over the walled
 * cutting before the face, boxes between its walls from just over the floor to well over them
 * (kind `cutting`), or, with no cutting, over the apron up to the springing (a box of kind
 * `bore`); then chords from just inside the face `TUNNEL.open` m into the hill in
 * `TUNNEL.chords` pieces, so they bend with a winding bore, each the bore's arched passage.
 */
export function tunnelMouthSegments(
  records: readonly TunnelRecord[],
  R: number,
  holes?: ArrayLike<number>,
): Openings {
  const out = new OpeningList();
  for (const [index, t] of records.entries()) {
    for (const [face, dir] of [
      [t.portals[0], 1],
      [t.portals[1], -1],
    ] as const) {
      const plug = mouthPlug(index, dir === 1 ? 0 : 1);
      const reach = mouthOpenReach(t, holes?.[plug]);
      const n = Math.max(1, Math.round((TUNNEL.chords * reach) / TUNNEL.open));
      const d = reach / n;
      const ap = t.approaches[dir === 1 ? 0 : 1];
      if (ap) {
        for (let q = 0; q + 1 < ap.points.length; q++) {
          const top = Math.min(ap.depth[q]!, ap.depth[q + 1]!);
          if (top <= 0) break;
          const a0 = ap.points[q + 1]!.clone().scale((R + ap.floor[q + 1]!) / R);
          const b0 = ap.points[q]!.clone().scale((R + ap.floor[q]!) / R);
          // The box clears the throat alone: as wide as the cone holds the formation at the
          // face (half the bore plus its margin), not the whole mouth — past that the carved
          // road's edge draws under the paving, and a wider box opens a slot at its edge, on
          // the terrain's backfaces (D-456).
          out.push(
            OPENING_KIND.cutting,
            a0,
            b0,
            t.halfWidth + TUNNEL.holeMargin,
            -(top + CUTTING.above),
            plug,
          );
        }
      } else {
        const outer = Math.max(0, Math.min(t.s.at(-1)!, face - dir * TUNNEL.apron));
        const a0 = tunnelPoint(t, outer, R).scale(1 / R);
        const b0 = tunnelPoint(t, face, R).scale(1 / R);
        out.push(OPENING_KIND.bore, a0, b0, t.halfWidth, -TUNNEL.spring, plug);
      }
      for (let k = 0; k < n; k++) {
        const s0 = face + dir * Math.max(k * d, 0.02);
        const s1 = face + dir * (k + 1) * d;
        const a = tunnelPoint(t, s0, R).scale(1 / R);
        const b = tunnelPoint(t, s1, R).scale(1 / R);
        // The GPU grows an arched passage by OPENING.margin all round, so the chords hold
        // half the bore less the margin and the discard keeps to the bore's own width: at
        // the lining the rough walls stand at it exactly (the rings' jitter fades in from
        // zero), and a wider discard opens a rim past them, on the raw hill's backfaces —
        // the sky showing through the mouth's edge (D-456).
        // Its arch stands `TUNNEL.archInset` m under the lining's extrados, inside the lining's
        // thickness, so the lining always covers the hole's edge (WP-2.97a).
        out.push(
          OPENING_KIND.bore,
          a,
          b,
          t.halfWidth - OPENING.margin,
          TUNNEL.spring - TUNNEL.archInset,
          plug,
        );
      }
    }
  }
  return out.build();
}

/**
 * The layered ground's interiors of `records` (`world/edits/ground.ts`, D-111): each bore's floor
 * along its design line between its faces, its apron (or a short overlap with its cutting) past
 * each face, each cutting's paved floor, and the mouths' openings.
 */
export function tunnelInteriors(
  records: readonly TunnelRecord[],
  R: number,
  holes?: ArrayLike<number>,
): GroundInteriors {
  /** A bore's floor runs this far (m) into the cutting before a face, so the two overlap. */
  const overlap = 0.5;
  const bores: BoreInterior[] = records.map((t) => ({
    points: t.points,
    floor: t.design,
    s: t.s,
    halfWidth: t.halfWidth,
    spring: TUNNEL.spring,
    faces: t.portals,
    aprons: [t.approaches[0] ? overlap : TUNNEL.apron, t.approaches[1] ? overlap : TUNNEL.apron],
    apronHalfWidths: [0, 1].map((e) =>
      t.approaches[e] ? t.halfWidth : t.halfWidth + TUNNEL.apronSide,
    ) as [number, number],
    pave: TUNNEL.pave,
  }));
  const cuttings: CuttingInterior[] = records.flatMap((t) =>
    t.approaches
      .filter((ap): ap is MouthApproach => ap !== null && ap.points.length > 1)
      .map((ap) => ({
        points: ap.points,
        floor: ap.floor,
        halfWidth: ap.halfWidth,
        pave: TUNNEL.pave,
      })),
  );
  return { bores, cuttings, openings: tunnelMouthSegments(records, R, holes) };
}

/**
 * The bores' rock holds of `records` (`world/edits/boreHold.ts`, WP-2.89): over each tube
 * the drawn ground is held to the crown plus a margin of rock, so the synthesized tiles'
 * gullies and ridges — which the bore's siting cannot see — never hang the tube out of
 * the flank.
 */
export function boreHolds(records: readonly TunnelRecord[]): BoreHoldEdit[] {
  return records.map((t) => {
    const points = new Float64Array(t.points.length * 3);
    t.points.forEach((p, i) => points.set([p.x, p.y, p.z], i * 3));
    return {
      points,
      elevation: Float64Array.from(t.design),
      s: Float64Array.from(t.s),
      portals: [t.portals[0]!, t.portals[1]!],
      halfWidth: t.halfWidth,
      crown: crownHeight(t.halfWidth),
    };
  });
}

/** Where a point lies in a tunnel's frame (`tunnelPlace`). */
export interface TunnelPlace {
  /** Arc length (m) along the design line. */
  s: number;
  /** Offset (m) from the axis to the right (`tunnelFrame`'s r), and height (m) over the floor. */
  lateral: number;
  height: number;
}

/**
 * Where planet-centered point `p` (m) lies in tunnel `t`'s frame, by the segment of its line
 * whose domain holds it nearest the axis (`planes`: `linePlanes(t.points)`, ground.ts); null
 * outside every segment's domain. Past the line's ends it reads nothing.
 */
export function tunnelPlace(
  t: TunnelRecord,
  planes: readonly Readonly<Vec3d>[],
  p: Readonly<Vec3d>,
  R: number,
): TunnelPlace | null {
  const r = p.length();
  if (r <= 0) return null;
  const d = p.clone().scale(1 / r);
  let best: { i: number; t: number; lateral: number } | null = null;
  for (let i = 0; i + 1 < t.points.length; i++) {
    const at = onLine(t.points, planes, i, d, R);
    if (at && (!best || at.lateral < best.lateral)) best = { i, t: at.t, lateral: at.lateral };
  }
  if (!best) return null;
  const { i } = best;
  const s = t.s[i]! + (t.s[i + 1]! - t.s[i]!) * best.t;
  const floor = t.design[i]! + (t.design[i + 1]! - t.design[i]!) * best.t;
  const axis = tunnelPoint(t, s, R);
  const side = p.clone().sub(axis).dot(tunnelFrame(t, s).r) >= 0 ? 1 : -1;
  return { s, lateral: side * best.lateral, height: r - R - floor };
}

/**
 * A bore's cutter at one mouth (WP-2.96a, D-498): its profile (the kit's, `profileHeight`, its
 * floor `CUTTER.below` m under the design) swept from the face of portal `end` (0 the entry, 1
 * the exit) `reach` m into the hill or to the other face, sampled as D-260's chords — stations
 * at the record's own points and no more than `CUTTER.chord` m apart, on the kit's floor line
 * (`tunnelPoint`) — capped at the face and open beyond, unless it reaches the other face.
 */
export function boreCutter(
  t: TunnelRecord,
  end: 0 | 1,
  R: number,
  reach = BORE_CUTTER_REACH,
): ChordCutter {
  const { stations, closed } = boreCutterStations(t, end, reach);
  const floor = stations.map((s) => tunnelPoint(t, s, R));
  return new ChordCutter(floor, archProfile(t.halfWidth, TUNNEL.spring), closed);
}

/**
 * The arc lengths of a mouth's cutter's stations (`boreCutter`), from the face inward: its
 * chord `i` runs from station `i` to station `i + 1`, so a cutter's station `sigma`
 * (`ChordCutter.locate`) is arc length `cutterArc(stations, sigma)`. `closed` when the cutter
 * reaches the other face (capped there).
 */
export function boreCutterStations(
  t: TunnelRecord,
  end: 0 | 1,
  reach = BORE_CUTTER_REACH,
): { stations: number[]; closed: boolean } {
  const face = t.portals[end];
  const dir = end === 0 ? 1 : -1;
  const other = t.portals[end === 0 ? 1 : 0];
  const span = Math.min(reach, Math.abs(other - face));
  const far = face + dir * span;
  // The record's own points between the face and the cutter's end, then chords of at most 8 m.
  const knots = [face];
  const inner = t.s.filter((s) => (s - face) * dir > 1e-6 && (far - s) * dir > 1e-6);
  if (dir < 0) inner.reverse();
  knots.push(...inner, far);
  const stations: number[] = [face];
  for (let k = 0; k + 1 < knots.length; k++) {
    const a = knots[k]!;
    const b = knots[k + 1]!;
    const n = Math.max(1, Math.ceil(Math.abs(b - a) / CUTTER.chord));
    for (let m = 1; m <= n; m++) stations.push(a + ((b - a) * m) / n);
  }
  return { stations, closed: span >= Math.abs(other - face) - 1e-6 };
}

/** Arc length (m) at a cutter's station `sigma` (`boreCutterStations`), extrapolated past its ends. */
export function cutterArc(stations: readonly number[], sigma: number): number {
  const n = stations.length - 1;
  const i = Math.min(n - 1, Math.max(0, Math.floor(sigma)));
  return stations[i]! + (stations[i + 1]! - stations[i]!) * (sigma - i);
}

/** A cutter's station (`cutterArc`'s inverse) at arc length `s`, extrapolated past its ends. */
export function cutterStation(stations: readonly number[], s: number): number {
  const n = stations.length - 1;
  const dir = stations[n]! >= stations[0]! ? 1 : -1;
  let i = 0;
  while (i < n - 1 && (s - stations[i + 1]!) * dir > 0) i++;
  const a = stations[i]!;
  const b = stations[i + 1]!;
  return i + (s - a) / (b - a);
}

/** How far into the hill a mouth's cutter reaches (m): past any hole a mouth's surface leaves. */
export const BORE_CUTTER_REACH = 80;

/**
 * Where portal `end`'s seam is traced from: the bore's axis half a meter in from the face, on the
 * floor's plan, the raster's first axis into the hill.
 */
export function portalSeamStart(t: TunnelRecord, end: 0 | 1): SeamStart {
  const face = t.portals[end];
  const dir = end === 0 ? 1 : -1;
  const { f } = tunnelFrame(t, face);
  return { dir: tunnelDirection(t, face + dir * 0.5), axis: f.scale(dir) };
}

/** A portal's traced seam and its record (WP-2.96a): `null` when no hole opens at the mouth. */
export function portalSeam(
  t: TunnelRecord,
  index: number,
  end: 0 | 1,
  R: number,
  height: SeamHeight,
): { trace: SeamTrace; seam: Seam; cutter: ChordCutter; start: SeamStart } | null {
  const cutter = boreCutter(t, end, R);
  const start = portalSeamStart(t, end);
  const trace = traceSeam(cutter, height, start, R);
  if (!trace) return null;
  return {
    trace,
    seam: seamFromTrace(trace, mouthPlug(index, end), { kind: 'tunnel', ref: index }, 'opening', [
      SEAM.levels[0],
      SEAM.levels[1],
    ]),
    cutter,
    start,
  };
}

/**
 * How far portal `end`'s seam reaches into the hill (m along the bore from the face): its
 * furthest vertex, found in the bore's cutter (`ChordCutter.locate`). WP-2.96b cuts the
 * mouth's openings (the discard) to it and builds the lining to it.
 */
export function portalSeamReach(t: TunnelRecord, end: 0 | 1, R: number, seam: Seam): number {
  const { stations } = boreCutterStations(t, end);
  const cutter = boreCutter(t, end, R);
  const face = t.portals[end];
  const dir = end === 0 ? 1 : -1;
  const p = new Vec3d();
  let reach = 0;
  for (let k = 0; k < seam.vertices.length / 3; k++) {
    const { sigma } = cutter.locate(seamPoint(seam, k, p));
    reach = Math.max(reach, (cutterArc(stations, sigma) - face) * dir);
  }
  return reach;
}

/**
 * Every portal's hole reach (`portalSeamReach`), by portal (`mouthPlug`): NaN where a portal has
 * no seam. `seams` are the world's (`bakeSeams`), each keyed by its id, the portal.
 */
export function seamHoles(
  records: readonly TunnelRecord[],
  R: number,
  seams: readonly Seam[],
): Float64Array {
  const out = new Float64Array(2 * records.length).fill(NaN);
  for (const seam of seams) {
    if (seam.owner.kind !== 'tunnel' || seam.kind !== 'opening') continue;
    const t = records[seam.owner.ref];
    if (!t || seam.id < 0 || seam.id >= out.length) continue;
    out[seam.id] = portalSeamReach(t, (seam.id & 1) as 0 | 1, R, seam);
  }
  return out;
}
