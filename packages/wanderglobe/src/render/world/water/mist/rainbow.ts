/**
 * The rainbow in a waterfall's mist, as a function of one angle: that between the line of sight and
 * the point opposite the sun. Drops send the sun's light back along a cone round that point, red
 * at its outside. So the bow stands at one place in the picture, whatever hangs there, and with
 * the sun higher than the bow is wide it lies wholly under the horizon.
 *
 * The bow is painted: each color is a soft bump over the angle, wide enough to run into the next.
 * `bowAt` on the CPU and `bowNode` in the shader read the same numbers (`BOW`).
 */
import type { Node } from 'three/webgpu';
import { clamp, float, max, smoothstep, vec3 } from 'three/tsl';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
export type Rgb = [number, number, number];

export const BOW = {
  /** The primary bow: where red, green and blue are strongest (degrees), and how far each reaches. */
  primary: { at: [41.95, 41.4, 40.85] as Rgb, reach: 0.95 },
  /** The secondary, its colors the other way round. */
  secondary: { at: [50.9, 51.5, 52.1] as Rgb, reach: 1.2, share: 0.3 },
  /** A second, faint red at the inside of blue makes violet: its share, and its place (degrees). */
  violet: { at: 40.6, share: 0.22 },
  /**
   * Inside the primary bow the drops send back some light at every angle: the mist there is
   * brighter by this share of the bow's own light. It sets in over these angles and is lost
   * toward the middle.
   */
  veil: { share: 0.12, from: 42, to: 39.5, gone: 12 },
} as const;

const DEGREES = 180 / Math.PI;

/** A color's bump: 1 in its middle, 0 from `reach` degrees off on. */
const bump = (x: number) => Math.max(0, 1 - x * x) ** 2;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The bow's light at `angle` degrees from the point opposite the sun, per unit of its strength. */
export function bowAt(angle: number): Rgb {
  const { primary, secondary, violet, veil } = BOW;
  const inside = veil.share * (1 - smooth(veil.to, veil.from, angle)) * smooth(0, veil.gone, angle);
  return [0, 1, 2].map(
    (c) =>
      bump((angle - primary.at[c]!) / primary.reach) +
      (c === 0 ? violet.share * bump((angle - violet.at) / primary.reach) : 0) +
      secondary.share * bump((angle - secondary.at[c]!) / secondary.reach) +
      inside,
  ) as Rgb;
}

/** The angle (degrees) between a line of sight and the point opposite the sun, both unit vectors. */
export function bowAngle(
  view: readonly [number, number, number],
  sun: readonly [number, number, number],
): number {
  const c = -(view[0] * sun[0] + view[1] * sun[1] + view[2] * sun[2]);
  return Math.acos(Math.min(1, Math.max(-1, c))) * DEGREES;
}

/** `bowAt` in a shader. */
export function bowNode(angle: F): V3 {
  const { primary, secondary, violet, veil } = BOW;
  const bumps = (x: V3): V3 => {
    const k = max(float(1).sub(x.mul(x)), 0) as unknown as V3;
    return k.mul(k) as V3;
  };
  const from = (at: Rgb, reach: number): V3 =>
    vec3(angle)
      .sub(vec3(...at))
      .div(reach) as V3;
  const extra = bumps(from([violet.at, 1e3, 1e3], primary.reach)).mul(violet.share);
  const inside = float(1)
    .sub(smoothstep(veil.to, veil.from, angle))
    .mul(smoothstep(0, veil.gone, angle))
    .mul(veil.share);
  return bumps(from(primary.at, primary.reach))
    .add(extra)
    .add(bumps(from(secondary.at, secondary.reach)).mul(secondary.share))
    .add(inside) as V3;
}

/** `bowAngle` in a shader, from the cosine between the line of sight and the way to the sun. */
export function bowAngleNode(toSun: F): F {
  return clamp(toSun.negate(), -1, 1).acos().mul(DEGREES) as F;
}
