/**
 * The exact WGSL library's twin on the CPU (D-1010): every function of `exactLib.ts`, computed
 * in f32 by rounding each operation with `Math.fround`, and equal to it bit for bit. The probe
 * and the tests compare the GPU against it. Rounding an f64 result to f32 gives the correctly
 * rounded f32 result for + - * / and sqrt, and nothing else of `Math` that an engine may
 * approximate is used.
 *
 * The arithmetic, which holds in both places:
 *  - Arguments are finite, and zero or of a magnitude of `EX_LEAST`, 2⁻¹⁰², or more. The sign of
 *    a zero is never read.
 *  - Every operation rounds to nearest, ties to even. A product, a quotient or an exponential of
 *    a magnitude under `EX_LEAST` is +0. All values are then whole multiples of 2⁻¹²⁵, and so is
 *    every sum of them: a sum is 0 or a normal number, and needs no care for the subnormal ones,
 *    which GPUs treat each in its own way.
 *  - A sum or a product past the largest finite value is infinite, as in hardware; the kernels
 *    never reach it. Quotients, roots, exp, exp2, pow and log stop at the largest finite value.
 */

/** The smallest normal f32. */
export const F32_TINY = 2 ** -126;
/** Products, quotients and exponentials of a smaller magnitude are +0. */
export const EX_LEAST = 2 ** -102;
/** The largest finite f32. */
export const F32_MOST = (2 - 2 ** -23) * 2 ** 127;

const f = Math.fround;

export const EX_PI = f(Math.PI);
export const EX_HALF_PI = f(Math.PI / 2);
export const EX_QUARTER_PI = f(Math.PI / 4);
/** log2(e). */
export const EX_LOG2E = f(1.4426950408889634);
export const EX_LN2 = f(0.6931471805599453);
/** ln 2 in two parts; the first has 9 bits, so its product with an exponent is exact. */
export const EX_LN2_HI = 0.693359375;
export const EX_LN2_LO = f(-2.1219444005469057e-4);
/** tan(π/8), above which the arctangent turns by π/4. */
export const EX_TAN_PI_8 = f(0.41421356237309503);
/** The bits of √½: a mantissa is taken from [√½, √2). */
export const EX_SQRT_HALF_BITS = 0x3f3504f3;
/** 2/π as a 64-bit fraction, high word first. */
export const EX_TWO_OVER_PI = [0xa2f9836e, 0x4e441529] as const;
/** The sine and cosine of an angle of this magnitude or more are 0 and 1: f32 is 8 apart there. */
export const EX_TURN_MOST = 2 ** 26;

// The polynomials, lowest order first: minimax fits of the relative error, rounded to f32 one
// coefficient after another (the largest relative error of each in brackets).
/** (eʳ − 1 − r) / r², |r| ≤ ln 2 / 2 (3.4e-9). */
export const EX_EXP = [
  0.4999999403953552, 0.16666516661643982, 0.041668280959129333, 0.008369249291718006,
  0.0013820775784552097,
] as const;
/** (ln(1 + t) − t + t²/2) / t³, 1 + t in [√½, √2) (3.2e-8). */
export const EX_LOG = [
  0.3333390951156616, -0.2500133514404297, 0.199631005525589, -0.16577652096748352,
  0.14914509654045105, -0.14266927540302277, 0.08700380474328995,
] as const;
/** (sin r / r − 1) / r² in r², |r| ≤ π/4 (4.0e-9). */
export const EX_SIN = [-0.16666655242443085, 0.008332188241183758, -0.0001951809972524643] as const;
/** (cos r − 1 + r²/2) / r⁴ in r², |r| ≤ π/4 (1.2e-10). */
export const EX_COS = [0.04166664555668831, -0.0013887310633435845, 2.4432552891084924e-5] as const;
/** (tan r / r − 1) / r² in r², |r| ≤ π/4 (1.8e-8). */
export const EX_TAN = [
  0.33333155512809753, 0.13338834047317505, 0.053408391773700714, 0.024440569803118706,
  0.0031029521487653255, 0.009395591914653778,
] as const;
/** (atan x / x − 1) / x² in x², |x| ≤ tan(π/8) (2.1e-8). */
export const EX_ATAN = [
  -0.3333294689655304, 0.19977617263793945, -0.13876624405384064, 0.0805017426609993,
] as const;
/** (asin x / x − 1) / x² in x², |x| ≤ ½ (4.9e-9). */
export const EX_ASIN = [
  0.16666752099990845, 0.074953094124794, 0.04546914994716644, 0.024184778332710266,
  0.042158305644989014,
] as const;

