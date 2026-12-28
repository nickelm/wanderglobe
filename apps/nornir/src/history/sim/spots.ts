/** Places on the ground between and beside others, as unit directions. */
import { asin } from '../maths';
import type { Sim } from './state';

export type Dir = [number, number, number];

export function between(a: Readonly<Dir>, b: Readonly<Dir>, t: number): Dir {
  const x = a[0] + (b[0] - a[0]) * t;
  const y = a[1] + (b[1] - a[1]) * t;
  const z = a[2] + (b[2] - a[2]) * t;
  const n = Math.sqrt(x * x + y * y + z * z);
  return [x / n, y / n, z / n];
}

/** The way over the ground between two places (km). */
export function apartKm(a: Readonly<Dir>, b: Readonly<Dir>, radius: number): number {
  const [x, y, z] = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  return (2 * asin(Math.min(1, Math.sqrt(x * x + y * y + z * z) / 2)) * radius) / 1000;
}

/** A place beside a region's seat or `start`, a little toward a neighbor, the same for the same key. */
export function beside(
  sim: Sim,
  region: number,
  key: string,
  start = sim.land.dir(region),
  near = 0.06,
  far = 0.3,
): Dir {
  const all = sim.ground.ways[region];
  const ways = all.filter((w) => !w.bySea);
  if (all.length === 0) return start;
  const r = sim.rng('beside').fork(key);
  // On an islet, a step toward the far shore and no farther.
  const t = r.range(near, far) * (ways.length > 0 ? 1 : 0.1);
  return between(start, sim.land.dir(r.pick(ways.length > 0 ? ways : all).to), t);
}
