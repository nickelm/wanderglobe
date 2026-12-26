/**
 * A path as feet wear it into the ground (WP-2.124a; `docs/visual-style.md`, Part I, Paths): what the
 * terrain shader paints along a footpath and a goat path, in place of the road profile's edge.
 *
 * Nobody builds a path, so nothing of it is straight or even. Its line wanders within the segments
 * it is drawn from and its width comes and goes. On a slope feet cut a **tread** into the hill, level
 * across, which takes the light as level ground does and so shows from afar whatever its color; above
 * it stands the small, steeper **bank** they cut, and below lies the **spill** of what they loosened,
 * in patches. On level ground the bank and the spill are gone and only the worn line is left. A goat
 * path grows faint for a few steps where it crosses solid ground.
 *
 * All of it is shading: the one height function is untouched. Each part fades out where a pixel
 * outgrows it, down to the tread's share of the pixel.
 */
import type { Node } from 'three/webgpu';
import { If, abs, clamp, dot, float, max, mix, select, smoothstep, sqrt, step } from 'three/tsl';
import { periodicValueNoise } from '../terrain/landShading';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** The tread's figures: lengths in m, on the ground. Tuning values. */
export const TREAD = {
  /** How far the worn line strays from its segment, over cells of 16 m and of 4 m. */
  stray: [0.3, 0.12],
  /** The width, as a share of the path's own, from its narrowest to its widest. */
  width: [0.7, 1.35],
  /** Over what share of its half-width it thins out to either side, and how much its patches do. */
  side: 0.35,
  patches: 0.7,
  /** How much its stones and prints lighten and darken it, near the eye. */
  grain: 0.3,
  /** The slope across (sine) from which feet cut a tread: none, to a full one. */
  cut: [0.08, 0.4],
  /** How much of the slope across is gone on a full tread. */
  level: 0.8,
  /** The bank over it: its width and how much steeper it stands than the slope (rise over run). */
  bank: 0.35,
  bankRise: 0.4,
  /** How far below it the loosened ground lies, and how much of that is covered. */
  spill: 1.5,
  spillShare: 0.5,
  /** A goat path is faint where the noise of 8 m cells lies under this, down to this share. */
  broken: [-0.75, -0.35],
  brokenShare: 0.6,
} as const;

/** How far beyond its edge a path's marks reach (m). */
export const TREAD_REACH = TREAD.spill + TREAD.stray[0] + TREAD.stray[1] + 0.3;

export interface TreadInput {
  /** Across the path from its segment (m), the path's half-width (m), and its unit vector. */
  x: F;
  halfWidth: F;
  across: V3;
  /** The way from the path's line to the place (m, horizontal). */
  from: V3;
  /** 1 on a goat path, 0 on a footpath. */
  goat: F;
  up: V3;
  /** The ground's normal, without the paint's bumps. */
  normal: V3;
  wrapped: V3;
  /** The pixel's size on the ground (m). */
  footprint: F;
}

export interface TreadOutput {
  /** The shares of the pixel (0..1) that are tread, bank and spill. */
  tread: F;
  bank: F;
  spill: F;
  /** The factor of its stones and prints on the worn color. */
  shade: F;
  /** The normal of what is drawn: the tread cut level, the bank standing. */
  normal: V3;
}

