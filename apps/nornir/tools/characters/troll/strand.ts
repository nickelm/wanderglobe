/**
 * Things that grow in number (P-051): locks of hair, fronds, mushrooms, each a small swept mesh
 * with one place on the skin whose bones carry it. They share strips of the troll's image.
 */
import type { MeshData } from '../skinMesh';
import { cross } from '../vec';
import type { V3 } from '../vec';
import type { Stand } from './stand';
import { carried } from './sdf';
import type { Form } from './sdf';

/** A box of the image: left, top, right, bottom in shares of it. */
export type Patch = readonly [number, number, number, number];

export interface Ring {
  at: V3;
  /** Half its width and half its thickness (m). */
  wide: number;
  thick: number;
}

export class Growth {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly joints: number[] = [];
  private readonly weights: number[] = [];
  private readonly index: number[] = [];

  constructor(
    private readonly s: Pick<Stand, 'rig'>,
    private readonly forms: readonly Form[],
  ) {}

  private bones(root: V3) {
    return carried(this.forms, root, 0.022, (b) => this.s.rig.index(b));
  }

  /**
   * A closed tube of `sides` through rings, its flat side facing `face`, painted from the root
   * (the patch's top) to the tip. The last ring closes to a point where its width is 0. `soft`
   * turns its normals toward `face`, so that many locks shade as one mass.
   */
  tube(
    rings: readonly Ring[],
    face: V3,
    sides: number,
    patch: Patch,
    root = rings[0].at,
    soft = 0,
  ): void {
    const { joints, weights } = this.bones(root);
    const first = this.position.length / 3;
    const n = rings.length;
    for (const [i, r] of rings.entries()) {
      const a = rings[Math.max(0, i - 1)].at;
      const b = rings[Math.min(n - 1, i + 1)].at;
      const along = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      const side = unit(cross(along, face));
      const out = cross(side, along);
      for (let k = 0; k <= sides; k++) {
        const t = (k / sides) * 2 * Math.PI + Math.PI / 2;
        const [c, d] = [Math.cos(t), Math.sin(t)];
        for (let j = 0; j < 3; j++)
          this.position.push(r.at[j] + r.wide * c * side[j] + r.thick * d * out[j]);
        const m = unit(
          [0, 1, 2].map(
            (j) => (c * side[j]) / Math.max(r.wide, 1e-3) + (d * out[j]) / Math.max(r.thick, 1e-3),
          ) as unknown as V3,
        );
        this.normal.push(
          ...unit([0, 1, 2].map((j) => m[j] * (1 - soft) + face[j] * soft) as unknown as V3),
        );
        this.uv.push(
          patch[0] + (patch[2] - patch[0]) * (k / sides),
          patch[1] + (patch[3] - patch[1]) * (i / (n - 1)),
        );
        this.joints.push(...joints);
        this.weights.push(...weights);
      }
    }
    const w = sides + 1;
    for (let i = 0; i + 1 < n; i++)
      for (let k = 0; k < sides; k++) {
        const [p, q] = [first + i * w + k, first + (i + 1) * w + k];
        if (rings[i].wide > 0) this.index.push(p, q, p + 1);
        if (rings[i + 1].wide > 0) this.index.push(p + 1, q, q + 1);
      }
  }

  /** A flat blade seen from both sides: pairs of points along a rib. */
  blade(
    rib: readonly V3[],
    wide: readonly number[],
    across: readonly V3[],
    patch: Patch,
    root: V3,
  ): void {
    const { joints, weights } = this.bones(root);
    const n = rib.length;
    for (const turn of [1, -1]) {
      const first = this.position.length / 3;
      for (const [i, p] of rib.entries()) {
        const a = rib[Math.max(0, i - 1)];
        const b = rib[Math.min(n - 1, i + 1)];
        const along = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
        const up = unit(cross(across[i], along)).map((v) => v * turn);
        for (const e of [-1, 0, 1]) {
          for (let j = 0; j < 3; j++)
            this.position.push(
              p[j] + e * wide[i] * across[i][j] - Math.abs(e) * 0.25 * wide[i] * up[j] * turn,
            );
          this.normal.push(
            ...unit([0, 1, 2].map((j) => up[j] + 0.35 * e * across[i][j]) as unknown as V3),
          );
          this.uv.push(
            patch[0] + (patch[2] - patch[0]) * (0.5 + 0.5 * e),
            patch[1] + (patch[3] - patch[1]) * (i / (n - 1)),
          );
          this.joints.push(...joints);
          this.weights.push(...weights);
        }
      }
      for (let i = 0; i + 1 < n; i++)
        for (const k of [0, 1]) {
          const [p, q] = [first + i * 3 + k, first + (i + 1) * 3 + k];
          const quad = [p, p + 1, q, p + 1, q + 1, q];
          this.index.push(...(turn > 0 ? quad : quad.reverse()));
        }
    }
  }

  mesh(): MeshData {
    return {
      position: Float32Array.from(this.position),
      normal: Float32Array.from(this.normal),
      uv: Float32Array.from(this.uv),
      joints: Uint8Array.from(this.joints),
      weights: Float32Array.from(this.weights),
      index: Uint32Array.from(this.index),
    };
  }
}

export const unit = (a: V3): [number, number, number] => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
