/**
 * The terrain's shading normals (docs/visual-style.md Part I, Terrain; WP-2.42c, D-230): the
 * ground and the canopy shell are lit by the drawn surface's smooth normal, stored per vertex
 * (D-226), exaggerated as the heights are and tilted by height fields finer than the mesh (the
 * snow's drifts, the canopy's lumps). Until WP-2.42c the face normal under a fragment, from the
 * screen-space derivatives of its position, faceted the crags; nothing on the ground takes it now.
 */
import type { Node } from 'three/webgpu';
import { dot, float, max, normalize } from 'three/tsl';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/**
 * The smooth normal of an exaggerated surface (WP-2.42): `vertex`, the true-scale surface's
 * unit normal, with its gradient up − n / (n · up) scaled by `exaggeration`, as the heights are.
 */
export function exaggeratedNormal(vertex: V3, up: V3, exaggeration: F): V3 {
  const n = normalize(vertex);
  return normalize(
    up.mul(float(1).sub(exaggeration)).add(n.div(max(dot(n, up), 0.05)).mul(exaggeration)),
  ) as V3;
}

/**
 * `normal` tilted by the gradient of a height field (m per m, any frame axis): its part across
 * the normal leans the normal away from the rise (WP-2.42b: snow drifts, the canopy's lumps).
 */
export function bumpNormal(normal: V3, gradient: V3): V3 {
  const across = gradient.sub(normal.mul(dot(gradient, normal)));
  return normalize(normal.sub(across)) as V3;
}
