/**
 * Faceted flat shading for the world view's terrain (docs/visual-style.md
 * Part I, Terrain).
 *
 * The normal of the triangle under a fragment, from screen-space derivatives
 * of its camera-relative position: a position interpolated across a triangle
 * lies in its plane, so the cross product of its derivatives is the plane's
 * normal, constant over the triangle. The terrain mesh needs no extra
 * vertices. Camera-relative positions keep the same relative precision at
 * every distance, so the normal does not get noisy near the camera.
 *
 * The cross product's sign depends on the screen's handedness, so the normal
 * is turned to face up (terrain has no overhangs). Skirts hang straight down,
 * where that sign is undefined; there, and wherever `facets` is 0, the smooth
 * vertex normal stands in.
 *
 * Call it before any per-fragment branch: WGSL takes derivatives only in
 * uniform control flow.
 */
import type { Node } from 'three/webgpu';
import { abs, cross, dFdx, dFdy, dot, float, max, mix, normalize, sign, step } from 'three/tsl';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** |n · up| under which a face counts as a skirt (about 87° from level). */
const SKIRT_FACING = 0.05;

/**
 * The face normal under a fragment, turned to face up, and whether it is usable (0 on skirts).
 *
 * @param position fragment position, camera-relative (positionWorld)
 * @param up unit radial direction
 */
export function orientedFace(position: V3, up: V3): { normal: V3; usable: F } {
  const face = normalize(cross(dFdx(position), dFdy(position)));
  const facing = dot(face, up);
  return { normal: face.mul(sign(facing)) as V3, usable: step(SKIRT_FACING, abs(facing)) as F };
}

/**
 * The shading normal: the face normal blended over the smooth one by
 * `facets` (0..1).
 *
 * @param position fragment position, camera-relative (positionWorld)
 * @param up unit radial direction
 * @param smooth the interpolated vertex normal
 * @param facets 1 for flat facets, 0 for smooth shading
 */
export function facetNormal(position: V3, up: V3, smooth: V3, facets: F): V3 {
  const face = orientedFace(position, up);
  return normalize(mix(smooth, face.normal, facets.mul(face.usable))) as V3;
}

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