/** The marks of a path at a fragment. Declares variables; call it inside the shader function. */
export function pathTread(i: TreadInput): TreadOutput {
  const aa = max(i.footprint, 0.02).mul(0.5);
  // The rise of the ground for a meter along a horizontal way `v`.
  const rise = (v: V3) =>
    dot(i.normal, v)
      .div(max(dot(i.normal, i.up), 0.2))
      .negate();
  // What the path's line and its edges do is read where the path's line is, below or above the
  // place on the same slope: a function of the way along it. Read at the place itself it would
  // move the edge again and again on the way across it, and leave teeth down a steep slope.
  const line = i.wrapped
    .sub(i.from)
    .sub(i.up.mul(rise(i.from)))
    .toVar();
  const slow = periodicValueNoise(line, 16);
  const quick = periodicValueNoise(line, 4);
  const edging = periodicValueNoise(line, 2);
  const rag = periodicValueNoise(i.wrapped, 1).toVar();
  // Measured from above, a steep slope draws a path out: half of that is taken back.
  const climb = rise(i.across);
  const wide = sqrt(sqrt(climb.mul(climb).add(1)));
  const x = i.x.mul(wide).add(slow.mul(TREAD.stray[0])).add(quick.mul(TREAD.stray[1])).toVar();
  const half = i.halfWidth
    .mul(
      mix(
        float(TREAD.width[0]),
        float(TREAD.width[1]),
        quick.mul(0.35).add(slow.mul(-0.15)).add(0.5),
      ),
    )
    .toVar();

  // The slope across the path: `down` 1 where it falls toward +x, and how deep the feet have cut.
  const fall = dot(i.normal, i.across).toVar();
  const down = select(fall.lessThan(0), float(-1), float(1));
  const cut = smoothstep(TREAD.cut[0], TREAD.cut[1], abs(fall)).toVar();
  const below = x.mul(down).toVar();

  // Near the eye the wear is uneven: trodden to the full in the middle, thinner to its sides, with
  // the ground showing through in patches, and stones and prints in it.
  const close = float(1)
    .sub(smoothstep(0.08, 0.3, i.footprint))
    .toVar();
  const grain = float(0).toVar();
  If(close.greaterThan(0), () => {
    grain.assign(
      periodicValueNoise(i.wrapped, 0.5)
        .mul(0.6)
        .add(periodicValueNoise(i.wrapped, 0.125).mul(0.4))
        .mul(close),
    );
  });
  const soft = aa.add(half.mul(TREAD.side)).toVar();
  const edge = half.add(edging.mul(0.1)).toVar();
  const on = float(1).sub(smoothstep(edge.sub(soft), edge.add(soft), abs(x)));
  // On a slope the patches would run down it as streaks: there the tread is whole.
  const patches = smoothstep(0.15, 0.75, grain.add(rag.mul(0.5).mul(close)).negate())
    .mul(TREAD.patches)
    .mul(float(1).sub(cut));
  const mended = mix(
    float(1),
    mix(
      float(TREAD.brokenShare),
      float(1),
      smoothstep(TREAD.broken[0], TREAD.broken[1], periodicValueNoise(line, 8)),
    ),
    i.goat,
  ).toVar();
  const tread = on.mul(mended).mul(float(1).sub(patches)).toVar();

  // Narrower than a pixel the bank's shadow and the tread's light would only cancel.
  const fine = float(1).sub(smoothstep(TREAD.bank * 0.5, TREAD.bank * 1.5, i.footprint));
  const above = below.negate().sub(edge);
  // It begins under the tread's edge, so that no strip of bare ground shows between the two.
  const bank = smoothstep(soft.mul(-1.6), soft.mul(0.2), above)
    .mul(float(1).sub(smoothstep(float(TREAD.bank).sub(soft), soft.add(TREAD.bank), above)))
    .mul(cut)
    .mul(mended)
    .mul(fine)
    .toVar();

  const past = below.sub(edge);
  const patch = periodicValueNoise(i.wrapped, 2).mul(0.6).add(rag.mul(0.4));
  const thin = clamp(float(1).sub(past.div(TREAD.spill)), 0, 1);
  const spill = step(0, past)
    .mul(smoothstep(float(0.35).sub(thin.mul(0.9)), float(0.75).sub(thin.mul(0.6)), patch))
    .mul(thin)
    .mul(TREAD.spillShare)
    .mul(cut)
    .mul(mended)
    .mul(float(1).sub(tread))
    .toVar();

  const tilt = fall
    .mul(TREAD.level)
    .mul(cut)
    .mul(tread)
    .sub(down.mul(TREAD.bankRise).mul(bank))
    .div(max(tread.add(bank).add(spill), 1e-4));
  const normal = i.normal.sub(i.across.mul(tilt)).normalize();
  const shade = grain.mul(TREAD.grain).add(1);
  return { tread, bank, spill, shade, normal } as unknown as TreadOutput;
}
