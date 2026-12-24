/**
 * The exact arithmetic on the CPU (D-1010): each function against the true value, which `Math`
 * gives in f64 far closer than these bounds, and the values at the edges.
 */
import { describe, expect, it } from 'vitest';
import {
  EX_LEAST,
  EX_PI,
  EX_TURN_MOST,
  F32_MOST,
  F32_TINY,
  exAcos,
  exAdd,
  exAsin,
  exAtan,
  exAtan2,
  exCos,
  exCross,
  exDistance,
  exDiv,
  exDot,
  exExp,
  exExp2,
  exFract,
  exInverseSqrt,
  exLength,
  exLog,
  exLog2,
  exMix,
  exMul,
  exNormalize,
  exPack4x8unorm,
  exPow,
  exRamp,
  exSin,
  exSmoothstep,
  exSqrt,
  exSub,
  exTan,
  exUnpack2x16float,
  exUnpack4x8unorm,
  exactFloats,
  exactMirror,
  f32Bits,
  f32FromBits,
} from '../src/world/gpu/exact/exactF32';
import { probeTriples, probeWords } from '../src/world/gpu/exact/exactProbe';

const f = Math.fround;
const N = 200_000;

/** The distance between two f32 values next to x. */
function ulp(x: number): number {
  const a = Math.max(Math.abs(x), F32_TINY);
  return 2 ** (Math.min(Math.floor(Math.log2(a)), 127) - 23);
}

/** The largest error of `got` against `want` in units in the last place of the true value. */
function worst(
  inputs: Iterable<number>,
  got: (x: number) => number,
  want: (x: number) => number,
): { ulps: number; at: number } {
  let ulps = 0;
  let at = 0;
  for (const x of inputs) {
    const w = want(x);
    const e = Math.abs(got(x) - w) / ulp(w);
    if (!(e <= ulps)) [ulps, at] = [e, x];
  }
  return { ulps, at };
}

/** f32 values spread evenly over [lo, hi], and as many spread evenly over their exponents. */
function* spread(lo: number, hi: number, n = N): Generator<number> {
  const next = probeWords(7);
  const unit = (): number => next() / 2 ** 32;
  for (let k = 0; k < n; k++) yield f(lo + (hi - lo) * unit());
  for (let k = 0; k < n; k++) {
    const x = f(Math.max(Math.abs(lo), Math.abs(hi)) * 2 ** (-30 * unit()) * (next() & 1 ? 1 : -1));
    if (x >= lo && x <= hi) yield x;
  }
}

/** The f32 values about every multiple of `step` up to `most`, on both sides of zero. */
function* about(step: number, most: number): Generator<number> {
  for (let k = 1; k * step <= most; k++) {
    const i = f32Bits(k * step);
    for (let d = -3; d <= 3; d++) {
      yield f32FromBits(i + d);
      yield -f32FromBits(i + d);
    }
  }
}

