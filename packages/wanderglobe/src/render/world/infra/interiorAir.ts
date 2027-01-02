/**
 * The air of the interiors near the camera (WP-2.36a, D-114): boxes along a tunnel's bore,
 * as uniforms, so shaders can tell enclosed air from the open air: precipitation keeps out of
 * it, and the volumetrics leave a surface inside it as it is (fog, dust and rain shafts stay
 * outside and show only through a mouth).
 *
 * Each box is three vec4: its center on the floor (camera-relative, m) and its half-length;
 * the unit along and the half-width; the unit across and its height over the floor. Up is
 * across × along; a point is inside while |along| < half-length, |across| < half-width and
 * −1 m < up < height (`boreBoxes`, tunnelLight.ts).
 */
import { Vector4 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { abs, cross, dot, float, If, select, uniform } from 'three/tsl';
import { sceneArray } from '../../common/sceneUniforms';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** Most boxes held at once. */
export const INTERIOR_BOXES = 16;

export class InteriorAir {
  private readonly boxes = sceneArray(
    Array.from({ length: INTERIOR_BOXES * 3 }, () => new Vector4()),
    'vec4',
  );
  /** How many boxes are set. */
  readonly count = uniform(0);

  /** Sets `count` boxes from `data`, 12 numbers each (as above); 0 clears them. */
  set(data: readonly number[], count: number): void {
    const n = Math.min(INTERIOR_BOXES, count);
    const v = this.boxes.array as Vector4[];
    for (let k = 0; k < n * 3; k++)
      v[k]!.set(data[k * 4]!, data[k * 4 + 1]!, data[k * 4 + 2]!, data[k * 4 + 3]!);
    this.count.value = n;
  }

  /** 1 for a camera-relative point `p` inside a box, else 0. Any shader stage. */
  inside(p: V3): F {
    const hit = float(0).toVar();
    If(this.count.greaterThan(0), () => {
      for (let k = 0; k < INTERIOR_BOXES; k++) {
        const box = (i: number) => this.boxes.element(i) as unknown as V4;
        const a = box(k * 3);
        const b = box(k * 3 + 1);
        const c = box(k * 3 + 2);
        const d = p.sub(a.xyz);
        const up = dot(d, cross(c.xyz, b.xyz));
        const within = abs(dot(d, b.xyz))
          .lessThan(a.w)
          .and(abs(dot(d, c.xyz)).lessThan(b.w))
          .and(up.greaterThan(-1))
          .and(up.lessThan(c.w))
          .and(this.count.greaterThan(k));
        hit.assign(select(within, float(1), hit));
      }
    });
    return hit as F;
  }
}
