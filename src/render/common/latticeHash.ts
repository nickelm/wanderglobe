/**
 * The render side's hash of an integer lattice point in [0, 1) (D-258): a PCG mix of the point's
 * 32-bit integers, in integer arithmetic only, so every GPU and the CPU give the same value to
 * the bit. It replaced `fract(sin(dot(p, c)) · 43758.5453)`, whose float32 dot each GPU rounds
 * in its own order, so each drew its own patches and the snow's CPU twin missed them.
 *
 * The lattice point's coordinates are whole numbers held as floats (a `floor`). Each becomes a
 * signed 32-bit integer as WGSL converts a float, rounding toward zero and saturating at the
 * range's ends, and then an unsigned one by its bits (two's complement, so −1 is 0xffffffff).
 * Only points within the signed range hash alike everywhere: beyond it GPUs differ (lavapipe
 * does not saturate). The noise's lattices lie far inside it.
 * The three are hashed in turn, `pcg(x + pcg(y + pcg(z)))` (Jarzynski and Olano, 2020), and the
 * top 24 bits of the result are the fraction, which float32 holds exactly.
 *
 * `latticeHashNode` is the TSL; `latticeHash` the CPU's, with `Math.imul` and `>>> 0` for the
 * unsigned wraparound. tests/gpu/latticeHash.test.ts compares the two bit for bit.
 */
import type { Node } from 'three/webgpu';
import { float, ivec3, uint } from 'three/tsl';

type F = Node<'float'>;
type U = Node<'uint'>;
type V3 = Node<'vec3'>;

const PCG_MUL = 747796405;
const PCG_INC = 2891336453;
const PCG_WORD = 277803737;
/** 2⁻²⁴: the top 24 bits of a hash as a fraction. */
const UNIT = 1 / 2 ** 24;

/** PCG's RXS-M-XS output of one LCG step, on unsigned 32-bit integers. */
export function pcg(v: number): number {
  const state = (Math.imul(v, PCG_MUL) + PCG_INC) >>> 0;
  const word = Math.imul((state >>> ((state >>> 28) + 4)) ^ state, PCG_WORD) >>> 0;
  return ((word >>> 22) ^ word) >>> 0;
}

/** A float as WGSL's `u32(i32(x))`: toward zero, saturated to the signed range, then its bits. */
export function latticeBits(x: number): number {
  if (!(x > -2147483648)) return x !== x ? 0 : 0x80000000;
  if (x >= 2147483647) return 0x7fffffff;
  return Math.trunc(x) >>> 0;
}

/** The unsigned 32-bit hash of an integer lattice point. */
export function latticeHashBits(x: number, y: number, z: number): number {
  return pcg((latticeBits(x) + pcg((latticeBits(y) + pcg(latticeBits(z))) >>> 0)) >>> 0);
}

/** The hash of an integer lattice point in [0, 1), exact in float32. */
export function latticeHash(x: number, y: number, z: number): number {
  return (latticeHashBits(x, y, z) >>> 8) * UNIT;
}

/** `pcg` in TSL. */
function pcgNode(v: U): U {
  const state = v.mul(uint(PCG_MUL)).add(uint(PCG_INC));
  const word = state
    .shiftRight(state.shiftRight(uint(28)).add(uint(4)))
    .bitXor(state)
    .mul(uint(PCG_WORD));
  return word.shiftRight(uint(22)).bitXor(word) as U;
}

/** `latticeHashBits` in TSL, of a point whose coordinates are whole numbers. */
export function latticeHashBitsNode(p: V3): U {
  const i = ivec3(p);
  const x = uint(i.x) as U;
  const y = uint(i.y) as U;
  const z = uint(i.z) as U;
  return pcgNode(x.add(pcgNode(y.add(pcgNode(z)) as U)) as U);
}

/** `latticeHash` in TSL: the hash of an integer lattice point in [0, 1). */
export function latticeHashNode(p: V3): F {
  return float(latticeHashBitsNode(p).shiftRight(uint(8))).mul(UNIT) as F;
}
