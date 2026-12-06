/**
 * Oriented strokes on the meadow (WP-2.49's prototype of WP-2.53's terrain brushwork, P-037
 * principle 2): the meadow's albedo modulated by elongated strokes of three tones that run along
 * the contours on slopes, a stand-in for the brush kit, built only for the painted saga's study
 * (`sagaStudy.compiled`) and drawn while `on` is 1.
 *
 * - **Orientation.** The contour, `up × g` with `g` the smooth normal's downhill tangent; on
 *   flats (slopes under `STROKE_TUNING.flat`) it eases to the paint frame's first axis, since the
 *   flow atlas of D-292 is WP-2.53's. Blended in double-angle space, as a stroke has an axis
 *   and no head.
 * - **Sampling.** The angle in eight axial bins 22.5° apart; the two nearest bins are evaluated,
 *   each on its own lattice turned to its angle and offset, and blended by angular distance.
 * - **Size on the canvas.** Octaves of strokes 1, 4, 16, 64, 256 and 1,024 m long; each pixel
 *   takes the two whose strokes are about `STROKE_TUNING.pixels` pixels long at its footprint,
 *   crossfaded by the footprint's logarithm. Four evaluations per pixel in all.
 * - **A stroke.** Rows `aspect` times narrower than the strokes are long, staggered per row; each
 *   stroke one of three tones of the ground's color (shadow, cooler and darker; mid; light,
 *   warmer), with a faint bristle streak along it and ends that ease to the mid tone.
 * - **Where.** The paint's grass weight (`paintWeights`), on dry land, fading out between
 *   `STROKE_TUNING.range` from the camera.
 *
 * The coordinates are the painted ground's frame (`PaintedGround`, D-244), which wraps every
 * `PAINT_PERIOD` (512 m) as the eye moves; the turned lattices do not divide that period, so the
 * strokes jump when the eye crosses a wrap. A prototype for stills and costs; WP-2.53 anchors
 * each octave of its own.
 */
import type { Node } from 'three/webgpu';
import {
  atan,
  cos,
  cross,
  dot,
  float,
  floor,
  fract,
  If,
  length,
  log2,
  max,
  mix,
  normalize,
  select,
  sin,
  smoothstep,
  vec2,
  vec3,
} from 'three/tsl';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;

/** The prototype's numbers (tuning values). */
export const STROKE_TUNING = {
  /** How far the tones depart from the ground's color (0..1). */
  strength: 1,
  /** A stroke's length over its width. */
  aspect: 4,
  /** A stroke's length on screen (pixels) the octaves aim at. */
  pixels: 40,
  /** The strokes fade out between these distances (m). */
  range: [4000, 8000] as const,
  /** Slopes (rise over run) from which the strokes follow the contour: none below, all above. */
  flat: [0.02, 0.08] as const,
  /** The finest and coarsest octave: strokes 4^k m long. */
  octaves: [0, 5] as const,
};

export interface StrokeInputs {
  /** Camera-relative position (m). */
  relative: V3;
  /** The smooth normal and the radial up. */
  normal: V3;
  up: V3;
  /** The paint frame's first two axes and the eye's coordinates along them (m). */
  axisA: V3;
  axisB: V3;
  origin: V2;
  /** The pixel's extent on the ground (m) and its distance from the camera (m). */
  pixel: F;
  distance: F;
  /** Where the strokes apply, 0..1: the meadow's grass weight on dry land. */
  weight: F;
  /** On (1) or off (0). */
  on: F;
}

const hash2 = (p: V2): F => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)) as F;

/** The three tones as multipliers of the ground's color: shadow, mid, light. */
const SHADOW = vec3(0.72, 0.8, 0.9);
const LIGHT = vec3(1.24, 1.18, 0.96);

/** One octave of strokes on the lattice of bin `bin` (an integer node), strokes `length` m long. */
function strokesAt(q: V2, bin: F, length: F): V3 {
  const angle = bin.mul(Math.PI / 8);
  const c = cos(angle);
  const s = sin(angle);
  // Along the stroke and across it, offset per bin so neighboring bins never repeat.
  const along = q.x.mul(c).add(q.y.mul(s)).div(length).add(bin.mul(0.37));
  const across = q.y
    .mul(c)
    .sub(q.x.mul(s))
    .div(length.div(STROKE_TUNING.aspect))
    .add(bin.mul(0.61));
  const row = floor(across);
  const u = along.add(hash2(vec2(row, bin.add(length))).mul(3));
  const cell = floor(u);
  const h = hash2(vec2(cell.add(bin.mul(17)), row.add(length.mul(0.013))));
  const tone = select(
    h.lessThan(0.34),
    SHADOW,
    select(h.lessThan(0.67), vec3(1), LIGHT),
  ) as unknown as V3;
  // The ends ease to the mid tone; a faint bristle streak along it.
  const fu = fract(u);
  const ends = smoothstep(0, 0.12, fu).mul(smoothstep(1, 0.88, fu));
  const fv = fract(across);
  const bristle = float(1).add(sin(fv.mul(Math.PI * 10).add(h.mul(6.28))).mul(0.035));
  return mix(vec3(1), tone, float(0.55).add(ends.mul(0.45))).mul(bristle) as V3;
}

/** The albedo multiplier (1 where nothing is drawn). */
export function meadowStrokes(i: StrokeInputs): V3 {
  const out = vec3(1).toVar();
  const fade = smoothstep(STROKE_TUNING.range[1], STROKE_TUNING.range[0], i.distance)
    .mul(i.weight)
    .mul(i.on)
    .toVar();
  If(fade.greaterThan(0.01), () => {
    const q = vec2(dot(i.relative, i.axisA), dot(i.relative, i.axisB)).add(i.origin) as V2;
    // The contour in the frame, or its first axis on flats, in double-angle space.
    const g = i.normal.sub(i.up.mul(dot(i.normal, i.up)));
    const slope = length(g);
    const contour = cross(i.up, normalize(g.add(i.axisA.mul(1e-6))));
    const theta = atan(dot(contour, i.axisB), dot(contour, i.axisA));
    const w = smoothstep(STROKE_TUNING.flat[0], STROKE_TUNING.flat[1], slope);
    const d2 = vec2(cos(theta.mul(2)), sin(theta.mul(2)))
      .mul(w)
      .add(vec2(1, 0).mul(float(1).sub(w)));
    // 0..π, then in bins of π / 8.
    const axial = atan(d2.y, d2.x).mul(0.5);
    const b = select(axial.lessThan(0), axial.add(Math.PI), axial).div(Math.PI / 8);
    const b0 = floor(b);
    const fb = b.sub(b0);
    const bin0 = b0.sub(floor(b0.div(8)).mul(8));
    const bin1 = b0.add(1).sub(floor(b0.add(1).div(8)).mul(8));
    // The octaves whose strokes span about `pixels` pixels here.
    const k = log2(max(i.pixel.mul(STROKE_TUNING.pixels), 1e-3))
      .mul(0.5)
      .clamp(STROKE_TUNING.octaves[0], STROKE_TUNING.octaves[1]);
    const k0 = floor(k);
    const fk = k.sub(k0);
    const k1 = k0.add(1).min(STROKE_TUNING.octaves[1]);
    const len0 = float(4).pow(k0);
    const len1 = float(4).pow(k1);
    const octave = (len: F) => mix(strokesAt(q, bin0 as F, len), strokesAt(q, bin1 as F, len), fb);
    const r = mix(octave(len0 as F), octave(len1 as F), fk);
    out.assign(mix(vec3(1), r, fade.mul(STROKE_TUNING.strength)));
  });
  return out as unknown as V3;
}