const word = new Uint32Array(1);
const real = new Float32Array(word.buffer);

/** The bits of an f32, as WGSL's `bitcast<u32>`. */
export function f32Bits(x: number): number {
  real[0] = x;
  return word[0]!;
}

/** The f32 of 32 bits, as WGSL's `bitcast<f32>`. */
export function f32FromBits(bits: number): number {
  word[0] = bits;
  return real[0]!;
}

/** Rounds to f32; what is under `EX_LEAST` becomes +0. */
export function exFlush(x: number): number {
  const r = f(x);
  return Math.abs(r) >= EX_LEAST ? r : 0;
}

/**
 * Floats as a kernel may be given them: with 0 for every value under `EX_LEAST` in magnitude. The
 * array itself where it holds none, which is nearly always.
 */
export function exactFloats(data: Float32Array): Float32Array {
  const small = (x: number): boolean => x !== 0 && x < EX_LEAST && x > -EX_LEAST;
  return data.some(small) ? data.map((x) => (small(x) ? 0 : x)) : data;
}

export const exAdd = (a: number, b: number): number => f(a + b);
export const exSub = (a: number, b: number): number => f(a - b);
export const exMul = (a: number, b: number): number => exFlush(a * b);

/** The rounded quotient. a / 0 is the largest finite value with a's sign, and 0 / 0 is 0. */
export function exDiv(a: number, b: number): number {
  if (Math.abs(a) < F32_TINY) return 0;
  if (Math.abs(b) < F32_TINY) return a < 0 ? -F32_MOST : F32_MOST;
  return Math.max(-F32_MOST, Math.min(exFlush(a / b), F32_MOST));
}

/** The rounded root; 0 of anything not above 0. */
export const exSqrt = (x: number): number => (x >= F32_TINY ? f(Math.sqrt(x)) : 0);
export const exInverseSqrt = (x: number): number => exDiv(1, exSqrt(x));

