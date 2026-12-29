/**
 * The swell that lifts the sheet at sea (docs/water/water-surface.md): five long waves on one
 * heading, near enough to each other in length to come in groups, with crests a little sharper than
 * their troughs. The coast's exposure and the wind set how high they are, never how long or how
 * fast, so the pattern grows and calms where it stands. Written twice, in TypeScript for a swimmer,
 * the cameras and the tests, and in TSL for the sheet's material.
 */
import type { Node } from 'three/webgpu';
import { cos, float, max, pow, sin, smoothstep, vec3 } from 'three/tsl';
import { SHEET } from './sheetMesh';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;

/** A long wave: its heading (whole waves per period along s and t) and its height (m) in calm air. */
export interface Swell {
  n: readonly [number, number];
  height: number;
  phase: number;
}

/** 73, 63, 86, 55 and 117 m long, their crests nearly side by side: the first is the main one. */
export const SWELLS: readonly Swell[] = [
  { n: [50, 25], height: 0.52, phase: 0.4 },
  { n: [59, 27], height: 0.32, phase: 2.1 },
  { n: [44, 18], height: 0.3, phase: 4.4 },
  { n: [66, 34], height: 0.12, phase: 1.3 },
  { n: [33, 12], height: 0.18, phase: 5.2 },
];
export const SWELL_HEIGHT = SWELLS.reduce((a, w) => a + w.height, 0);

export const SWELL = {
  /** The exponent that makes crests peaked and troughs long and flat; 1 leaves the plain waves. */
  sharp: 2,
  /** What a full wind makes of the calm air's height, and the winds (m/s) it grows between. */
  windy: 2.5,
  wind: [3, 14] as const,
  /** The coast's waves (m, `WaveReach`) from which there is any, and where it is whole. */
  open: [0.3, 2.4] as const,
  /** Depths (m) from which it lifts the sheet, and where it does so in full. */
  depth: [1.5, 10] as const,
  /** The same for the way off the shore (m): there the rows of waves take over. */
  shore: [40, 170] as const,
  /** Distances from the eye, in a wave's own lengths, over which its height gives way to shading. */
  near: [5, 9] as const,
  /**
   * The brushwork hides slopes as long as these, so the light takes them for so much steeper, and
   * crests are painted lighter and troughs darker by so much at strength 1 and at most.
   */
  leans: 1.5,
  tone: [0.22, 0.5] as const,
  /** The slope toward the eye at which a wave's side is all in its own shade. */
  side: 0.26,
  /** How much darker its foot is, how much less sky it mirrors, and the light through its crest. */
  shade: 0.4,
  dark: 0.6,
  through: 0.6,
  /** The share of the brush's strokes that a full swell takes. */
  covers: 0.5,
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
  let [sum, most] = [0, 1e-6];
  for (const w of SWELLS) {
    const { ks, kt, omega, length } = swellWave(w);
    const shown = w.height * (1 - step01(SWELL.near[0] * length, SWELL.near[1] * length, distance));
    sum += shown * Math.sin(ks * s + kt * t - omega * clock + w.phase);
    most += shown;
  }
  return 2 * most * Math.max(0, 0.5 + (0.5 * sum) / most) ** SWELL.sharp;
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
  let sum = float(0) as F;
  let most = float(1e-6) as F;
  for (const w of SWELLS) {
    const { length } = swellWave(w);
    const shown = float(1)
      .sub(smoothstep(SWELL.near[0] * length, SWELL.near[1] * length, distance))
      .mul(w.height)
      .toVar();
    sum = sum.add(sin(phaseNode(w, st, clock)).mul(shown)) as F;
    most = most.add(shown) as F;
  }
  const all = most.toVar();
  return pow(max(sum.div(all).mul(0.5).add(0.5), 0), SWELL.sharp)
    .mul(all)
    .mul(2) as F;
}

/** A pixel (m) from which none of the swells shows. */
export const SWELL_SEEN = 0.3 * Math.max(...SWELLS.map((w) => swellWave(w).length));

/**
 * The swell's slopes along s and t at strength 1, for a pixel `footprint` m wide, and how high the
 * place stands in it, −1 in the deepest trough to 1 on the highest crest.
 */
export function swellSlopeNode(st: V2, clock: F, footprint: F): V3 {
  let sum = vec3(0) as unknown as V3;
  for (const w of SWELLS) {
    const { ks, kt, length } = swellWave(w);
    const at = phaseNode(w, st, clock).toVar();
    const seen = float(1).sub(smoothstep(0.12, 0.3, footprint.div(length)));
    const lean = cos(at).toVar();
    sum = sum.add(
      vec3(lean.mul(ks), lean.mul(kt), sin(at).div(SWELL_HEIGHT)).mul(seen.mul(w.height)),
    ) as V3;
  }
  const all = sum.toVar();
  // The derivative of the power in `swellAt`.
  const steeper = pow(max(all.z.mul(0.5).add(0.5), 1e-4), SWELL.sharp - 1).mul(SWELL.sharp);
  return vec3(all.xy.mul(steeper), all.z) as V3;
}