describe('the exact operations', () => {
  const values = new Float32Array(probeTriples(N).buffer);

  it('round the sum, the product, the quotient and the root once', () => {
    let wrong = 0;
    for (let k = 0; k < N; k++) {
      const a = values[3 * k]!;
      const b = values[3 * k + 1]!;
      const same = (got: number, want: number): void => {
        // A product or a quotient under the least magnitude is a zero.
        if (!Object.is(got, Math.abs(f(want)) >= EX_LEAST ? f(want) : 0)) wrong++;
      };
      if (!Object.is(exAdd(a, b), f(a + b)) || !Object.is(exSub(a, b), f(a - b))) wrong++;
      same(exMul(a, b), a * b);
      if (b !== 0) same(exDiv(a, b), f(a / b));
      same(exSqrt(Math.abs(a)), f(Math.sqrt(Math.abs(a))));
    }
    expect(wrong).toBe(0);
  });

  it('stay finite at the edges of division and roots', () => {
    expect(exDiv(3, 0)).toBe(F32_MOST);
    expect(exDiv(-3, 0)).toBe(-F32_MOST);
    expect(exDiv(-3, -0)).toBe(-F32_MOST);
    expect(exDiv(0, 0)).toBe(0);
    expect(exDiv(1e30, -1e-30)).toBe(-F32_MOST);
    expect(exDiv(-1e-30, 1e30)).toBe(0);
    expect(Object.is(exDiv(-0, 5), 0)).toBe(true);
    expect(exSqrt(0)).toBe(0);
    expect(exSqrt(-4)).toBe(0);
    expect(exInverseSqrt(0)).toBe(F32_MOST);
    expect(exInverseSqrt(16)).toBe(0.25);
    expect(exMul(f(0.999 * EX_LEAST), 1)).toBe(0);
    expect(exMul(EX_LEAST, 1)).toBe(EX_LEAST);
  });

  it('never leave a subnormal number, nor the least normal one', () => {
    // The smallest values there are and their neighbors: sums of them are multiples of 2⁻¹²⁵.
    const next = probeWords(11);
    let wrong = 0;
    let least = 1;
    for (let k = 0; k < N; k++) {
      const bits = f32Bits(EX_LEAST) + (next() % 0x1000000);
      const a = f32FromBits(bits);
      const b = f32FromBits(bits + (next() % 4));
      const c = f32FromBits(f32Bits(EX_LEAST) + (next() % 0x1000000));
      const d = exSub(a, b);
      for (const sum of [d, exSub(exAdd(d, c), c), exAdd(exSub(c, a), exSub(b, c))]) {
        if (sum === 0) continue;
        least = Math.min(least, Math.abs(sum));
        if (Math.abs(sum) < 2 * F32_TINY || exMul(sum, 0.75) !== 0) wrong++;
      }
    }
    expect(wrong).toBe(0);
    expect(least).toBe(2 * F32_TINY);
  });

  it('takes floats with the tiny ones out', () => {
    const plain = new Float32Array([0, 1, -EX_LEAST, 3e-30, -5]);
    expect(exactFloats(plain)).toBe(plain);
    const tiny = new Float32Array([1, 1e-31, -1e-40, -2]);
    expect([...exactFloats(tiny)]).toEqual([1, 0, 0, -2]);
    expect(tiny[1]).toBeGreaterThan(0);
  });
});