/** c[0] + c[1]·x + …, from the highest order down. */
function poly(x: number, c: readonly number[]): number {
  let r = c[c.length - 1]!;
  for (let k = c.length - 2; k >= 0; k--) r = exAdd(exMul(r, x), c[k]!);
  return r;
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(Math.max(x, lo), hi);

/** eʳ for |r| up to about ln 2 / 2. */
function expCore(r: number): number {
  return exAdd(1, exAdd(r, exMul(exMul(r, r), poly(r, EX_EXP))));
}

/** p·2ⁿ for p in (½, 2) and |n| ≤ 256: 0 when it is tiny, the largest finite value when too large. */
function scale(p: number, n: number): number {
  const bits = f32Bits(p);
  const e = (bits >>> 23) + n;
  if (e <= 0) return 0;
  if (e >= 255) return F32_MOST;
  return exFlush(f32FromBits(bits + n * 2 ** 23));
}

export function exExp(v: number): number {
  const x = clamp(v, -104, 89);
  const n = Math.floor(exAdd(exMul(x, EX_LOG2E), 0.5));
  return scale(expCore(exSub(exSub(x, exMul(n, EX_LN2_HI)), exMul(n, EX_LN2_LO))), n);
}

export function exExp2(v: number): number {
  const x = clamp(v, -150, 129);
  const n = Math.floor(exAdd(x, 0.5));
  return scale(expCore(exMul(exSub(x, n), EX_LN2)), n);
}

/** x = 2ᵉ·m with m in [√½, √2), for x > 0: e, and ln m. */
function logParts(x: number): [number, number] {
  const i = f32Bits(x) + (0x3f800000 - EX_SQRT_HALF_BITS);
  const t = exSub(f32FromBits((i & 0x7fffff) + EX_SQRT_HALF_BITS), 1);
  const z = exMul(t, t);
  const tail = exSub(exMul(exMul(z, t), poly(t, EX_LOG)), exMul(0.5, z));
  return [(i >>> 23) - 127, exAdd(t, tail)];
}

/** The natural logarithm; of anything not above 0, the lowest finite value. */
export function exLog(x: number): number {
  if (!(x > 0)) return -F32_MOST;
  const [e, m] = logParts(x);
  return exAdd(exMul(e, EX_LN2_HI), exAdd(m, exMul(e, EX_LN2_LO)));
}

export function exLog2(x: number): number {
  if (!(x > 0)) return -F32_MOST;
  const [e, m] = logParts(x);
  return exAdd(e, exMul(m, EX_LOG2E));
}

/**
 * xʸ for x ≥ 0; a negative x counts as 0. 0ʸ is 0 for y > 0, 1 for y = 0 and the largest finite
 * value for y < 0. The exponent y·log2(x) is kept in two parts: y times x's own exponent, with y
 * cut at 12 bits so that both products are exact, and y times the logarithm of x's mantissa.
 */
export function exPow(x: number, y: number): number {
  if (!(x > 0)) return y > 0 ? 0 : y < 0 ? F32_MOST : 1;
  if (y === 1) return x;
  const [e, m] = logParts(x);
  const c = exMul(y, m);
  const total = clamp(exAdd(exMul(y, e), exMul(c, EX_LOG2E)), -200, 200);
  const n = Math.floor(exAdd(total, 0.5));
  if (n < -127) return 0;
  if (n > 128) return F32_MOST;
  const yh = f32FromBits(f32Bits(y) & 0xfffff000);
  const part = exAdd(exSub(exMul(yh, e), n), exMul(exSub(y, yh), e));
  return scale(expCore(exAdd(exMul(part, EX_LN2), c)), n);
}

const TWO_OVER_PI = (BigInt(EX_TWO_OVER_PI[0]) << BigInt(32)) | BigInt(EX_TWO_OVER_PI[1]);
const ONE = BigInt(1);
const QUARTER = ONE << BigInt(62);

/**
 * x = q·π/2 + r with |r| up to π/4 (a rounding over): r, and q modulo 4. The product with 2/π
 * is an integer one of 88 bits, so r keeps its relative precision next to a multiple of π/2.
 */
function turn(x: number): [number, number] {
  const a = Math.abs(x);
  if (a <= EX_QUARTER_PI) return [x, 0];
  if (a >= EX_TURN_MOST) return [0, 0];
  const bits = f32Bits(a);
  const product = BigInt((bits & 0x7fffff) | 0x800000) * TWO_OVER_PI;
  // Two bits of whole quarter turns, then 62 bits of fraction.
  const w = BigInt.asUintN(64, (product << BigInt((bits >>> 23) - 126)) >> BigInt(26));
  const q = Number(BigInt.asUintN(2, (w + (QUARTER >> ONE)) >> BigInt(62)));
  const rest = BigInt.asIntN(64, w - BigInt(q) * QUARTER);
  const size = rest < 0 ? -rest : rest;
  if (size === BigInt(0)) return [0, x < 0 ? -q & 3 : q];
  const length = size.toString(2).length;
  // The top 32 bits, rounded half up to 24.
  const top = Number((size << BigInt(64 - length)) >> BigInt(32));
  const m = Math.floor((top + 128) / 256);
  const r = exMul(m * 2 ** (length - 24 - 62), EX_HALF_PI);
  return [x < 0 === rest < 0 ? r : -r, x < 0 ? -q & 3 : q];
}

function sinCore(r: number): number {
  const z = exMul(r, r);
  return exAdd(r, exMul(exMul(r, z), poly(z, EX_SIN)));
}

function cosCore(r: number): number {
  const z = exMul(r, r);
  return exAdd(exSub(1, exMul(0.5, z)), exMul(exMul(z, z), poly(z, EX_COS)));
}

/** Zero for an angle of 2²⁶ or more, whose f32 neighbors are more than a turn apart. */
export function exSin(x: number): number {
  const [r, q] = turn(x);
  const s = q & 1 ? cosCore(r) : sinCore(r);
  return q & 2 ? exSub(0, s) : exFlush(s);
}

export function exCos(x: number): number {
  const [r, q] = turn(x);
  const s = q & 1 ? sinCore(r) : cosCore(r);
  return (q + 1) & 2 ? exSub(0, s) : exFlush(s);
}

export function exTan(x: number): number {
  const [r, q] = turn(x);
  const z = exMul(r, r);
  const t = exAdd(r, exMul(exMul(r, z), poly(z, EX_TAN)));
  return q & 1 ? exDiv(-1, t) : t;
}

/** The arcsine of a in [0, ½], or of √((1 − a) / 2) for a in (½, 1]. */
function asinCore(a: number): number {
  const large = a > 0.5;
  const z = large ? exMul(0.5, exSub(1, a)) : exMul(a, a);
  const s = large ? exSqrt(z) : a;
  return exAdd(s, exMul(exMul(s, z), poly(z, EX_ASIN)));
}

/** Arguments beyond ±1 count as ±1. */
export function exAsin(x: number): number {
  const a = Math.min(Math.abs(x), 1);
  const p = asinCore(a);
  const r = a > 0.5 ? exSub(EX_HALF_PI, exMul(2, p)) : p;
  return x < 0 ? exSub(0, r) : exFlush(r);
}

export function exAcos(x: number): number {
  const a = Math.min(Math.abs(x), 1);
  const p = asinCore(a);
  if (a > 0.5) return x < 0 ? exSub(EX_PI, exMul(2, p)) : exMul(2, p);
  return x < 0 ? exAdd(EX_HALF_PI, p) : exSub(EX_HALF_PI, p);
}

/**
 * The angle of (x, y) in [−π, π]: 0 at the origin, +π for y = 0 and x < 0 whatever the zero's
 * sign. |x| + |y| has to be finite.
 */
export function exAtan2(y: number, x: number): number {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const lo = Math.min(ax, ay);
  const hi = Math.max(ax, ay);
  const mid = lo > exMul(EX_TAN_PI_8, hi);
  const t = mid ? exDiv(exSub(lo, hi), exAdd(lo, hi)) : exDiv(lo, hi);
  const z = exMul(t, t);
  const s = exAdd(t, exMul(exMul(t, z), poly(z, EX_ATAN)));
  const a = mid ? exAdd(EX_QUARTER_PI, s) : s;
  const b = ay > ax ? exSub(EX_HALF_PI, a) : a;
  const c = x < 0 ? exSub(EX_PI, b) : b;
  return y < 0 ? exSub(0, c) : exFlush(c);
}

export const exAtan = (x: number): number => exAtan2(x, 1);

/** x − floor(x): 1 for a negative x too small to be told from 0, as in WGSL. */
export const exFract = (x: number): number => exSub(x, Math.floor(x));

/** a·(1 − t) + b·t. */
export const exMix = (a: number, b: number, t: number): number =>
  exAdd(exMul(a, exSub(1, t)), exMul(b, t));

/** Also for lo > hi, which falls from 1 to 0. For lo = hi it is a step: 0 up to there, 1 past it. */
export function exSmoothstep(lo: number, hi: number, x: number): number {
  const t = clamp(exDiv(exSub(x, lo), exSub(hi, lo)), 0, 1);
  return exMul(exMul(t, t), exSub(3, exMul(2, t)));
}

/** The smoothstep from lo to lo + 1 / k. */
export function exRamp(lo: number, k: number, x: number): number {
  const t = clamp(exMul(exSub(x, lo), k), 0, 1);
  return exMul(exMul(t, t), exSub(3, exMul(2, t)));
}

type Vector = readonly number[];

/** The products summed from the first component on. */
export function exDot(a: Vector, b: Vector): number {
  let sum = exMul(a[0]!, b[0]!);
  for (let k = 1; k < a.length; k++) sum = exAdd(sum, exMul(a[k]!, b[k]!));
  return sum;
}

export const exLength = (v: Vector): number =>
  v.length === 1 ? exFlush(Math.abs(v[0]!)) : exSqrt(exDot(v, v));

export const exDistance = (a: Vector, b: Vector): number =>
  exLength(a.map((x, k) => exSub(x, b[k]!)));

/** v·(1 / length): one division; the zero vector stays zero. */
export function exNormalize(v: Vector): number[] {
  const s = exDiv(1, exLength(v));
  return v.map((x) => exMul(x, s));
}

export function exCross(a: Vector, b: Vector): number[] {
  return [0, 1, 2].map((k) => {
    const i = (k + 1) % 3;
    const j = (k + 2) % 3;
    return exSub(exMul(a[i]!, b[j]!), exMul(a[j]!, b[i]!));
  });
}

export const exUnpack4x8unorm = (bits: number): number[] =>
  [0, 8, 16, 24].map((s) => exDiv((bits >>> s) & 0xff, 255));

export const exPack4x8unorm = (v: Vector): number =>
  v.reduce(
    (bits, x, k) => (bits | (Math.floor(exAdd(0.5, exMul(255, clamp(x, 0, 1)))) << (8 * k))) >>> 0,
    0,
  );

/** Two halves; the largest exponent, infinity and NaN in IEEE, counts as one more binade. */
export const exUnpack2x16float = (bits: number): number[] =>
  [bits & 0xffff, bits >>> 16].map((h) => {
    const e = (h >>> 10) & 31;
    const m = h & 1023;
    const size = e === 0 ? m * 2 ** -24 : (1024 + m) * 2 ** (e - 25);
    return exFlush(h & 0x8000 ? -size : size);
  });

/** One argument or result: its components, a `u32` as one whole number. */
export type ExactValue = readonly number[];
type Mirror = (a: ExactValue, b: ExactValue, c: ExactValue) => number[];

const each =
  (fn: (a: number, b: number, c: number) => number): Mirror =>
  (a, b, c) =>
    a.map((x, k) => fn(x, b[k]!, c[k]!));

const MIRRORS: Readonly<Record<string, Mirror>> = {
  exFlush: each(exFlush),
  exAdd: each(exAdd),
  exSub: each(exSub),
  exMul: each(exMul),
  exDiv: each(exDiv),
  exSqrt: each(exSqrt),
  exInverseSqrt: each(exInverseSqrt),
  exExp: each(exExp),
  exExp2: each(exExp2),
  exLog: each(exLog),
  exLog2: each(exLog2),
  exPow: each(exPow),
  exSin: each(exSin),
  exCos: each(exCos),
  exTan: each(exTan),
  exAsin: each(exAsin),
  exAcos: each(exAcos),
  exAtan: each(exAtan),
  exAtan2: each(exAtan2),
  exFract: each(exFract),
  exMix: each(exMix),
  exSmoothstep: each(exSmoothstep),
  exRamp: each(exRamp),
  exDot: (a, b) => [exDot(a, b)],
  exLength: (v) => [exLength(v)],
  exDistance: (a, b) => [exDistance(a, b)],
  exNormalize,
  exCross,
  exUnpack4x8unorm: (u) => exUnpack4x8unorm(u[0]!),
  exPack4x8unorm: (v) => [exPack4x8unorm(v)],
  exUnpack2x16float: (u) => exUnpack2x16float(u[0]!),
};

/**
 * What a function of the WGSL library returns for these arguments, by its name there (`exAdd3`,
 * `exAtanV2`).
 */
export function exactMirror(name: string, ...args: ExactValue[]): number[] {
  const fn = MIRRORS[name] ?? MIRRORS[name.replace(/V?[234]$/, '')];
  if (!fn) throw new Error(`No exact function ${name}`);
  return fn(args[0]!, args[1] ?? [], args[2] ?? []);
}
