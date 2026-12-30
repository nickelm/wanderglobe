/**
 * Built models (builder.ts) as three.js geometry: non-indexed `BufferGeometry` with
 * `position`, `normal` (the face normal), `color` (linear rgb), `ao`, and the soft forms'
 * `soft` (smooth normal and occlusion) and `tint` (WP-2.55b), and the painted kit's `paint`
 * (face coordinates and material, WP-2.55b); and the lit material every model shares.
 */
import { BufferAttribute, BufferGeometry, DoubleSide, MeshBasicNodeMaterial } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  attribute,
  modelWorldMatrix,
  normalize,
  normalWorld,
  positionWorld,
  vec4,
} from 'three/tsl';
import { buildModel } from './builder';
import type { BuiltModel } from './builder';
import { modelSpec } from './library';
import { materialTone } from './materialPaint';
import { soften } from './softForms';
import type { PlanetLighting, RampClass } from '../../world/lighting/planetLighting';

type V3 = Node<'vec3'>;

export function modelGeometry(m: BuiltModel): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(m.position, 3));
  g.setAttribute('normal', new BufferAttribute(m.normal, 3));
  g.setAttribute('color', new BufferAttribute(m.color, 3));
  g.setAttribute('ao', new BufferAttribute(m.ao, 1));
  g.setAttribute('soft', new BufferAttribute(m.soft, 4));
  g.setAttribute('tint', new BufferAttribute(m.tint, 3));
  g.setAttribute('paint', new BufferAttribute(m.paint, 3));
  g.computeBoundingSphere();
  return g;
}

const built = new Map<string, BuiltModel>();

/** The built model of a library spec (cached; same spec and scheme, same model). */
export function libraryModel(id: string, scheme?: string): BuiltModel {
  const key = `${id}:${scheme ?? ''}`;
  let m = built.get(key);
  if (!m) built.set(key, (m = buildModel(modelSpec(id), { scheme })));
  return m;
}

/**
 * A built model's albedo and normal (model frame) as `modelGeometry` carries them: with the soft
 * forms (WP-2.55b) the soft color and occlusion and the smooth normal, else the face's color,
 * occlusion and normal as before; times the painted kit's material.
 */
export function modelSurface(): { albedo: V3; normal: V3 } {
  const s = attribute('soft', 'vec4');
  const flat = attribute('color', 'vec3').mul(attribute('ao', 'float')) as V3;
  const round = attribute('tint', 'vec3').mul(s.w) as V3;
  const paint = attribute('paint', 'vec3');
  const tone = materialTone(paint.z as Node<'float'>, paint.xy as Node<'vec2'>);
  return {
    albedo: soften(flat, round).mul(tone) as V3,
    normal: soften(attribute('normal', 'vec3') as V3, s.xyz as V3),
  };
}

/**
 * The material of a built model placed camera-relative: the model's albedo (`modelSurface`)
 * lit by the planet's sun, sky and night light at the model's position. Both sides, so thin
 * parts read from behind. `ramp` is the model's class of the painted ramp (WP-2.51; the
 * ground's by default).
 */
export function litModelMaterial(
  lighting: PlanetLighting,
  ramp?: RampClass,
): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ side: DoubleSide });
  m.name = 'model';
  const { albedo, normal } = modelSurface();
  const world = soften(
    normalWorld as V3,
    normalize(modelWorldMatrix.mul(vec4(normal, 0)).xyz) as V3,
  );
  m.colorNode = lighting.shadeDiffuse(albedo, world, positionWorld as V3, undefined, ramp);
  return m;
}
