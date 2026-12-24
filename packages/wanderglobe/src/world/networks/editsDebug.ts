/**
 * The edits' debug view (WP-2.91, P-042's _Debug views_; `?debug=edits` in the app,
 * `DEBUG=edits` in the render preview): line work draped over the final ground round a
 * point, for the renderer's debug layer to draw as it is.
 *
 * - **Footprints** of the corridors, by class: the formation's edges, where the fade begins
 *   and where the reach ends (the iso-lines of the distance that decide the weight).
 * - **Catch lines**: per station and side, where the bank first meets the unedited ground;
 *   a station whose bank never meets it before the fade begins is marked (P-042's defect 3,
 *   the forced fade).
 * - **Seams**: the openings' volumes where the ground is discarded today (the cutting's boxes
 *   and the passages at each portal, D-260), as wireframes; and the seam curves where the
 *   openings' cutters meet the final surface (WP-2.96a, `seamDebugLines`), as lines with their
 *   vertices dotted.
 * - **Classes**: the colors of the corridors (main orange, local yellow, mountain road
 *   magenta, track tan, a tunnel mouth's cone red), the bores' holds green, the mouths'
 *   terraform blue.
 * - **The checks' hits**: marks handed in (spikes, steps, raised channels, green faces),
 *   as upright posts.
 *
 * Pure: no three.js; the positions are float32 relative to an anchor (Rule 4).
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import type { EditSurfaces } from '../edits/checks';
import type { WorldSeed } from '../../core/rng';
import type { CorridorEdit } from '../edits/corridor';
import { OPENING, OPENING_FIELDS } from '../edits/openings';
import type { Openings } from '../edits/openings';
import { BORE_HOLD } from '../edits/boreHold';
import type { BoreHoldEdit } from '../edits/boreHold';
import type { MouthEdit } from '../edits/mouth';
import { alignmentCorridors, mouthTerraform } from './alignments';
import type { Alignments } from './alignments';
import { boreHolds, tunnelMouthSegments, tunnelRecords } from './tunnels';
import { seamLoops, seamPoint } from '../edits/seams';
import type { Seam } from '../edits/seams';

/** Line segments relative to an anchor: positions xyz per vertex, two per segment, colors rgb. */
export interface DebugLines {
  anchor: Vec3d;
  positions: Float32Array;
  colors: Float32Array;
}

/** A check's hit to mark. */
export interface DebugMark {
  dir: Readonly<Vec3d>;
  kind: 'spike' | 'step' | 'channel' | 'material' | 'fidelity' | 'forcedFade';
}

type RGB = readonly [number, number, number];

/** The debug view's colors. */
export const EDITS_DEBUG_COLORS: {
  byPriority: Record<number, RGB>;
  catch: RGB;
  seam: RGB;
  /** A seam curve (WP-2.96a). */
  curve: RGB;
  hold: RGB;
  mouth: RGB;
  marks: Record<DebugMark['kind'], RGB>;
} = {
  // CLASS_PRIORITY: main 4, local 2, mountain road 1, track 0; MOUTH.priority 8.
  byPriority: {
    8: [1, 0.1, 0.1],
    4: [1, 0.55, 0.05],
    2: [1, 0.95, 0.2],
    1: [0.95, 0.25, 0.95],
    0: [0.8, 0.65, 0.45],
  },
  catch: [0.1, 0.95, 1],
  seam: [1, 1, 1],
  curve: [1, 0.1, 0.85],
  hold: [0.2, 0.9, 0.3],
  mouth: [0.3, 0.45, 1],
  marks: {
    spike: [1, 0, 0],
    step: [1, 0.5, 0],
    channel: [0, 0.4, 1],
    material: [0.7, 0.2, 1],
    fidelity: [1, 0, 0.6],
    forcedFade: [1, 1, 0],
  },
};

/** The view's figures (m). */
export const EDITS_DEBUG = {
  /** Lines stand this far over the final ground. */
  lift: 0.4,
  /** The catch line is searched for this far apart across the bank. */
  catchStep: 1,
  /** The marks' posts are this tall. */
  post: 8,
} as const;

/** The edits of a world, prepared for drawing round a point. */
export class EditsDebug {
  private readonly corridors: CorridorEdit[];
  private readonly openings: Openings;
  private readonly holds: BoreHoldEdit[];
  private readonly mouths: MouthEdit[];

  constructor(
    al: Alignments,
    private readonly radius: number,
    seed: WorldSeed | null,
  ) {
    this.corridors = alignmentCorridors(al, seed);
    const records = tunnelRecords(al);
    this.openings = tunnelMouthSegments(records, radius);
    this.holds = boreHolds(records);
    this.mouths = mouthTerraform(al);
  }

