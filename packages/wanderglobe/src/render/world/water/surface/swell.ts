/**
 * The swell that lifts the sheet at sea (docs/water/water-surface.md): five long waves whose
 * headings spread by some 32°, near enough to each other in length to come in groups. Where they
 * agree a few crests rise side by side, a little sharper than the troughs; along a crest they part
 * again, so it dies down two to five wave lengths on and others stand beside and behind it. The coast's exposure and the wind set how high they are, never how long or how
 * fast, so the pattern grows and calms where it stands. Written twice, in TypeScript for a swimmer,
 * the cameras and the tests, and in TSL for the sheet's material.
 */
import type { Node } from 'three/webgpu';
import { cos, float, length, max, pow, sin, smoothstep, vec2, vec4 } from 'three/tsl';
import { SHEET } from './sheetMesh';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V4 = Node<'vec4'>;

/** A long wave: its heading (whole waves per period along s and t) and its height (m) in calm air. */
export interface Swell {
  n: readonly [number, number];
  height: number;
  phase: number;
}

/**
 * 59, 57, 72, 76 and 105 m long, at 0°, −15°, +14°, −18° and +6° from the first, the main one.
 * Nearly one heading would make crests a kilometer long, like plowed rows from above; a wider
 * spread chops the sea into pyramids. The ends come from the sum alone and need no sine of their own.
 */
export const SWELLS: readonly Swell[] = [
  { n: [62, 31], height: 0.44, phase: 0.4 },
  { n: [71, 14], height: 0.29, phase: 2.1 },
  { n: [43, 37], height: 0.31, phase: 4.4 },
  { n: [53, 8], height: 0.23, phase: 1.3 },
  { n: [33, 21], height: 0.15, phase: 5.2 },
];
export const SWELL_HEIGHT = SWELLS.reduce((a, w) => a + w.height, 0);

export const SWELL = {
  /** The exponent that makes crests peaked and troughs long and flat; 1 leaves the plain waves. */
  sharp: 2.4,
  /** What a full wind makes of the calm air's height, and the winds (m/s) it grows between. */
  windy: 2.8,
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
  leans: 1.8,
  tone: [0.35, 0.8] as const,
  /**
   * How high the group stands (0 to 1) from which its waves are shaded, and where they are in full:
   * the low ridges between two groups would join the crests to lines over the whole sea.
   */
  group: [0.1, 0.6] as const,
  /** The slope toward the eye at which a wave's side is all in its own shade. */
  side: 0.3,
  /** How much darker its foot is, how much less sky it mirrors, and the light through its crest. */
  shade: 0.6,
  dark: 0.8,
  through: 0.9,
  /** The share of the brush's strokes that a full swell takes. */
  covers: 0.7,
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
 * place stands in it, −1 in the deepest trough to 1 on the highest crest. The last part is the
 * height of the group round the place, 0 to 1: the same on its crests and in its troughs.
 */
export function swellSlopeNode(st: V2, clock: F, footprint: F): V4 {
  let sum = vec4(0) as unknown as V4;
  for (const w of SWELLS) {
    const { ks, kt, length: long } = swellWave(w);
    const at = phaseNode(w, st, clock).toVar();
    const seen = float(1).sub(smoothstep(0.12, 0.3, footprint.div(long)));
    const lean = cos(at).toVar();
    sum = sum.add(
      vec4(lean.mul(ks), lean.mul(kt), vec2(sin(at), lean).div(SWELL_HEIGHT)).mul(
        seen.mul(w.height),
      ),
    ) as V4;
  }
  const all = sum.toVar();
  // The derivative of the power in `swellAt`.
  const steeper = pow(max(all.z.mul(0.5).add(0.5), 1e-4), SWELL.sharp - 1).mul(SWELL.sharp);
  return vec4(all.xy.mul(steeper), all.z, length(all.zw)) as V4;
}
