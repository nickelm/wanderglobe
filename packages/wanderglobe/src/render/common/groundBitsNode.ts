/**
 * What `packGround` and `packRoot` put together (world/groundBits.ts) read in TSL (WP-2.15a): how
 * far a vertex or a root lies in a hollow (−1 to 1), how much of it a talus fan covers (0 to 1),
 * and the landform masks.
 */
import type { Node } from 'three/webgpu';
import { float, uint, vec3, wgslFn } from 'three/tsl';
import { FAN_STEPS, HOLLOW_STEPS } from '../../world/groundBits';

type F = Node<'float'>;
type U = Node<'uint'>;

const hollow12 = wgslFn(`
fn hollow12(word: u32) -> f32 {
  return f32(bitcast<i32>(word << 20u) >> 20u) / ${HOLLOW_STEPS}.0;
}`);
const share8 = (w: U): F => float(w.bitAnd(uint(FAN_STEPS))).div(FAN_STEPS) as F;

/** The hollow of a vertex's word: its own, or its parent's level's. */
export const hollowNode = (word: U, parent = false): F =>
  hollow12(parent ? word.shiftRight(uint(12)) : word) as unknown as F;

/** The fans' share: its own from the word; its parent's too where the word beside it says so. */
export const fanNode = (word: U): F => share8(word.shiftRight(uint(24)) as U);
export const fanParentNode = (word: U, beside: U): F =>
  fanNode(word).mul(float(beside.shiftRight(uint(16)).bitAnd(uint(1)))) as F;
/** The unit of its wall's column a fan is of. */
export const fanUnitNode = (beside: U): F =>
  float(beside.shiftRight(uint(17)).bitAnd(uint(15))) as F;

/** Aridity, glaciation and the farmable bit, from the word whose high half holds them. */
export const landformNode = (beside: U): Node<'vec3'> =>
  vec3(
    float(beside.shiftRight(uint(24)).bitAnd(uint(15))).div(15),
    float(beside.shiftRight(uint(28)).bitAnd(uint(7))).div(7),
    float(beside.shiftRight(uint(31))),
  ) as unknown as Node<'vec3'>;

/** What a root's packed number holds. */
export function rootNode(packed: F): { farm: F; hollow: F; fan: F } {
  const word = uint(packed.add(0.5)) as U;
  return {
    farm: float(word.bitAnd(uint(1))) as F,
    hollow: hollowNode(word.shiftRight(uint(1)) as U),
    fan: share8(word.shiftRight(uint(13)) as U),
  };
}
