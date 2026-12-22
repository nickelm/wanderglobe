/**
 * A skinned column for the entity tests: a box 0.4 m wide and 2 m tall, its feet at the origin,
 * its vertices bound to a chain of bones up its height.
 */
import { BoxGeometry, BufferAttribute, Uint16BufferAttribute } from 'three/webgpu';
import type { BufferGeometry } from 'three/webgpu';
import type { EntitySkeleton } from '../../src/render/world/entities';

export const COLUMN_HEIGHT = 2;

export function columnGeometry(bones: number): BufferGeometry {
  const g = new BoxGeometry(0.4, COLUMN_HEIGHT, 0.4, 1, 16, 1).translate(0, COLUMN_HEIGHT / 2, 0);
  const y = g.getAttribute('position');
  const index = new Uint16Array(y.count * 4);
  const weight = new Float32Array(y.count * 4);
  for (let i = 0; i < y.count; i++) {
    const at = (Math.max(0, Math.min(1, y.getY(i) / COLUMN_HEIGHT)) * (bones - 1)) as number;
    const lower = Math.min(bones - 2, Math.floor(at));
    index.set([lower, lower + 1, 0, 0], i * 4);
    // Halves: weights that sum to 1 exactly, so the bind pose is the unskinned mesh to the bit.
    const w = Math.round((at - lower) * 2) / 2;
    weight.set([1 - w, w, 0, 0], i * 4);
  }
  g.setAttribute('skinIndex', new Uint16BufferAttribute(index, 4));
  g.setAttribute('skinWeight', new BufferAttribute(weight, 4));
  return g;
}

/** Leans the column sideways along +z: each bone moved by up to `lean` m at the top. */
export function leanColumn(s: EntitySkeleton, lean: number): void {
  for (let b = 0; b < s.boneCount; b++) s.palette[b * 16 + 14] = (lean * b) / (s.boneCount - 1);
  s.commit();
}