  /** The lines within `range` m of `center`, draped over `surf.final`, with `marks`. */
  lines(
    center: Readonly<Vec3d>,
    range: number,
    surf: EditSurfaces,
    marks: readonly DebugMark[] = [],
  ): DebugLines {
    const R = this.radius;
    const cosRange = exact.cos(range / R);
    const pos: number[] = [];
    const col: number[] = [];
    const anchor = new Vec3d(center.x, center.y, center.z)
      .normalize()
      .scale(R + surf.final(center));
    const put = (d: Readonly<Vec3d>, alt: number, c: RGB) => {
      const r = R + alt;
      pos.push(d.x * r - anchor.x, d.y * r - anchor.y, d.z * r - anchor.z);
      col.push(c[0], c[1], c[2]);
    };
    const draped = (d: Readonly<Vec3d>) => surf.final(d) + EDITS_DEBUG.lift;
    const segment = (a: Readonly<Vec3d>, b: Readonly<Vec3d>, c: RGB, za?: number, zb?: number) => {
      put(a, za ?? draped(a), c);
      put(b, zb ?? draped(b), c);
    };
    const inRange = (d: Readonly<Vec3d>) =>
      d.x * center.x + d.y * center.y + d.z * center.z >= cosRange;
    const offset = (p: Readonly<Vec3d>, side: Readonly<Vec3d>, o: number) =>
      p
        .clone()
        .addScaled(side, o / R)
        .normalize();
    const dim = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

    // The corridors: formation edges, the fade's start, the reach; the catch lines.
    for (const c of this.corridors) {
      const color = EDITS_DEBUG_COLORS.byPriority[c.priority] ?? [1, 1, 1];
      const n = c.elevation.length;
      const pts: Vec3d[] = [];
      for (let i = 0; i < n; i++)
        pts.push(new Vec3d(c.points[i * 3]!, c.points[i * 3 + 1]!, c.points[i * 3 + 2]!));
      const fade = Math.min(c.fade, c.reach - c.halfWidth);
      const rings = [
        { o: c.halfWidth, c: color },
        { o: c.reach - fade, c: dim(color, 0.6) },
        { o: c.reach, c: dim(color, 0.35) },
      ];
      let prevSide: Vec3d | null = null;
      let prevCatch: [number | null, number | null] = [null, null];
      for (let i = 0; i < n; i++) {
        const p = pts[i]!;
        if (!inRange(p)) {
          prevSide = null;
          prevCatch = [null, null];
          continue;
        }
        const t = pts[Math.min(n - 1, i + 1)]!.clone().sub(pts[Math.max(0, i - 1)]!);
        const side = t.cross(p).normalize();
        // The catch line on either side: the first offset where the bank meets the ground.
        const catchAt: [number | null, number | null] = [null, null];
        for (const [k, sgn] of [
          [0, -1],
          [1, 1],
        ] as const) {
          for (let e = 0; c.halfWidth + e <= c.reach - fade; e += EDITS_DEBUG.catchStep) {
            const h = surf.base(offset(p, side, sgn * (c.halfWidth + e)));
            if (h >= c.elevation[i]! - e / c.fillRun && h <= c.elevation[i]! + e / c.cutRun) {
              catchAt[k] = c.halfWidth + e;
              break;
            }
          }
          if (catchAt[k] === null)
            marks = [
              ...marks,
              { dir: offset(p, side, sgn * (c.reach - fade)), kind: 'forcedFade' },
            ];
        }
        if (prevSide && i > 0) {
          const q = pts[i - 1]!;
          for (const r of rings)
            for (const sgn of [-1, 1])
              segment(offset(q, prevSide, sgn * r.o), offset(p, side, sgn * r.o), r.c);
          for (const [k, sgn] of [
            [0, -1],
            [1, 1],
          ] as const) {
            const a0 = prevCatch[k];
            const b0 = catchAt[k];
            if (a0 !== null && b0 !== null)
              segment(
                offset(q, prevSide, sgn * a0),
                offset(p, side, sgn * b0),
                EDITS_DEBUG_COLORS.catch,
              );
          }
        }
        prevSide = side;
        prevCatch = catchAt;
      }
    }

    // The bores' holds: the cap's radius and its reach, parallel to the line between the ramps.
    for (const b of this.holds) {
      const n = b.elevation.length;
      const inner = b.halfWidth + BORE_HOLD.capExtra;
      const outer = inner + BORE_HOLD.fade;
      let prev: { p: Vec3d; side: Vec3d } | null = null;
      for (let i = 0; i < n; i++) {
        const p = new Vec3d(b.points[i * 3]!, b.points[i * 3 + 1]!, b.points[i * 3 + 2]!);
        const s = b.s[i]!;
        if (
          !inRange(p) ||
          s < b.portals[0] + BORE_HOLD.alongFade ||
          s > b.portals[1] - BORE_HOLD.alongFade
        ) {
          prev = null;
          continue;
        }
        const at = (q: number) =>
          new Vec3d(b.points[q * 3]!, b.points[q * 3 + 1]!, b.points[q * 3 + 2]!);
        const side = at(Math.min(n - 1, i + 1))
          .sub(at(Math.max(0, i - 1)))
          .cross(p)
          .normalize();
        if (prev)
          for (const o of [-outer, -inner, inner, outer])
            segment(
              offset(prev.p, prev.side, o),
              offset(p, side, o),
              dim(EDITS_DEBUG_COLORS.hold, Math.abs(o) === inner ? 1 : 0.5),
            );
        prev = { p, side };
      }
    }

    // The mouths' terraform: the rim where the shoulder starts to fade across the road.
    for (const m of this.mouths) {
      if (!inRange(m.apex)) continue;
      const r = m.halfWidth + m.skirt;
      const up = new Vec3d(m.apex.x, m.apex.y, m.apex.z);
      const east = m.axis.clone().cross(up).normalize();
      const fwd = m.axis.clone();
      let prev: Vec3d | null = null;
      for (let k = 0; k <= 48; k++) {
        const a = (k / 48) * 2 * Math.PI;
        const d = up
          .clone()
          .addScaled(fwd, (r * exact.cos(a)) / R)
          .addScaled(east, (r * exact.sin(a)) / R)
          .normalize();
        if (prev) segment(prev, d, EDITS_DEBUG_COLORS.mouth);
        prev = d;
      }
    }

    // The seams of today: the openings' volumes (boxes and passages) as wireframes.
    const F = this.openings.fields ?? OPENING_FIELDS;
    const od = this.openings.data;
    for (let k = 0; k < this.openings.count; k++) {
      const o = k * F;
      const a = new Vec3d(od[o]!, od[o + 1]!, od[o + 2]!);
      const b = new Vec3d(od[o + 3]!, od[o + 4]!, od[o + 5]!);
      const ua = a.clone().normalize();
      if (!inRange(ua)) continue;
      const ub = b.clone().normalize();
      const za = (a.length() - 1) * R;
      const zb = (b.length() - 1) * R;
      const hw = od[o + 6]!;
      const roof = od[o + 7]!;
      const side = ub.clone().sub(ua).cross(ua).normalize();
      const passage = roof > 0;
      const w = passage ? hw + OPENING.margin : hw;
      const bottom = passage ? -OPENING.below : OPENING.frontFloor;
      const top = passage ? roof + Math.min(OPENING.rise, hw) + OPENING.margin : -roof;
      const corners = (u: Vec3d, z: number, h: number) =>
        [-w, w].map((x) => ({ d: offset(u, side, x), z: z + h }));
      for (const h of [bottom, top]) {
        const [a0, a1] = corners(ua, za, h);
        const [b0, b1] = corners(ub, zb, h);
        segment(a0!.d, b0!.d, EDITS_DEBUG_COLORS.seam, a0!.z, b0!.z);
        segment(a1!.d, b1!.d, EDITS_DEBUG_COLORS.seam, a1!.z, b1!.z);
        segment(a0!.d, a1!.d, EDITS_DEBUG_COLORS.seam, a0!.z, a1!.z);
        segment(b0!.d, b1!.d, EDITS_DEBUG_COLORS.seam, b0!.z, b1!.z);
      }
      for (const [u, z] of [
        [ua, za],
        [ub, zb],
      ] as const)
        for (const x of [-w, w]) {
          const d = offset(u, side, x);
          segment(d, d, EDITS_DEBUG_COLORS.seam, z + bottom, z + top);
        }
    }

    // The checks' hits: upright posts.
    for (const m of marks) {
      if (!inRange(m.dir)) continue;
      const z = surf.final(m.dir);
      const c = EDITS_DEBUG_COLORS.marks[m.kind];
      segment(m.dir, m.dir, c, z, z + EDITS_DEBUG.post);
    }
    return { anchor, positions: Float32Array.from(pos), colors: Float32Array.from(col) };
  }
}

