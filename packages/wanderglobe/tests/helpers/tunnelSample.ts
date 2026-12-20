/**
 * A sample aligned road through a hill for the tunnel tests: points every 10 m along a
 * plan y(x) in a gnomonic frame, its design on a grade, its structure a tunnel wherever
 * the ground stands more than TUNNEL_CUT over the design, as the aligner decides.
 */
import { latLonToDirection } from '../../src/core/coords';
import { DEG, PLANET_RADIUS } from '../../src/core/units';
import { STRUCTURE, TUNNEL_CUT } from '../../src/world/networks/alignment';
import { packAlignments } from '../../src/world/networks/alignments';
import type { Alignments } from '../../src/world/networks/alignments';
import { CLASS_KEYS, NETWORK } from '../../src/world/networks/link';
import type { AlignedLink } from '../../src/world/networks/link';
import { gnomonic } from '../../src/world/networks/pieces';

export const R = PLANET_RADIUS;
export const CENTER = latLonToDirection(38 * DEG, 12 * DEG);
export const frame = gnomonic(CENTER, R);

export interface SampleRoad {
  from: number;
  to: number;
  /** The plan's offset (m) at x. */
  y: (x: number) => number;
  ground: (x: number, y: number) => number;
  design: (x: number) => number;
  cls?: 'main' | 'local';
}

/** The sample link packed as the world stores it. */
export function sampleAlignments(road: SampleRoad): Alignments {
  const xs: number[] = [];
  for (let x = road.from; x <= road.to + 1e-6;) {
    xs.push(x);
    const slope = (road.y(x + 1e-3) - road.y(x)) / 1e-3;
    x += 10 / Math.sqrt(1 + slope * slope);
  }
  const pts = xs.map((x) => frame.toSphere(x, road.y(x)));
  const g = xs.map((x) => road.ground(x, road.y(x)));
  const d = xs.map(road.design);
  const link: AlignedLink = {
    id: 0,
    network: NETWORK.Road,
    line: 0,
    points: Float64Array.from(pts.flatMap((q) => [q.x, q.y, q.z])),
    design: Float32Array.from(d),
    ground: Float32Array.from(g),
    structure: Uint8Array.from(
      xs.map((_, i) => (g[i]! - d[i]! > TUNNEL_CUT ? STRUCTURE.Tunnel : STRUCTURE.Corridor)),
    ),
    cls: new Uint8Array(xs.length).fill(CLASS_KEYS.indexOf(road.cls ?? 'main')),
    fellBack: 0,
    forced: 0,
    unrouted: 0,
    violations: 0,
    expansions: 0,
    length: (xs.length - 1) * 10,
    crossings: new Float64Array(0),
  };
  return packAlignments([link], R, { ms: 0, tiles: 0 });
}

/** A straight road on the level under a round hill 60 m high: a tunnel of about 250 m. */
export const STRAIGHT: SampleRoad = {
  from: -300,
  to: 300,
  y: () => 0,
  ground: (x) => 100 + 60 * Math.exp(-((x / 200) ** 2)),
  design: () => 100,
};

/** A winding road climbing under a broader hill: a tunnel of about 470 m. */
export const WINDING: SampleRoad = {
  from: -400,
  to: 400,
  y: (x) => 42 * Math.sin(x / 58) + 0.03 * x,
  ground: (x, y) => 100 + 92 * Math.exp(-((x / 210) ** 2) - ((y - 15) / 190) ** 2),
  design: (x) => 101 + 0.015 * x,
};
