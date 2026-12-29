/**
 * The swell that lifts the sheet at sea (docs/water/water-surface.md): five long waves on one
 * heading, near enough to each other in length to come in groups, with crests a little sharper than
 * their troughs. The coast's exposure and the wind set how high they are, never how long or how
 * fast, so the pattern grows and calms where it stands. Written twice, in TypeScript for a swimmer,
 * the cameras and the tests, and in TSL for the sheet's material.
 */
import type { Node } from 'three/webgpu';
import { cos, float, sin, smoothstep, vec2 } from 'three/tsl';
import { SHEET } from './sheetMesh';

type F = Node<'float'>;
type V2 = Node<'vec2'>;

/** A long wave: its heading (whole waves per period along s and t) and its height (m) in calm air. */
export interface Swell {
  n: readonly [number, number];
  height: number;
  phase: number;
}

/** 187, 152, 118, 82 and 62 m long. */
export const SWELLS: readonly Swell[] = [
  { n: [20, 9], height: 0.3, phase: 0.4 },
  { n: [25, 10], height: 0.22, phase: 2.1 },
  { n: [29, 19], height: 0.16, phase: 4.4 },
  { n: [48, 14], height: 0.09, phase: 1.3 },
  { n: [55, 36], height: 0.06, phase: 5.2 },
];
export const SWELL_HEIGHT = SWELLS.reduce((a, w) => a + w.height, 0);

export const SWELL = {
  /** How much a crest rises over a plain wave's, and a trough with it, as a share of the height. */
  sharp: 0.2,
  /** What a full wind makes of the calm air's height, and the winds (m/s) it grows between. */
  windy: 2.4,
  wind: [3, 14] as const,
  /** The coast's waves (m, `WaveReach`) from which there is any, and where it is whole. */
  open: [0.3, 2.4] as const,
  /** Depths (m) from which it lifts the sheet, and where it does so in full. */
  depth: [1.5, 10] as const,
  /** The same for the way off the shore (m): there the rows of waves take over. */
  shore: [40, 170] as const,
  /** Distances from the eye, in a wave's own lengths, over which its height gives way to shading. */
  near: [3.5, 6] as const,
};

const GRAVITY = 9.81;
export const swellWave = (w: Swell) => {
  const k = (2 * Math.PI) / SHEET.period;
  const ks = w.n[0] * k;
  const kt = w.n[1] * k;
  return {
    ks,
    kt,
    omega: Math.sqrt(GRAVITY * Math.hypot(ks, kt)),
    length: SHEET.period / Math.hypot(...w.n),
  };
};

const step01 = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const rises = ([a, b]: readonly [number, number], x: number) => step01(a, b, x);

/** The swell's strength over the calm air's on open water, on a coast of `coast` m in a wind (m/s). */
export function swellStrength(coast: number, wind: number): number {
  return rises(SWELL.open, coast) * (1 + (SWELL.windy - 1) * rises(SWELL.wind, wind));
}

/** The share of it that stands in water `depth` m deep, `off` m off the shore. */
export const swellShare = (depth: number, off: number): number =>
  rises(SWELL.depth, depth) * rises(SWELL.shore, off);

/**
 * What the swell at strength 1 lifts the water by (m) at texture coordinates (s, t) and time
 * `clock`, `distance` m from the eye: never less than 0, so no trough bares the painted water.
 */
export function swellAt(s: number, t: number, clock: number, distance = 0): number {
  let h = 0;
  for (const w of SWELLS) {
    const { ks, kt, omega, length } = swellWave(w);
    const x = Math.sin(ks * s + kt * t - omega * clock + w.phase);
    const shape = x + SWELL.sharp * (2 * x * x - 1) + 1 - SWELL.sharp;
    h += w.height * shape * (1 - step01(SWELL.near[0] * length, SWELL.near[1] * length, distance));
  }
  return h;
}

// The same in TSL.

const phaseNode = (w: Swell, st: V2, clock: F): F => {
  const { ks, kt, omega } = swellWave(w);
  return st.x.mul(ks).add(st.y.mul(kt)).sub(clock.mul(omega)).add(w.phase) as F;
};

export const swellStrengthNode = (coast: F, wind: F): F =>
  smoothstep(...SWELL.open, coast).mul(
    smoothstep(...SWELL.wind, wind)
      .mul(SWELL.windy - 1)
      .add(1),
  ) as F;

export const swellShareNode = (depth: F, off: F): F =>
  smoothstep(...SWELL.depth, depth).mul(smoothstep(...SWELL.shore, off)) as F;

export function swellAtNode(st: V2, clock: F, distance: F): F {
  let h = float(0) as F;
  for (const w of SWELLS) {
    const { length } = swellWave(w);
    const x = sin(phaseNode(w, st, clock)).toVar();
    const shape = x
      .mul(x)
      .mul(2 * SWELL.sharp)
      .add(x)
      .add(1 - 2 * SWELL.sharp);
    const shown = float(1).sub(
      smoothstep(SWELL.near[0] * length, SWELL.near[1] * length, distance),
    );
    h = h.add(shape.mul(shown).mul(w.height)) as F;
  }
  return h;
}

/** A pixel (m) from which none of the swells shows. */
export const SWELL_SEEN = 0.3 * Math.max(...SWELLS.map((w) => swellWave(w).length));

/** The swell's slopes along s and t at strength 1, for a pixel `footprint` m wide. */
export function swellSlopeNode(st: V2, clock: F, footprint: F): V2 {
  let sum = vec2(0) as unknown as V2;
  for (const w of SWELLS) {
    const { ks, kt, length } = swellWave(w);
    const at = phaseNode(w, st, clock).toVar();
    const seen = float(1).sub(smoothstep(0.12, 0.3, footprint.div(length)));
    // The derivative of the shape in `swellAt`.
    const leans = cos(at).mul(
      sin(at)
        .mul(4 * SWELL.sharp)
        .add(1),
    );
    sum = sum.add(vec2(ks, kt).mul(leans.mul(w.height).mul(seen))) as V2;
  }
  return sum;
}
