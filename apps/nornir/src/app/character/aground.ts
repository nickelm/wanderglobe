/**
 * Long things that would go into the ground lie on it (P-051): the staff of one who falls, the
 * haft at the hip of one who sits. A thing turns about the place that holds it until its lowest
 * end is at the feet's level. It allocates nothing.
 */
import type { BuiltLevel } from './plan';

/** The outermost points of the vertices bound to `entry`, x, y, z of each, in the thing's frame. */
export function endsOf(l: BuiltLevel, entry: number): Float32Array {
  const best = WAYS.map(() => -Infinity);
  const at = WAYS.map(() => -1);
  for (let v = 0; v * 4 < l.joints.length; v++) {
    if (l.joints[v * 4] !== entry || l.weights[v * 4] !== 255) continue;
    WAYS.forEach((w, i) => {
      const d =
        w[0] * l.position[v * 3] + w[1] * l.position[v * 3 + 1] + w[2] * l.position[v * 3 + 2];
      if (d <= best[i]) return;
      best[i] = d;
      at[i] = v;
    });
  }
  const own = [...new Set(at)].filter((v) => v >= 0);
  return Float32Array.from(own.flatMap((v) => [0, 1, 2].map((k) => l.position[v * 3 + k])));
}

/** Along the axes and between each two of them: a shield's rim has no corners. */
const WAYS: readonly (readonly number[])[] = [-1, 0, 1]
  .flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => [x, y, z])))
  .filter(([x, y, z]) => x !== 0 || y !== 0 || z !== 0);

const TURNS = 3;

/** Turns the thing whose matrix is at `o` about its own origin, up off y = 0. */
export function layOnGround(m: Float32Array, o: number, ends: Float32Array): void {
  // One end may go down as the other comes up.
  for (let again = 0; again <= TURNS; again++) {
    let low = 0;
    let x = 0;
    let y = 0;
    let z = 0;
    for (let i = 0; i < ends.length; i += 3) {
      const dy = m[o + 1] * ends[i] + m[o + 5] * ends[i + 1] + m[o + 9] * ends[i + 2];
      if (m[o + 13] + dy >= low) continue;
      low = m[o + 13] + dy;
      y = dy;
      x = m[o] * ends[i] + m[o + 4] * ends[i + 1] + m[o + 8] * ends[i + 2];
      z = m[o + 2] * ends[i] + m[o + 6] * ends[i + 1] + m[o + 10] * ends[i + 2];
    }
    if (low > -1e-3) return;
    // A broad guard stands on its edge: what no turn mends comes up as a whole.
    if (again === TURNS) {
      m[o + 13] -= low;
      return;
    }
    const flat = Math.sqrt(x * x + z * z);
    const long = Math.sqrt(flat * flat + y * y);
    // What is held under the ground itself comes up as a whole.
    if (m[o + 13] < 0) m[o + 13] = 0;
    if (long < 1e-4) return;
    const to = Math.asin(Math.max(-1, -m[o + 13] / long));
    const a = to - Math.atan2(y, flat);
    // About the level line across it; one that hangs straight down goes over backward.
    const ax = flat > 1e-4 ? -z / flat : 1;
    const az = flat > 1e-4 ? x / flat : 0;
    const c = Math.cos(a);
    const s = Math.sin(a);
    for (let k = o; k < o + 12; k += 4) {
      const vx = m[k];
      const vy = m[k + 1];
      const vz = m[k + 2];
      const d = (ax * vx + az * vz) * (1 - c);
      m[k] = vx * c - az * vy * s + ax * d;
      m[k + 1] = vy * c + (az * vx - ax * vz) * s;
      m[k + 2] = vz * c + ax * vy * s + az * d;
    }
  }
}
