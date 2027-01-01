/**
 * Where one that roams is (WP-3.22c). Nobody computes an animal while the hero is far: its round is a line
 * in the land and its place on it follows from the time, so that it has gone on meanwhile, can be tracked,
 * and comes to life where it then is.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { Triple } from '../../history/homes';
import type { Haunt } from './haunts';
import { span } from './near';

/** The place of a haunt at `time` (s): its own, or that on its round. */
export function placeAt(h: Pick<Haunt, 'dir' | 'beat'>, time: number, radius: number): Triple {
  if (!h.beat) return h.dir;
  const { points, pace } = h.beat;
  const legs = points.map((p, i) => span(...p, ...points[(i + 1) % points.length]!) * radius);
  const round = legs.reduce((a, b) => a + b, 0);
  if (round <= 0) return h.dir;
  let s = (time * pace) % round;
  let i = 0;
  while (i < legs.length - 1 && s > legs[i]!) s -= legs[i++]!;
  const a = points[i]!;
  const b = points[(i + 1) % points.length]!;
  const t = legs[i]! > 0 ? s / legs[i]! : 0;
  const d = new Vec3d(...a).scale(1 - t).addScaled(new Vec3d(...b), t);
  d.normalize();
  return [d.x, d.y, d.z];
}
