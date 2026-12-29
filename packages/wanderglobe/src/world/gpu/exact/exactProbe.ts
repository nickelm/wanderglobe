/**
 * Whether a GPU computes the exact library's `guarded` mode as it should (D-1010): a small kernel
 * over the inputs and patterns that compilers and rounding modes get wrong, compared with the CPU
 * bit for bit. A GPU that fails it runs the `integer` mode.
 */
import type { GpuContext } from '../gpuContext';
import {
  exAdd,
  exDiv,
  exDot,
  exMul,
  exPow,
  exSin,
  exSqrt,
  exSub,
  f32Bits,
  f32FromBits,
} from './exactF32';
import { exactLibrary } from './exactLib';

const COUNT = 4096;
const RESULTS = 16;
/** Two constants a compiler would like to multiply with each other first. */
const K1 = Math.fround(0.7);
const K2 = Math.fround(1.9);

/** A whole-number generator (xorshift32), the same everywhere. */
export function probeWords(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>>= 0);
  };
}

/**
 * Triples (a, b, c) of f32 bits, each zero or a normal number mostly between 2⁻⁷⁰ and 2³⁸ in
 * magnitude, so that no sum of products overflows, in turn: any; c next to −a·b, so a fused
 * product shows; b next to −a; sums that tie; products that tie; products about the least
 * magnitude and sums that leave only its last places; one binade for all; zeros, powers of two
 * and full mantissas.
 */
export function probeTriples(count: number, seed = 0x1010): Uint32Array {
  const next = probeWords(seed);
  const out = new Uint32Array(3 * count);
  const sign = (): number => (next() & 1 ? 0x80000000 : 0);
  const join = (s: number, e: number, m: number): number =>
    (s | ((e + 127) << 23) | (m & 0x7fffff)) >>> 0;
  const some = (lo = -70, hi = 38): number =>
    join(sign(), lo + (next() % (hi - lo + 1)), next() >>> 7);
  // The next f32 but `by`, for a normal one well inside the range.
  const near = (x: number, by: number): number => (x === 0 ? 0 : f32Bits(x) + by);
  for (let k = 0; k < count; k++) {
    let a = some();
    let b = some();
    let c = some();
    const step = (next() % 5) - 2;
    switch (k & 7) {
      case 1:
        c = near(-exMul(f32FromBits(a), f32FromBits(b)), step);
        break;
      case 2:
        b = near(-f32FromBits(a), step * (next() & 0xff));
        break;
      case 3: {
        // Half a last place of a, or a last place and a half.
        const e = (next() % 60) - 30;
        a = join(sign(), e, next() >>> 9);
        b = join(sign(), e - 24 + (next() & 1), next() & 1 ? 0x400000 : 0);
        c = join(sign(), e - 24, 0);
        break;
      }
      case 4:
        a = join(sign(), (next() % 40) - 20, (next() & 0xfff) << 11);
        b = join(sign(), (next() % 40) - 20, (next() & 0xfff) << 11);
        break;
      case 5: {
        const e = next() % 60;
        a = join(sign(), e - 90, next() >>> 9);
        b = join(
          sign(),
          -12 - e - (next() % 3),
          next() & 1 ? next() >>> 9 : 0x7ffffe + (next() & 1),
        );
        c = some(-102, -78);
        if (next() & 1) {
          a = some(-102, -100);
          b = near(-f32FromBits(a), step);
        }
        break;
      }
      case 6: {
        const e = (next() % 40) - 20;
        a = join(sign(), e, next() >>> 9);
        b = join(sign(), e, next() >>> 9);
        c = join(sign(), e, next() >>> 9);
        break;
      }
      case 7: {
        const plain = [0, 0x3f800000, 0x40000000, 0x3f7fffff, 0x3f800001, 0x4b800000, 0x4b7fffff];
        a = next() & 1 ? a : plain[next() % 7]!;
        b = next() & 1 ? b : (plain[next() % 7]! | sign()) >>> 0;
        c = next() & 1 ? c : plain[next() % 7]!;
        break;
      }
    }
    // A subnormal number, or a zero with a sign, is a plain zero.
    out.set(
      [a, b, c].map((x) => (x & 0x7f800000 ? x : 0)),
      3 * k,
    );
  }
  return out;
}

