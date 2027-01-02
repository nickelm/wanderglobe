/**
 * The characters' surface in the engine's world view (P-051): `material.ts` in the painted light,
 * and the light the ground throws back. A file of its own, so that a page without a world does not
 * load the engine's light for it.
 */
import { AdditiveBlending, DoubleSide, MeshBasicNodeMaterial } from 'three/webgpu';
import type { Node, WebGPURenderer } from 'three/webgpu';
import {
  cameraProjectionMatrix,
  cameraViewMatrix,
  cameraWorldMatrix,
  dot,
  float,
  modelWorldMatrix,
  normalize,
  positionGeometry,
  saturate,
  sin,
  smoothstep,
  time,
  uniform,
  varying,
  vec3,
  vec4,
} from 'three/tsl';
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
  const night = uniform(0).onRenderUpdate((_, u) => void (u.value = lighting.night));
  // It swells and sinks slowly.
  const light = vec3(...SURFACE_TUNING.ghostlight.color).mul(
    (night as unknown as F).mul(sin(time.mul(1.3)).mul(0.15).add(1)),
  ) as unknown as V3;
  material.colorNode = (material.colorNode as V3).add(light.mul(n.glow));
  return surfaceOf(material, dyes, textures, hazeOf(light));
}

/** The haze round a ghost: a quad of its height, from -1 to 1, turned to the eye. */
function hazeOf(light: V3): MeshBasicNodeMaterial {
  const { haze, before, wide } = SURFACE_TUNING.ghostlight;
  const m = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
  });
  m.name = 'ghostlight';
  const across = varying(positionGeometry.xy, 'vHaze');
  const middle = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz;
  const size = modelWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz.length();
  const right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz;
  const up = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
  const toEye = normalize(cameraWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz.sub(middle));
  const at = middle
    .add(right.mul(positionGeometry.x.mul(size)))
    .add(up.mul(positionGeometry.y.mul(size)))
    .add(toEye.mul(before));
  m.vertexNode = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(at, 1)));
  const left = saturate(float(1).sub(dot(across, across)));
  const ground = smoothstep(-1 / wide, 0.1, across.y);
  m.colorNode = vec4(light.mul(left.mul(left).mul(ground).mul(haze)), 1);
  return m;
}
