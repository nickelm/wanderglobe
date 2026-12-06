/**
 * Built models (builder.ts) as three.js geometry: non-indexed `BufferGeometry` with
 * `position`, `normal` (the face normal), `color` (linear rgb), `ao` and `outlineNormal`
 * attributes, the lit flat-shaded material every model shares, and the ink outline material.
 */
import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  MeshBasicNodeMaterial,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  attribute,
  modelWorldMatrix,
  normalize,
  normalWorld,
  positionLocal,
  positionWorld,
  vec3,
  vec4,
} from 'three/tsl';
import { buildModel } from './builder';
import { painterly, softNormals, styledInk, styledSurface } from './painterly';
import type { BuiltModel } from './builder';
import { modelSpec } from './library';
import type { PlanetLighting, RampClass } from '../../world/lighting/planetLighting';

type V3 = Node<'vec3'>;

export function modelGeometry(m: BuiltModel): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(m.position, 3));
  g.setAttribute('normal', new BufferAttribute(m.normal, 3));
  g.setAttribute('color', new BufferAttribute(m.color, 3));
  g.setAttribute('ao', new BufferAttribute(m.ao, 1));
  g.setAttribute('outlineNormal', new BufferAttribute(m.outlineNormal, 3));
  // The painterly study's soft normals (WP-2.49), only when its shaders are built.
  if (painterly.compiled)
    g.setAttribute('softNormal', new BufferAttribute(softNormals(m.position, m.normal), 3));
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

/** Ink color of model outlines (sRGB `#1A1B1D`, linear here). */
export const INK_LINEAR: [number, number, number] = [0.0103, 0.011, 0.0123];

/**
 * The flat-shaded material of a built model placed camera-relative: the vertex color
 * times the baked occlusion, lit by the planet's sun, sky and night light at the model's
 * position. Both sides, so thin parts read from behind. `ramp` is the model's class of the
 * painted ramp (WP-2.51; the ground's by default).
 */
export function litModelMaterial(
  lighting: PlanetLighting,
  ramp?: RampClass,
): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ side: DoubleSide });
  const albedo = attribute('color', 'vec3').mul(attribute('ao', 'float')) as V3;
  const today = () =>
    lighting.shadeDiffuse(albedo, normalWorld as V3, positionWorld as V3, undefined, ramp);
  if (!painterly.compiled) m.colorNode = today();
  else {
    // The painterly study (WP-2.49): the treatment the uniform picks.
    const soft = normalize(
      modelWorldMatrix.mul(vec4(attribute('softNormal', 'vec3'), 0)).xyz,
    ) as V3;
    m.colorNode = styledSurface(today, lighting, {
      albedo,
      soft,
      local: positionLocal as V3,
      localNormal: attribute('normal', 'vec3') as V3,
      relative: positionWorld as V3,
    });
  }
  return m;
}

/**
 * The inverted-hull ink outline: back faces pushed out along the outline normals by
 * `offset` (a uniform, world meters), in the ink color. Draw it with the lit mesh.
 */
export function inkModelMaterial(
  offset: Node<'float'>,
  lighting?: PlanetLighting,
): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ side: BackSide });
  const on = attribute('outlineNormal', 'vec3');
  m.positionNode = positionLocal.add(on.mul(offset));
  m.colorNode = vec3(...INK_LINEAR);
  // The painterly study (WP-2.49): B's outline in the object's own dark tone.
  if (painterly.compiled && lighting)
    m.colorNode = styledInk(
      vec3(...INK_LINEAR) as V3,
      lighting,
      attribute('color', 'vec3').mul(attribute('ao', 'float')) as V3,
      normalWorld as V3,
      positionWorld as V3,
    );
  return m;
}
