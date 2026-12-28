/**
 * A sample path for the paths' tests (WP-2.6 parts D and F): a path plan over 1 km of rolling
 * ground at 12° N, 24° E, crossing a stream midway, in a gnomonic frame (`pathSampleAt`, m).
 */
import { latLonToDirection } from '../../src/core/coords';
import { DEG, PLANET_RADIUS } from '../../src/core/units';
import type { Vec3d } from '../../src/core/vec3d';
import { CLASS_KEYS, NETWORK } from '../../src/world/networks/link';
import type { LinkPlan } from '../../src/world/networks/link';
import { gnomonic } from '../../src/world/networks/pieces';

const frame = gnomonic(latLonToDirection(12 * DEG, 24 * DEG), PLANET_RADIUS);
/** The sample's frame: `x` m east and `y` m north of its center, on the sphere (m). */
export const pathSampleAt = (x: number, y: number): Vec3d => frame.toSphere(x, y);
const at = pathSampleAt;

/**
 * A path plan over 1 km of rolling ground, 30 m off the road's line, crossing a
 * stream midway: `wide` over the ford width takes a footbridge, under it a ford.
 * `bogusWater` prices the ford's water far above the walked line (D-583).
 */
export const markPlan = (
  cls: 'footpath' | 'trail' | 'track',
  wide: boolean,
  bogusWater?: number,
): LinkPlan => {
  const N = 101;
  const points = new Float64Array(N * 3);
  const s = new Float64Array(N);
  const ground = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const d = at(-500 + i * 10, 30 + 3 * Math.sin(i / 25));
    points.set([d.x, d.y, d.z], i * 3);
    s[i] = i * 10;
    ground[i] = 200 + 30 * Math.sin(i / 8);
  }
  // The crossing's own point: where the path crosses, midway.
  const p = at(0, 30 + 3 * Math.sin(2));
  return {
    id: 1,
    network: cls === 'track' ? NETWORK.Track : NETWORK.Path,
    line: 4,
    points,
    s,
    ground,
    cls: Uint8Array.from({ length: N }, () => CLASS_KEYS.indexOf(cls)),
    forced: new Uint8Array(N),
    crossings: [
      {
        lo: 44,
        hi: 56,
        // Wide: 30 m, a footbridge at deck 260 over water 250. Narrow: 8 m, a
        // ford, the water at 200 — deck 211, 11 m over it. A bogus water sits
        // far above the walked line with no depth under it.
        deck: wide ? 260 : (bogusWater ?? 211),
        water: wide ? 250 : (bogusWater ?? 200),
        clearance: 1.5,
        record: [
          500,
          p.x,
          p.y,
          p.z,
          7,
          wide ? 30 : 8,
          wide ? 60 : 16,
          wide ? 260 : (bogusWater ?? 211),
          1,
          wide ? 10 : bogusWater !== undefined ? 0 : 11,
        ],
      },
    ],
    fellBack: 0,
    forcedPieces: 0,
    unrouted: 0,
    violations: 0,
    expansions: 0,
  };
};
