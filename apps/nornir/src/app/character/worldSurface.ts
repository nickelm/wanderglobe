/**
 * The characters' surface in the engine's world view (P-051): `material.ts` in the painted light,
 * and the light the ground throws back. A file of its own, so that a page without a world does not
 * load the engine's light for it.
 */
import { DoubleSide } from 'three/webgpu';
import type { Node, WebGPURenderer } from 'three/webgpu';
import { float, uniform } from 'three/tsl';
import { entityMaterial } from '@nickelm/wanderglobe/render';
import type { PlanetLighting } from '@nickelm/wanderglobe/render';
import type { CharacterAssets } from './assets';
import { bounced } from './bounce';
import { DyeTable } from './dyes';
import { cutOut, SURFACE_TUNING, surfaceNodes, surfaceOf } from './material';
import type { CharacterSurface } from './material';
import { CharacterTextures } from './textures';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** In the world: the engine's light, its shadows and its dissolve. */
export function worldSurface(
  assets: CharacterAssets,
  lighting: PlanetLighting,
  renderer: WebGPURenderer,
): CharacterSurface {
  const dyes = new DyeTable();
  const textures = new CharacterTextures(assets, renderer);
  const n = surfaceNodes(
    textures,
    dyes,
    lighting.sunDirection as unknown as V3,
    SURFACE_TUNING.skin.pale.world,
  );
  const material = entityMaterial(lighting, {
    albedo: n.albedo,
    normal: n.normal,
    ramp: { wrap: n.wrap, soft: n.soft, shadow: float(0.45) as F },
    indoor: 'entity',
    opacity: n.opacity,
    side: DoubleSide,
  });
  material.positionNode = n.position;
  material.castShadowPositionNode = n.cast;
  cutOut(material, n.cover, renderer, n.there);
  // None of it under the rock, where the entity's own light takes over.
  const open = uniform(1).onObjectUpdate((f, u) => {
    const own = f.object?.userData.entityLight as { shelter: { value: number } } | undefined;
    u.value = 1 - (own?.shelter.value ?? 0);
  });
  material.colorNode = (material.colorNode as V3).add(
    bounced(lighting, n.albedo, n.normal, open as unknown as F),
  );
  return surfaceOf(material, dyes, textures);
}