describe('the exact functions', () => {
  const bound = (
    name: string,
    inputs: Iterable<number>,
    got: (x: number) => number,
    want: (x: number) => number,
  ): void => {
    const { ulps, at } = worst(inputs, got, want);
    expect(ulps, `${name} at ${at}`).toBeLessThanOrEqual(4);
  };

  it('are within 4 units in the last place', () => {
    // Down to the least magnitude, under which all is 0.
    bound('exp', spread(-70.7, 88.7), exExp, Math.exp);
    bound('exp2', spread(-102, 127.9), exExp2, (x) => 2 ** x);
    bound('log', spread(1e-6, 1e8), exLog, Math.log);
    bound('log near 1', spread(0.5, 2), exLog, Math.log);
    bound('log2', spread(1e-6, 1e8), exLog2, Math.log2);
    bound('log2 near 1', spread(0.5, 2), exLog2, Math.log2);
    bound('sin', spread(-1e4, 1e4), exSin, Math.sin);
    bound('sin about its zeros', about(Math.PI / 2, 1e4), exSin, Math.sin);
    bound('cos', spread(-1e4, 1e4), exCos, Math.cos);
    bound('cos about its zeros', about(Math.PI / 2, 1e4), exCos, Math.cos);
    bound('tan', spread(-1e4, 1e4), exTan, Math.tan);
    bound('tan about its zeros', about(Math.PI / 2, 1e4), exTan, Math.tan);
    bound('atan', spread(-10, 10), exAtan, Math.atan);
    bound('atan far out', spread(-1e6, 1e6), exAtan, Math.atan);
    bound('asin', spread(-1, 1), exAsin, Math.asin);
    bound('acos', spread(-1, 1), exAcos, Math.acos);
    bound('inverseSqrt', spread(1e-6, 1e8), exInverseSqrt, (x) => 1 / Math.sqrt(x));
  });

  it('take large angles as f32 holds them', () => {
    let worstError = 0;
    for (const x of spread(-6e7, 6e7)) {
      worstError = Math.max(
        worstError,
        Math.abs(exSin(x) - Math.sin(x)),
        Math.abs(exCos(x) - Math.cos(x)),
      );
    }
    expect(worstError).toBeLessThan(2e-7);
    expect(exSin(EX_TURN_MOST)).toBe(0);
    expect(exCos(-EX_TURN_MOST)).toBe(1);
  });

  it('turn atan2 through all four quadrants', () => {
    const next = probeWords(11);
    const any = (): number => f((next() / 2 ** 31 - 1) * 2 ** ((next() % 24) - 12));
    let ulps = 0;
    for (let k = 0; k < N; k++) {
      const [y, x] = [any(), any()];
      const w = Math.atan2(y, x);
      ulps = Math.max(ulps, Math.abs(exAtan2(y, x) - w) / ulp(w));
    }
    expect(ulps).toBeLessThanOrEqual(4);
    expect(exAtan2(0, 0)).toBe(0);
    expect(exAtan2(0, 2)).toBe(0);
    expect(exAtan2(-0, -2)).toBe(EX_PI);
    expect(exAtan2(3, 0)).toBe(f(Math.PI / 2));
    expect(exAtan2(-3, 0)).toBe(-f(Math.PI / 2));
  });

  it('raise to a power within 2e-6', () => {
    const next = probeWords(13);
    const unit = (): number => next() / 2 ** 32;
    let most = 0;
    let first = 0;
    for (let k = 0; k < N; k++) {
      const x = f(10 ** (-6 + 14 * unit()));
      const y = f(16 * unit() - 8);
      const w = x ** y;
      if (w > 2 * EX_LEAST && w < F32_MOST) most = Math.max(most, Math.abs(exPow(x, y) / w - 1));
      // An exponent next to 1 goes the long way round.
      const beside = f(1 + 2 ** -23);
      first = Math.max(first, Math.abs(exPow(x, beside) / x ** beside - 1));
      if (exPow(x, 1) !== x) throw new Error(`${x} to the power of 1`);
    }
    expect(most).toBeLessThan(2e-6);
    expect(first).toBeLessThan(4e-7);
    expect(exPow(0, 0.45)).toBe(0);
    expect(exPow(0, 0)).toBe(1);
    expect(exPow(7, 0)).toBe(1);
    expect(exPow(0, -1)).toBe(F32_MOST);
    expect(exPow(-2, 2)).toBe(0);
    expect(exPow(1e8, 8)).toBe(F32_MOST);
    expect(exPow(1e8, -8)).toBe(0);
  });

  it('end where f32 does', () => {
    expect(exExp(0)).toBe(1);
    expect(exExp(-87.4)).toBe(0);
    expect(exExp(-1e30)).toBe(0);
    expect(exExp(88.8)).toBe(F32_MOST);
    expect(exExp(1e30)).toBe(F32_MOST);
    expect(exExp2(10)).toBe(1024);
    expect(exExp(-71)).toBe(0);
    expect(exExp2(-102)).toBe(EX_LEAST);
    expect(exExp2(-103)).toBe(0);
    expect(exExp2(-126)).toBe(0);
    expect(exExp2(128)).toBe(F32_MOST);
    expect(exLog(1)).toBe(0);
    expect(exLog(0)).toBe(-F32_MOST);
    expect(exLog2(-1)).toBe(-F32_MOST);
    expect(exLog2(4096)).toBe(12);
    expect(exLog2(F32_MOST)).toBe(128);
    expect(exAsin(2)).toBe(f(Math.PI / 2));
    expect(exAcos(1)).toBe(0);
    expect(exAcos(-1.5)).toBe(EX_PI);
    expect(exTan(f(Math.PI / 4))).toBeCloseTo(1, 6);
  });
});

