/**
 * The deformation brushes' stress set (WP-2.101a): every brush at its bounds (`BRUSH_LIMITS`,
 * its reach shortened where the move would pass `DEFORM.maxMove`), all five overlapping round
 * one center, with a pin (a river's capsule) through them; the folding check runs on it in the
 * tests and `tools/deform.preview.ts` draws it. Pure: no three.js.
 */
import type { Vec3d } from '../../core/vec3d';
import { BRUSH_LIMITS, DEFORM, greatestMove } from './deform';
import type { DeformBrush, DeformOperator, DeformPin } from './deform';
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

/** The stress set round `center` (unit direction) on a planet of radius `R` (m). */
export function deformStressSet(
  center: Readonly<Vec3d>,
  R: number,
): { ops: DeformOperator[]; pins: DeformPin[] } {
  const at = (along: number, across: number, heading = 0.4) =>
    offsetPoint(center, heading, along, across, R);
  // A gentle S-bend for the push: 600 m, its radius of curvature over 300 m.
  const pts: number[] = [];
  for (let s = -300; s <= 300; s += 15) {
    const p = at(s, 25 * Math.sin(s / 150));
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
  // A river through the set, pinned with a fade wide enough for the moves (D-645).
  const pins: DeformPin[] = [
    { kind: 'capsule', a: at(-300, 120, 2.2), b: at(300, 120, 2.2), radius: 6, fade: 800 },
  ];
  return { ops, pins };
}
