/**
 * The light the ground throws back on a figure (P-051): the engine's light leaves it out, and without it
 * the shaded side of a figure takes the sky's light alone, near black on dark cloth and blue on a pale horse.
 */
import { dot, float, max, positionWorld, varying, vec3 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { PlanetLighting } from '@nickelm/wanderglobe/render';
import { SURFACE_TUNING } from './material';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** What of it a surface of this color and normal (world) gives back, times `open` (0 under the rock). */
export function bounced(lighting: PlanetLighting, albedo: V3, normal: V3, open: F = float(1)): V3 {
  const { sky, sun, tint } = SURFACE_TUNING.bounce;
  // Worked out at the corners: it hardly changes over a figure.
  const light = lighting.atVertex(positionWorld as unknown as V3);
  const high = max(dot(light.up, lighting.sunDirection as unknown as V3), 0);
  const thrown = varying(
    light.sky
      .mul(sky)
      .add(light.sunlight.mul(high.mul(sun)))
      .mul(vec3(...tint)),
    'vThrown',
  ) as unknown as V3;
  const up = varying(light.up, 'vUp') as unknown as V3;
  const down = float(0.5).sub(dot(normal, up).mul(0.5));
  return albedo.mul(thrown).mul(down.mul(open)) as V3;
}
