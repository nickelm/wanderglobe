/**
 * The trodden earth of an earthen settlement's streets, as one sees it at eye height (WP-2.225).
 * One dust over everything read as no surface at all: its tones lay within a tenth of each other
 * and its relief in centimeters, which average out a few meters off. So here is what feet, hooves
 * and wheels do at 0.1 to 4 m, in tones a third apart: a packed, pale middle; dark, loose edges;
 * broad patches and damp ones; mud dried to plates; scuffs; stones and straw; and on through
 * streets two ruts. A square is trodden all over; yards and commons keep the
 * plain dust.
 *
 * Noise on the wrapped position, no texture, each scale out before a pixel is as wide as it, so
 * nothing shimmers. Slopes stay under a quarter: no side of a rut turns from a low sun altogether.
 */
import type { Node } from 'three/webgpu';
import { abs, clamp, exp, float, max, mix, smoothstep, vec3 } from 'three/tsl';
import { periodicValueNoise, periodicValueNoiseField } from '../terrain/landShading';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** Tuning of the look; lengths in meters. */
export const TRODDEN = {
  /** Drawn to the second distance, whole to the first. */
  range: [26, 60],
  /** The packed middle's tone and the loose edge's, and how far in the edge reaches. */
  middle: 1,
  edge: [0.54, 0.46, 0.39],
  reach: 1.1,
  /** How much darker the broken crust is, and a dent. */
  patch: 0.35,
  scuff: 0.5,
  /** Damp ground. */
  damp: [0.5, 0.43, 0.37],
  /** A rut's distance from the middle, half its width, its tone and its depth. */
  rut: { at: 0.72, half: 0.13, tone: 0.74, deep: 0.026 },
  /** The darkest earth, whatever lies over whatever. */
  floor: [0.54, 0.46, 0.385],
  /** Heights of the broad relief, of the scuffs and of a dent. */
  relief: [0.05, 0.018, 0.012],
} as const;

export interface TroddenInput {
  /** The wrapped position (`WAVE_PERIOD`), and the pixel's width on the ground (m). */
  wrapped: V3;
  footprint: F;
  distance: F;
  /** Distance to the street's edge (m, negative inside), and to its middle. */
  edge: F;
  middle: F;
  /** Unit direction from the street's middle to the point. */
  away: V3;
  /** 1 on a street that carts pass through. */
  through: F;
  /** 1 on a square. */
  square: F;
}

export interface TroddenOutput {
  /** A factor on the ground's color. */
  tone: V3;
  /** The gradient of its relief (m per m). */
  gradient: V3;
}