const KERNEL = (): string => /* wgsl */ `
@group(0) @binding(0) var<uniform> exactZero: vec4u;
@group(0) @binding(1) var<storage, read> given: array<u32>;
@group(0) @binding(2) var<storage, read_write> found: array<f32>;

${exactLibrary(['exAdd', 'exSub', 'exMul', 'exDiv', 'exSqrt', 'exDot3', 'exPow', 'exSin'], 'guarded')}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let a = bitcast<f32>(given[3u * id.x]);
  let b = bitcast<f32>(given[3u * id.x + 1u]);
  let c = bitcast<f32>(given[3u * id.x + 2u]);
  let o = ${RESULTS}u * id.x;
  let near = bitcast<f32>((given[3u * id.x + 2u] & 0x03ffffffu) | 0x3c000000u);
  found[o] = exAdd(a, b);
  found[o + 1u] = exSub(a, b);
  found[o + 2u] = exMul(a, b);
  found[o + 3u] = exAdd(exMul(a, b), c);
  found[o + 4u] = exSub(exMul(a, b), c);
  found[o + 5u] = exSub(c, exMul(a, b));
  found[o + 6u] = exSub(exAdd(a, b), a);
  found[o + 7u] = exMul(exMul(a, ${K1}f), ${K2}f);
  found[o + 8u] = exDiv(a, b);
  found[o + 9u] = exDiv(abs(c), exSqrt(abs(c)));
  var sum = 0.0;
  for (var k = 0u; k < 6u; k++) {
    sum = exAdd(sum, exMul(a, bitcast<f32>(given[(3u * id.x + 5u * k + 1u) % ${3 * COUNT}u])));
  }
  found[o + 10u] = sum;
  found[o + 11u] = exDot3(vec3f(a, b, c), vec3f(b, c, a));
  found[o + 12u] = exAdd(exMul(a, b), exMul(a, c));
  found[o + 13u] = exSub(exSub(a, exSub(a, b)), b);
  found[o + 14u] = exPow(near, 1.7f);
  found[o + 15u] = exSin(near);
}
`;

/** The kernel's results on the CPU, as bits. */
function expected(given: Uint32Array): Uint32Array {
  const values = new Float32Array(given.buffer);
  const out = new Float32Array(RESULTS * COUNT);
  for (let k = 0; k < COUNT; k++) {
    const a = values[3 * k]!;
    const b = values[3 * k + 1]!;
    const c = values[3 * k + 2]!;
    const near = f32FromBits((given[3 * k + 2]! & 0x03ffffff) | 0x3c000000);
    const ab = exMul(a, b);
    let sum = 0;
    for (let j = 0; j < 6; j++)
      sum = exAdd(sum, exMul(a, values[(3 * k + 5 * j + 1) % (3 * COUNT)]!));
    out.set(
      [
        exAdd(a, b),
        exSub(a, b),
        ab,
        exAdd(ab, c),
        exSub(ab, c),
        exSub(c, ab),
        exSub(exAdd(a, b), a),
        exMul(exMul(a, K1), K2),
        exDiv(a, b),
        exDiv(Math.abs(c), exSqrt(Math.abs(c))),
        sum,
        exDot([a, b, c], [b, c, a]),
        exAdd(ab, exMul(a, c)),
        exSub(exSub(a, exSub(a, b)), b),
        exPow(near, Math.fround(1.7)),
        exSin(near),
      ],
      RESULTS * k,
    );
  }
  return new Uint32Array(out.buffer);
}

/**
 * True when the `guarded` mode gives the CPU's bits on this GPU; false means that kernels have to
 * use the `integer` mode.
 */
export async function probeExact(gpu: GpuContext): Promise<boolean> {
  const given = probeTriples(COUNT);
  const zero = gpu.uniformFrom(new Uint32Array(4), 'exact zero');
  const input = gpu.storageFrom(given, 'exact probe');
  const output = gpu.storage(4 * RESULTS * COUNT, 'exact probe results');
  try {
    gpu.dispatch(
      await gpu.kernelSoon(KERNEL(), 'main', 'the arithmetic probe'),
      [zero, input, output],
      [COUNT / 64],
    );
    const want = expected(given);
    return await gpu.readWith(output, output.size, 0, (mapped) => {
      const found = new Uint32Array(mapped);
      return want.every((bits, k) => bits === found[k]);
    });
  } finally {
    for (const b of [zero, input, output]) b.destroy();
  }
}