/**
 * The seam curves of `seams` within `range` m of `at` (WP-2.96a): each loop's edges, lifted
 * `lift` m off the surface so the ground does not hide them, and a tick `tick` m tall at every
 * vertex (P-042's debug view: seams as lines with their vertices dotted).
 */
export function seamDebugLines(
  seams: readonly Seam[],
  at: Readonly<Vec3d>,
  range: number,
  R: number,
  lift = 0.03,
  tick = 0.12,
): DebugLines {
  const dir = at.clone().normalize();
  const pos: number[] = [];
  const col: number[] = [];
  const c = EDITS_DEBUG_COLORS.curve;
  const push = (p: Readonly<Vec3d>) => {
    pos.push(p.x - anchor.x, p.y - anchor.y, p.z - anchor.z);
    col.push(c[0], c[1], c[2]);
  };
  const up = (p: Vec3d, h: number) => p.clone().addScaled(p.clone().normalize(), h);
  // The lines' anchor: the first seam's in range, near them all (float32 offsets, Rule 4).
  const near = seams.filter((s) => s.anchor.clone().normalize().distanceTo(dir) * R <= range);
  const anchor = near[0]?.anchor.clone() ?? dir.clone().scale(R);
  for (const s of near) {
    for (const [i0, i1] of seamLoops(s)) {
      for (let k = i0; k < i1; k++) {
        const p = up(seamPoint(s, k), lift);
        const q = up(seamPoint(s, k + 1 < i1 ? k + 1 : i0), lift);
        push(p);
        push(q);
        push(p);
        push(up(p, tick));
      }
    }
  }
  return { anchor, positions: Float32Array.from(pos), colors: Float32Array.from(col) };
}
