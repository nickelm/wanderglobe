/**
 * The carved tunnels the world view draws (D-100, D-102), from the alignment record:
 * one per run of `Tunnel` points, along the road's design line (the bore's floor),
 * winding with its plan.
 *
 * - **Portals.** Each mouth's portal face stands where the open cutting ends: the
 *   corridor edit of the road on the ground ends in a cone round its last point,
 *   rising from the formation's edge at the cut bank's slope, so the face stands as far
 *   in as the formation's round end still holds the opening's full width (the jambs'
 *   feet stand in the cone). A mouth with no corridor beside it (a bridge, an unrouted
 *   piece) has its face at the run's end point.
 * - **The bore** runs from face to face, `TUNNEL.margin` m wider than the road, walls
 *   rising `TUNNEL.spring` m to a flattened round arch.
 * - **Torches** on the walls every 12–20 m, alternating sides (`torchLayout`).
 * - **Mouths in the terrain** (`tunnelMouthSegments`): from each face, chords along the
 *   bore `TUNNEL.open` m into the hill, inside which the terrain's fragment shader
 *   discards the ground (`RoadShading.tunnelHole`), so the bore shows and can be
 *   entered. Further in, the ground stands above the roof (a tunnel cuts more than
 *   TUNNEL_CUT m).
 *
 * Arc lengths `s` are measured along the design line in three dimensions from the run's
 * first point (the neighbor on the ground before it). Pure: no three.js.
 */
import { Vec3d } from '../../../core/vec3d';
import { STRUCTURE } from '../../../world/networks/alignment';
import { alignedPoint, structureRuns } from '../../../world/networks/alignments';
import type { Alignments } from '../../../world/networks/alignments';
import { CLASS_KEYS, UNROUTED } from '../../../world/networks/link';
import type { RiverSegments } from '../../../world/riverIndex';
import { FORMATION_HALF_WIDTH } from '../../../world/networks/pieces';
import { ROAD_WIDTH } from '../../../world/graph/graph';

/** The tunnels' proportions and spacings (m). */
export const TUNNEL = {
  /** The bore is this much wider than its road. */
  margin: 3,
  /** Walls rise this far from the floor to the arch's springing. */
  spring: 3.2,
  /** The arch rises at most this far over the springing (a flattened round arch). */
  rise: 2.8,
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
  /** The opening is this much larger than the bore all round. */
  holeMargin: 0.3,
} as const;

/** Mouth chords reach this share of their length past their ends, so their joints leave no gap. */
export const MOUTH_OVERLAP = 0.02;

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
}

/** The crown's height over the floor (m) of a bore `halfWidth` m wide at the floor. */
export function crownHeight(halfWidth: number): number {
  return TUNNEL.spring + Math.min(TUNNEL.rise, halfWidth);
}

/**
 * The height of the bore's profile (its wall or arch) over the floor at `lateral` m from
 * its axis; −1 beyond the wall.
 */
export function profileHeight(halfWidth: number, lateral: number): number {
  const x = Math.abs(lateral) / halfWidth;
  if (x > 1) return -1;
  return TUNNEL.spring + Math.min(TUNNEL.rise, halfWidth) * Math.sqrt(1 - x * x);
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
      const road = ROAD_WIDTH[isMain ? 0 : 1]!;
      // The corridor before the run ends at its first tunnel point, the one after starts at
      // the run's last point: each in a cone whose foot lies a formation half-width further on.
      const halfWidth = (road + TUNNEL.margin) / 2;
      // Where the formation's round end still holds the opening's width: the face.
      const foot = (q: number) =>
        Math.sqrt(Math.max(0, formation(q) ** 2 - (halfWidth + TUNNEL.holeMargin) ** 2));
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
      };
      rec.center = tunnelDirection(rec, (sIn + sOut) / 2);
      out.push(rec);
    }
  }
  return out;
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

/**
 * The chords along which the terrain opens at each mouth, in RiverSegments' 8-field layout:
 * (a.xyz, b.xyz, half-width, spring), where a and b are the floor's planet-centered points
 * divided by the radius: unit directions scaled by 1 + elevation / R. Each runs from just
 * inside a portal face `TUNNEL.open` m into the hill in `TUNNEL.chords` pieces, so it bends
 * with a winding bore.
 */
export function tunnelMouthSegments(records: readonly TunnelRecord[], R: number): RiverSegments {
  const data: number[] = [];
  for (const t of records) {
    for (const [face, dir] of [
      [t.portals[0], 1],
      [t.portals[1], -1],
    ] as const) {
      // Never past the other mouth's face.
      const reach = Math.min(TUNNEL.open, Math.max(1, t.length));
      const n = Math.max(1, Math.round((TUNNEL.chords * reach) / TUNNEL.open));
      const d = reach / n;
      for (let k = 0; k < n; k++) {
        const s0 = face + dir * Math.max(k * d, 0.02);
        const s1 = face + dir * (k + 1) * d;
        const a = tunnelPoint(t, s0, R).scale(1 / R);
        const b = tunnelPoint(t, s1, R).scale(1 / R);
        data.push(a.x, a.y, a.z, b.x, b.y, b.z, t.halfWidth, TUNNEL.spring);
      }
    }
  }
  return { count: data.length / 8, data: Float64Array.from(data) };
}

/**
 * Whether a planet-centered point (m) lies where the terrain opens at a mouth: within a
 * chord's span along it, over the floor less a meter and under the bore's profile, both
 * grown by `TUNNEL.holeMargin`. The CPU twin of `RoadShading.tunnelHole`.
 */
export function insideMouth(seg: RiverSegments, i: number, p: Readonly<Vec3d>, R: number): boolean {
  const o = i * (seg.fields ?? 8);
  const A = new Vec3d(seg.data[o]!, seg.data[o + 1]!, seg.data[o + 2]!).scale(R);
  const B = new Vec3d(seg.data[o + 3]!, seg.data[o + 4]!, seg.data[o + 5]!).scale(R);
  const half = seg.data[o + 6]!;
  const ab = B.clone().sub(A);
  const t = p.clone().sub(A).dot(ab) / Math.max(ab.lengthSq(), 1e-9);
  if (t < -MOUTH_OVERLAP || t > 1 + MOUTH_OVERLAP) return false;
  const c = A.clone().addScaled(ab, t);
  const r = p.clone().sub(c);
  const up = c.clone().normalize();
  const v = r.dot(up);
  const lateral = r.addScaled(up, -v).length();
  const m = TUNNEL.holeMargin;
  if (lateral > half + m || v < -1) return false;
  return v < profileHeight(half, Math.min(lateral, half)) + m;
}