/** Runs inside a branch that is taken near a street alone. */
export function troddenEarth(q: TroddenInput): TroddenOutput {
  const { wrapped, footprint, edge, middle } = q;
  /** 1 while a pixel is narrow against `cell`, 0 before it is half as wide. */
  const seen = (cell: number): F =>
    float(1).sub(smoothstep(cell * 0.16, cell * 0.5, footprint)) as F;
  /** A step of a noise at `at`, as crisp as a pixel lets it be. */
  const crisp = (v: F, at: number, cell: number, soft = 0.05): F => {
    const w = max(float(soft), footprint.mul(2.5 / cell)).toVar();
    return smoothstep(float(at).sub(w), float(at).add(w), v) as F;
  };
  const broad = periodicValueNoiseField(wrapped, 2);
  const slow = periodicValueNoise(wrapped.add(vec3(31, 17, 5)) as V3, 4).toVar();
  const mid = periodicValueNoiseField(wrapped, 0.5);
  const dents = periodicValueNoiseField(wrapped.add(vec3(5, 1, 8)) as V3, 0.25);
  const fine = periodicValueNoise(wrapped, 0.125).mul(seen(0.125)).toVar();
  const small = periodicValueNoise(wrapped.add(vec3(7, 3, 11)) as V3, 0.0625).toVar();
  const b = broad.value.toVar();
  const m = mid.value.mul(seen(0.5)).toVar();
  const rag = m.mul(0.42).add(fine.mul(0.14)).toVar();

  // Where the feet go, with a ragged edge. A square is trodden all over.
  const open = clamp(q.square, 0, 1);
  const d = edge.add(b.mul(0.35)).add(rag.mul(0.5)).toVar();
  const inside = max(smoothstep(0.2, -0.12, d), open).toVar();
  const loose = smoothstep(-TRODDEN.reach, -0.1, d).mul(float(1).sub(open)).toVar();
  const tone = mix(vec3(TRODDEN.middle), vec3(...TRODDEN.edge), loose).toVar();
  // The packed crust and the looser earth where it broke: two tones with an edge between them.
  const crust = crisp(b.add(rag) as F, -0.02, 2).toVar();
  tone.mulAssign(mix(float(1 - TRODDEN.patch), float(1), crust));
  const rim = b
    .add(rag)
    .add(0.02)
    .div(max(float(0.07), footprint.mul(1.5)));
  tone.mulAssign(float(1).sub(exp(rim.mul(rim).negate()).mul(0.24).mul(seen(0.3))));
  tone.mulAssign(slow.mul(0.24).add(m.mul(0.24)).add(fine.mul(0.34)).add(1));
  // Feet and hooves: small dents, darker in their hollows, more of them off the crust.
  const dent = crisp(dents.value.add(fine.mul(0.2)).negate() as F, 0.42, 0.25, 0.09)
    .mul(seen(0.25))
    .mul(mix(float(1), float(0.45), crust))
    .toVar();
  tone.mulAssign(float(1).sub(dent.mul(TRODDEN.scuff)));
  // Damp in the low places, most of it along the edges.
  const wet = slow.negate().add(loose.mul(0.25)).sub(b.mul(0.3)).add(rag.mul(0.5)) as F;
  const damp = crisp(wet, 0.5, 4, 0.06).toVar();
  tone.mulAssign(mix(vec3(1), vec3(...TRODDEN.damp), damp.mul(0.8)));
  // Mud that dried there: thin dark seams between pale plates.
  const seam = abs(periodicValueNoise(wrapped.add(vec3(2, 9, 4)) as V3, 0.25).add(fine.mul(0.25)));
  const plates = smoothstep(0.1, 0.3, slow.negate()).mul(float(1).sub(damp)).mul(seen(0.18));
  const crack = float(1).sub(smoothstep(0.0, max(float(0.09), footprint.mul(5)), seam));
  tone.mulAssign(
    float(1).sub(
      crack
        .mul(plates)
        .mul(smoothstep(-0.25, 0.35, m.add(fine)))
        .mul(0.3),
    ),
  );
  // Small stones and bits of straw, thickest where it is swept to.
  const bits = seen(0.0625).mul(loose.mul(0.6).add(0.4)).toVar();
  const stone = smoothstep(0.52, 0.66, small).mul(bits);
  const straw = smoothstep(0.05, 0.0, abs(small.sub(0.12)))
    .mul(smoothstep(0.3, 0.5, fine))
    .mul(bits);
  tone.assign(mix(tone, vec3(0.55, 0.55, 0.6), stone.mul(0.75)));
  tone.assign(mix(tone, vec3(1.5, 1.42, 1.1), straw.mul(0.7)));

  // Two ruts, wandering a little.
  const { rut } = TRODDEN;
  const off = middle.sub(rut.at).add(b.mul(0.12)).div(rut.half).toVar();
  const bed = exp(off.mul(off).negate())
    .mul(q.through)
    .mul(seen(0.7))
    .mul(smoothstep(-0.75, 0.1, slow.add(0.35)))
    .toVar();
  tone.mulAssign(mix(float(1), float(rut.tone), bed));
  // Damp, dents and a rut in one place would be black in a street's shade: a warm floor under them.
  tone.assign(max(tone, vec3(...TRODDEN.floor)));
  // The slope of −deep · exp(−off²) along `away`.
  const side = q.away.mul(bed.mul(off).mul((2 * rut.deep) / rut.half));

  const relief = broad.gradient
    .mul(TRODDEN.relief[0])
    .add(mid.gradient.mul(TRODDEN.relief[1]).mul(seen(0.5)))
    .add(dents.gradient.mul(TRODDEN.relief[2]).mul(dent.mul(2)))
    .add(side);
  const near = float(1).sub(smoothstep(TRODDEN.range[0], TRODDEN.range[1], q.distance));
  const on = clamp(inside.mul(near), 0, 1).toVar();
  return {
    tone: mix(vec3(1), tone, on) as V3,
    gradient: relief.mul(on) as V3,
  };
}
