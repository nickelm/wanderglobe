/**
 * The snow line's shape on the GPU (WP-2.80, D-370): `snowLineShift` of world/snowLine.ts in
 * TSL, the shift of a place's temperature (°C) by its slope's exposure and a low-frequency
 * noise, which every reader of the snow line adds before its decision: the ground (near and
 * far alike), the grass carpet's roots, the ground cover, the trees, impostors and canopy shell,
 * and the map. `SNOW_LINE_ON` 0 draws the level line as before (`OFF=snowline`).
 */
import type { Node } from 'three/webgpu';
import { abs, dot, float, length, max, select, smoothstep, uint, vec3 } from 'three/tsl';
import { SEED_SNOW_LINE, SNOW_LINE } from '../../world/snowLine';
import { valueNoiseNode } from './canopyNode';
import { sceneUniform } from './sceneUniforms';

type F = Node<'float'>;
type U = Node<'uint'>;
type V3 = Node<'vec3'>;

/** 1 shapes the snow line by exposure and noise; 0 the level line before WP-2.80. */
export const SNOW_LINE_ON = sceneUniform(1);
/**
 * A test's constant shift (°C) on top, 0 in the game: the render preview's `SNOWLINE_RAISE`
 * (m) raises every reader's line by it to prove the far paths read the shift.
 */
export const SNOW_LINE_BIAS = sceneUniform(0);

/** `snowLineExposure`: −1 (steep, away from the sun's side) to 1 (steep, toward it). Inlined. */
export function snowLineExposureNode(up: V3, g: V3): F {
  const gt = g.sub(up.mul(dot(g, up)));
  const s = length(gt);
  const north = vec3(
    up.x.mul(up.y).negate(),
    float(1).sub(up.y.mul(up.y)),
    up.z.mul(up.y).negate(),
  );
  const toward = select(up.y.lessThan(0), float(1), float(-1)).div(max(length(north), 1e-9));
  const east = vec3(up.z, 0, up.x.negate()).div(max(length(vec3(up.z, 0, up.x)), 1e-9));
  const w = smoothstep(SNOW_LINE.exposureLat[0], SNOW_LINE.exposureLat[1], abs(up.y));
  const sunny = north
    .mul(toward)
    .mul(w)
    .add(east.mul(float(1).sub(w)));
  const facing = dot(gt, sunny.div(max(length(sunny), 1e-9)))
    .negate()
    .div(max(s, 1e-9));
  return facing.mul(smoothstep(SNOW_LINE.exposureSlope[0], SNOW_LINE.exposureSlope[1], s)) as F;
}

/** `snowLineNoise`: −1..1 at a point on the sea-level sphere (m). Inlined. */
export function snowLineNoiseNode(p: V3, canopySeed: U): F {
  let n: F = float(0);
  let total = 0;
  SNOW_LINE.noise.forEach((o, k) => {
    const seed = canopySeed.bitXor(uint((SEED_SNOW_LINE + k) >>> 0)) as U;
    n = n.add(valueNoiseNode(p, o.cell, seed).mul(o.weight)) as F;
    total += o.weight;
  });
  return n.div(total) as F;
}

/**
 * `snowLineShift` (°C) at a point on the sea-level sphere `p` (m) with unit radial `up` and the
 * surface's gradient `g` (m/m; none: the noise alone), times `SNOW_LINE_ON`. Inlined.
 */
export function snowLineShiftNode(p: V3, up: V3, g: V3 | null, canopySeed: U): F {
  const noise = snowLineNoiseNode(p, canopySeed).mul(SNOW_LINE.noiseC);
  const shift = g ? noise.add(snowLineExposureNode(up, g).mul(SNOW_LINE.exposureC)) : noise;
  return shift.mul(SNOW_LINE_ON).add(SNOW_LINE_BIAS) as F;
}
