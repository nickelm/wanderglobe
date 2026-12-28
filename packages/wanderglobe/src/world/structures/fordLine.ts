/** Where a footpath's ford lays its stones: across the water the world draws. */
import * as exact from '../../core/exact';
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import { Vec3d } from '../../core/vec3d';
import { waterDistance } from '../channels/naturalBanks';
import type { WaterStretch } from '../channels/naturalBanks';
import type { RiverRead, RiverWater } from '../query/river';
import { NO_LAKE } from '../gpu/tileSynth';
import type { BridgeLine } from './bridges';

/** The level of the tile whose river stretches a ford reads (about 1.5 km a side, as the trees'). */
export const FORD_RIVER_LEVEL = 9;
/** Half the span (m) over which a ford reads the ground's slope, for the natural banks. */
const FORD_SLOPE_STEP = 3;

/**
 * A ford's line as the kit lays it (WP-2.135, D-755): the stones across the water the world draws
 * — the rivers' natural banks close up (`waterDistance`, as the trees keep out of them) and a lake
 * or pool where its level stands over the ground — on a stream of their own per crossing,
 * `rng(seed, 'ford-stones')` forked by the ford's `key` (`FordRecord`). With a water plan (`river`,
 * WP-2.191a) the channel is carved and its water stands over the bed: the stones break that water,
 * where without `river` they would lie on the bed, up to a wade under it.
 */
export function fordLine(
  line: BridgeLine,
  key: string,
  seed: WorldSeed,
  groundAt: (d: Readonly<Vec3d>) => number | null,
  lake: (d: Readonly<Vec3d>) => number | null,
  stretches: readonly WaterStretch[],
  R: number,
  river: RiverWater | null = null,
): BridgeLine {
  const read: RiverRead = { depth: 0, width: 0, surface: 0 };
  const waterAt = (d: Readonly<Vec3d>) => {
    const g = groundAt(d);
    if (g === null) return null;
    const l = lake(d) ?? NO_LAKE;
    if (l > g) return { level: l, edge: -1, bed: g };
    if (river?.planned)
      return river.at(d, g, () => 0, read)
        ? { level: read.surface, edge: -1, bed: g }
        : { level: Math.max(g, 0), edge: Infinity };
    if (stretches.length === 0) return { level: Math.max(g, 0), edge: Infinity };
    // The ground's slope, as the shader's natural banks read it (they keep to level ground).
    const east = new Vec3d(0, 1, 0).cross(d).normalize();
    const north = d.clone().cross(east);
    const step = (v: Vec3d, k: number) =>
      groundAt(
        d
          .clone()
          .addScaled(v, k / R)
          .normalize(),
      ) ?? g;
    const steep = exact.hypot(
      (step(east, FORD_SLOPE_STEP) - step(east, -FORD_SLOPE_STEP)) / (2 * FORD_SLOPE_STEP),
      (step(north, FORD_SLOPE_STEP) - step(north, -FORD_SLOPE_STEP)) / (2 * FORD_SLOPE_STEP),
    );
    return { level: Math.max(g, 0), edge: waterDistance(stretches, d, g, R, false, steep) };
  };
  const stream = rng(seed, 'ford-stones').fork(key);
  // Square across the river nearest the line's middle.
  const p = line.points[0]!.clone()
    .add(line.points[line.points.length - 1]!)
    .normalize();
  let across: Vec3d | undefined;
  let best = Infinity;
  for (const s of stretches) {
    const ab = s.b.clone().sub(s.a);
    const l2 = ab.dot(ab);
    if (l2 < 1e-24) continue;
    const t = Math.min(1, Math.max(0, p.clone().sub(s.a).dot(ab) / l2));
    const dist = s.a.clone().addScaled(ab, t).distanceTo(p) - s.width / 2 / R;
    if (dist < best) {
      best = dist;
      across = ab.cross(p).normalize();
    }
  }
  return { ...line, groundAt, waterAt, random: () => stream.nextFloat(), across };
}