describe('the exact blends, vectors and packings', () => {
  it('follow their formulas', () => {
    // The one with its inverse known differs by a rounding or two.
    expect(exRamp(0, 0.5, 1)).toBe(0.5);
    expect(exRamp(3, f(-1 / 5), 4)).toBe(0);
    expect(exRamp(3, f(-1 / 5), -3)).toBe(1);
    for (const x of spread(-3, 4, 20_000))
      expect(Math.abs(exRamp(-2.5, f(1 / 5.75), x) - exSmoothstep(-2.5, 3.25, x))).toBeLessThan(
        3e-7,
      );
    expect(exSmoothstep(0, 2, 1)).toBe(0.5);
    expect(exSmoothstep(3, -2, 4)).toBe(0);
    expect(exSmoothstep(3, -2, -3)).toBe(1);
    expect(exSmoothstep(3, -2, 0.5)).toBe(0.5);
    // Edges that meet are a step.
    expect(exSmoothstep(1, 1, 0.5)).toBe(0);
    expect(exSmoothstep(1, 1, 1)).toBe(0);
    expect(exSmoothstep(1, 1, 1.5)).toBe(1);
    expect(exMix(3, 5, 0)).toBe(3);
    expect(exMix(3, 5, 1)).toBe(5);
    expect(exMix(3, 5, 0.25)).toBe(3.5);
    expect(exFract(-1.25)).toBe(0.75);
    expect(exDot([1, 2, 3, 4], [5, 6, 7, 8])).toBe(70);
    expect(exLength([3, 4])).toBe(5);
    expect(exLength([-3])).toBe(3);
    expect(exDistance([1, 2, 3], [1, 5, 7])).toBe(5);
    expect(exNormalize([0, 0, 0])).toEqual([0, 0, 0]);
    expect(exNormalize([0, -8])).toEqual([0, -1]);
    expect(exCross([1, 0, 0], [0, 1, 0])).toEqual([0, 0, 1]);
    // Left to right: the small one is lost against the first sum.
    expect(exDot([2 ** 24, 1, -(2 ** 24)], [1, 1, 1])).toBe(0);
  });

  it('pack and unpack', () => {
    const bits = 0xff80_01c0;
    const v = exUnpack4x8unorm(bits);
    expect(v).toEqual([192, 1, 128, 255].map((b) => f(b / 255)));
    expect(exPack4x8unorm(v)).toBe(bits);
    expect(exPack4x8unorm([-1, 2, 0.5, 0])).toBe(0x0080ff00);
    // 1 and −2, then the smallest half and the largest.
    expect(exUnpack2x16float(0xc000_3c00)).toEqual([1, -2]);
    expect(exUnpack2x16float(0x7bff_0001)).toEqual([2 ** -24, 65504]);
    expect(exUnpack2x16float(0x83ff_8000)).toEqual([0, f(-1023 * 2 ** -24)]);
  });

  it('are found by the library names', () => {
    expect(exactMirror('exAdd3', [1, 2, 3], [4, 5, 6])).toEqual([5, 7, 9]);
    expect(exactMirror('exAtan2', [1], [-1])).toEqual([exAtan2(1, -1)]);
    expect(exactMirror('exAtanV2', [1, 2])).toEqual([exAtan(1), exAtan(2)]);
    expect(exactMirror('exAtan22', [1, 2], [3, 4])).toEqual([exAtan2(1, 3), exAtan2(2, 4)]);
    expect(exactMirror('exLog2', [8])).toEqual([3]);
    expect(() => exactMirror('exNone', [1])).toThrow();
  });
});
