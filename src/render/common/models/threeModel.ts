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
import { attribute, normalWorld, positionLocal, positionWorld, vec3 } from 'three/tsl';
import { buildModel } from './builder';
import type { BuiltModel } from './builder';
import { modelSpec } from './library';
import type { PlanetLighting } from '../../world/lighting/planetLighting';

type V3 = Node<'vec3'>;

export function modelGeometry(m: BuiltModel): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(m.position, 3));
  g.setAttribute('normal', new BufferAttribute(m.normal, 3));
  g.setAttribute('color', new BufferAttribute(m.color, 3));
  g.setAttribute('ao', new BufferAttribute(m.ao, 1));
  g.setAttribute('outlineNormal', new BufferAttribute(m.outlineNormal, 3));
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
 * position. Both sides, so thin parts read from behind.
 */
export function litModelMaterial(lighting: PlanetLighting): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ side: DoubleSide });
  const albedo = attribute('color', 'vec3').mul(attribute('ao', 'float')) as V3;
  m.colorNode = lighting.shadeDiffuse(albedo, normalWorld as V3, positionWorld as V3);
  return m;
}

/**
 * The inverted-hull ink outline: back faces pushed out along the outline normals by
 * `offset` (a uniform, world meters), in the ink color. Draw it with the lit mesh.
 */
export function inkModelMaterial(offset: Node<'float'>): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ side: BackSide });
  const on = attribute('outlineNormal', 'vec3');
  m.positionNode = positionLocal.add(on.mul(offset));
  m.colorNode = vec3(...INK_LINEAR);
  return m;
}
