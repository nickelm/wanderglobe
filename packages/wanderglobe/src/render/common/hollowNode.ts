/**
 * `unpackHollow` (world/groundHollow.ts) in TSL (WP-2.15a): what a slot's landform value or a
 * root's holds of the farmable bit and of how far its place lies in a hollow, −1 to 1.
 */
import type { Node } from 'three/webgpu';
import { float, step, uint } from 'three/tsl';
import { GROUND_HOLLOW } from '../../world/groundHollow';

type F = Node<'float'>;

/** The hollow of a packed value: the vertex's own, or its parent's. */
export function hollowNode(packed: F, parent = false): F {
  const word = uint(packed.add(0.5));
  const q = float(word.shiftRight(uint(parent ? 6 : 1)).bitAnd(uint(31)));
  return q.sub(step(16, q).mul(32)).div(GROUND_HOLLOW.steps) as F;
}

/** The farmable bit of a packed value. */
export const farmNode = (packed: F): F => float(uint(packed.add(0.5)).bitAnd(uint(1))) as F;
