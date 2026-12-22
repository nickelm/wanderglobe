/**
 * The material of a game's meshes (WP-2.120, P-051): the game's albedo in the world's light. It
 * calls what the engine's own figures call and adds no light of its own: the painted light of
 * `PlanetLighting.shadeDiffuse` (sun, sky, moon, the terrain's, the clouds' and the objects'
 * shadows) and, under the rock, a tunnel's (`indoorDiffuse`, the math of `indoorModelMaterial`).
 * Haze and fog come over it in the pipeline, by its depth, as over every opaque mesh.
 *
 * Works for `Mesh`, `SkinnedMesh` and `InstancedMesh`: the default normal is three's
 * `normalWorld`, taken after skinning and instancing.
 */
import { FrontSide, MeshBasicNodeMaterial } from 'three/webgpu';
import type { Node, Object3D, Side } from 'three/webgpu';
import {
  interleavedGradientNoise,
  modelWorldMatrix,
  normalize,
  normalWorld,
  positionWorld,
  screenCoordinate,
  vec4,
} from 'three/tsl';
import { IndoorLight, indoorDiffuse } from '../infra/tunnelLayer';
import { RAMP } from '../lighting/planetLighting';
import type { PlanetLighting, RampClass } from '../lighting/planetLighting';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

export interface EntityMaterialOptions {
  /** The surface's color, linear RGB, before any light. */
  albedo: V3;
  /** The shading normal, a unit vector in world space; three's own (`normalWorld`) by default. */
  normal?: V3;
  /**
   * The shading normal in the mesh's own frame, in place of `normal`: turned by the mesh's
   * place alone, so on a skinned mesh it must be skinned already.
   */
  normalLocal?: V3;
  /** The class of the painted ramp (`RAMP.figure` by default). */
  ramp?: RampClass;
  /**
   * The tunnel's light under the rock: one figure's own, or `'entity'` for the light of
   * whichever entity draws (`EntityOptions.indoor`), so many entities share one material.
   * None: the open air's light everywhere.
   */
  indoor?: IndoorLight | 'entity';
  /**
   * How much of the surface shows, 0..1: a dithered dissolve, which leaves the mesh opaque to
   * the depth, the fog and the draw order. The objects' shadow does not follow it
   * (`Entity.castShadows` switches that).
   */
  opacity?: F;
  /** Cut `opacity` at this value instead of dithering it: a texture's alpha test. */
  cutoff?: number | F;
  /** The sides drawn; the front by default (`DoubleSide` for hair and cloth of one sheet). */
  side?: Side;
}

const NO_LIGHT = new IndoorLight();

/** The light of the entity an object belongs to, as the layer marks its meshes. */
const lightOf = (object: Object3D | null | undefined): IndoorLight =>
  (object?.userData.entityLight as IndoorLight | undefined) ?? NO_LIGHT;

let shared: IndoorLight | null = null;

/** An `IndoorLight` whose uniforms take the drawn entity's own before each draw. */
function drawnEntityLight(): IndoorLight {
  if (shared) return shared;
  const l = (shared = new IndoorLight());
  l.shelter.onObjectUpdate((f) => lightOf(f.object).shelter.value);
  l.torches.onObjectUpdate((f, u) => u.value.copy(lightOf(f.object).torches.value));
  l.portal.onObjectUpdate((f, u) => u.value.copy(lightOf(f.object).portal.value));
  l.mouth0.onObjectUpdate((f, u) => u.value.copy(lightOf(f.object).mouth0.value));
  l.mouth1.onObjectUpdate((f, u) => u.value.copy(lightOf(f.object).mouth1.value));
  return l;
}

/** A material that lights a game's albedo as the engine lights its figures. */
export function entityMaterial(
  lighting: PlanetLighting,
  options: EntityMaterialOptions,
): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ side: options.side ?? FrontSide });
  m.name = 'Entity';
  const { albedo, normalLocal, opacity, cutoff } = options;
  const ramp = options.ramp ?? RAMP.figure;
  const world = (
    normalLocal
      ? normalize(modelWorldMatrix.mul(vec4(normalLocal, 0)).xyz)
      : (options.normal ?? normalWorld)
  ) as V3;
  const indoor = options.indoor === 'entity' ? drawnEntityLight() : options.indoor;
  m.colorNode = indoor
    ? indoorDiffuse(lighting, indoor, albedo, world, ramp)
    : lighting.shadeDiffuse(albedo, world, positionWorld as V3, undefined, ramp);
  if (opacity) {
    const threshold = cutoff ?? (interleavedGradientNoise(screenCoordinate.xy) as F);
    m.maskNode = opacity.greaterThan(threshold);
  }
  return m;
}
