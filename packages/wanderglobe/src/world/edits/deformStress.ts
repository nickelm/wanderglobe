/**
 * The deformation brushes' stress set (WP-2.101a): every brush at its bounds (`BRUSH_LIMITS`,
 * its reach shortened where the move would pass `DEFORM.maxMove`), all five overlapping round
 * one center, with a pin (a river's capsule) through them; and since WP-2.101b a baked page of a
 * general field over them all (`stressPage`), applied last. The folding check runs on it in the
 * tests and `tools/deform.preview.ts` draws it. Pure: no three.js.
 */
import * as exact from '../../core/exact';
import type { Vec3d } from '../../core/vec3d';
import { bakePage, BRUSH_LIMITS, DEFORM, greatestMove, pageOperator } from './deform';
import type { DeformBrush, DeformOperator, DeformPage, DeformPin } from './deform';
import { offsetPoint } from './frame';

/** The share of each limit the stress set takes (just inside it). */
export const STRESS_SHARE = 0.999;

/** A record of `brush` at its limit, its reach `reach` m or shorter so it moves at most the most allowed. */
export function atLimit(
  brush: DeformBrush,
  footprint: DeformOperator['footprint'],
  reach: number,
  ref: number,
): DeformOperator {
  const x = BRUSH_LIMITS[brush] * STRESS_SHARE;
  const make = (rb: number): DeformOperator => ({
    brush,
    footprint,
    reach: rb,
    amount: brush === 'push' || brush === 'pull' ? x * rb : x,
    priority: ref,
    source: { kind: 'test', ref },
  });
  const m = greatestMove(make(reach));
  return m > DEFORM.maxMove ? make((reach * DEFORM.maxMove) / m) : make(reach);
}

/**
 * The stress set's general field (WP-2.101b): no brush's shape — a valley's floor bent sideways
 * in two waves across it and its sides drawn along it, a smooth bump of `PAGE_STRESS.radius` m
 * round the center fading it to nothing, flowed for a unit of time and baked at 12 m (`bakePage`).
 * Its greatest move is about `PAGE_STRESS.amount` m, its stretch within 0.7 to 1.35.
 */
export const PAGE_STRESS = { radius: 450, amount: 26, wave: 300, half: 480 };
export function stressPage(center: Readonly<Vec3d>): DeformPage {
  const { radius, amount, wave } = PAGE_STRESS;
  return bakePage(center, PAGE_STRESS.half, (e, n) => {
    const r2 = (e * e + n * n) / (radius * radius);
    if (r2 >= 1) return [0, 0];
    const b = (1 - r2) * (1 - r2);
    return [
      amount * b * exact.sin((Math.PI * n) / wave),
      0.35 * amount * b * exact.cos((Math.PI * e) / wave),
    ];
  });
}

/**
 * The stress set round `center` (unit direction) on a planet of radius `R` (m); with `page` (the
 * default) the baked general field over the five brushes.
 */
export function deformStressSet(
  center: Readonly<Vec3d>,
  R: number,
  opts: { page?: boolean } = {},
): { ops: DeformOperator[]; pins: DeformPin[] } {
  const at = (along: number, across: number, heading = 0.4) =>
    offsetPoint(center, heading, along, across, R);
  // A gentle S-bend for the push: 600 m, its radius of curvature over 300 m.
  const pts: number[] = [];
  for (let s = -300; s <= 300; s += 15) {
    const p = at(s, 25 * exact.sin(s / 150));
    pts.push(p.x, p.y, p.z);
  }
  const ops: DeformOperator[] = [
    atLimit('push', { kind: 'spline', points: Float64Array.from(pts) }, 30, 0),
    atLimit('pull', { kind: 'capsule', a: at(-40, -200, 1.4), b: at(40, 200, 1.4) }, 40, 1),
    atLimit(
      'pinch',
      { kind: 'disc', center: at(30, 20), axis: at(40, 20).sub(at(30, 20)).normalize() },
      250,
      2,
    ),
    atLimit('swell', { kind: 'disc', center: at(-40, -30) }, 220, 3),
    atLimit('twist', { kind: 'disc', center: at(10, -10) }, 200, 4),
  ];
  if (opts.page ?? true) ops.push(pageOperator(stressPage(center), 5, 5));
  // A river through the set, pinned with a fade wide enough for the moves (D-645).
  const pins: DeformPin[] = [
    { kind: 'capsule', a: at(-300, 120, 2.2), b: at(300, 120, 2.2), radius: 6, fade: 800 },
  ];
  return { ops, pins };
}

/** The sample records a tool or the app's `?deform=` puts over a real tile (WP-2.101b). */
export const DEFORM_SAMPLES = ['stress', 'push', 'pinch', 'page'] as const;
export type DeformSample = (typeof DEFORM_SAMPLES)[number];

/**
 * A sample of layer 0 round `center` (WP-2.101b): `stress`, the stress set with its page and river
 * pin; `push`, one push at its bound along a 600 m line at `heading` (rad), reach 400 m, so a bank
 * moves 30 m; `pinch`, one pinch at its bound across that heading, reach 250 m; `page`, the stress
 * set's page alone. No world makes records yet: these stand in for WP-2.103's and WP-2.104's.
 */
export function deformSample(
  kind: DeformSample,
  center: Readonly<Vec3d>,
  R: number,
  heading = 0,
): { deform: DeformOperator[]; pins: DeformPin[] } {
  if (kind === 'stress') {
    const s = deformStressSet(center, R);
    return { deform: s.ops, pins: s.pins };
  }
  if (kind === 'page') return { deform: [pageOperator(stressPage(center), 0, 0)], pins: [] };
  if (kind === 'push') {
    const a = offsetPoint(center, heading, -300, 0, R);
    const b = offsetPoint(center, heading, 300, 0, R);
    return { deform: [atLimit('push', { kind: 'capsule', a, b }, 400, 0)], pins: [] };
  }
  const axis = offsetPoint(center, heading, 10, 0, R).sub(center).normalize();
  return {
    deform: [atLimit('pinch', { kind: 'disc', center, axis }, 250, 0)],
    pins: [],
  };
}
