/**
 * f32 arithmetic in WGSL that gives the same bits on every GPU (D-1010).
 *
 * A shader compiler may fuse a·b + c, reorder a sum and approximate a quotient, a root, an
 * exponential or a tangent as it likes, so a kernel's f32 results differ from one GPU, driver and
 * browser to the next. The functions here leave it no choice. They come in two modes, equal bit
 * for bit on zeros and normal numbers:
 *
 *  - `guarded` uses the hardware's + - * and sends every result through an integer XOR with
 *    `exactZero`, a uniform that holds zeros, which no compiler can know. Nothing on the far side
 *    of it can be merged with the operation. It relies on one thing: that a lone + - or * rounds
 *    to nearest, ties to even. `probeExact` checks that.
 *  - `integer` does + - * in `u32` arithmetic, whose results WGSL fixes. For a GPU that fails the
 *    probe.
 *
 * Quotients and roots are the correctly rounded ones in both modes. `guarded` takes the
 * hardware's approximation as a guess and corrects it with the exact remainder of the mantissas:
 * the remainder is small, so its low 32 bits are all of it. The result is the same for every guess
 * within 64 units in the last place. `integer` divides in base 256 and takes the root digit by
 * digit. All other functions are built from these five, comparisons, floor, abs, min, max and
 * integer operations, so one text serves both modes and `exactF32.ts` computes the same on the CPU.
 * That file also states the arithmetic's rules (tiny results are +0) and each function's value at
 * the edges.
 *
 * Quotients and roots cost several times a product. `exRamp(lo, k, x)` is the smoothstep whose
 * inverse distance of the edges, k = 1 / (hi - lo), is known beforehand; the rewriter calls it for
 * constant edges. It is within a rounding or two of `exSmoothstep`.
 *
 * A module that includes the library declares `var<uniform> exactZero: vec4u`; every function
 * of the library reads it.
 *
 * Names: `exAdd` for f32, `exAdd2` to `exAdd4` for vectors, all arguments of one width. `exAtan2`,
 * `exExp2` and `exLog2` are WGSL's atan2, exp2 and log2 on f32, so the arctangent, exponential and
 * logarithm of a vec2f are `exAtanV2`, `exExpV2` and `exLogV2`.
 */
import {
  EX_ASIN,
  EX_ATAN,
  EX_COS,
  EX_EXP,
  EX_HALF_PI,
  EX_LEAST,
  EX_LN2,
  EX_LN2_HI,
  EX_LN2_LO,
  EX_LOG,
  EX_LOG2E,
  EX_PI,
  EX_QUARTER_PI,
  EX_SIN,
  EX_SQRT_HALF_BITS,
  EX_TAN,
  EX_TAN_PI_8,
  EX_TURN_MOST,
  EX_TWO_OVER_PI,
  F32_MOST,
  f32Bits,
} from './exactF32';

export type ExactMode = 'guarded' | 'integer';

type Width = 1 | 2 | 3 | 4;
const WIDTHS: readonly Width[] = [1, 2, 3, 4];

/** An f32 literal; the value has to be one. */
function lit(x: number): string {
  if (Math.fround(x) !== x) throw new Error(`${x} is not an f32`);
  const s = String(x);
  return /[.e]/.test(s) ? `${s}f` : `${s}.0f`;
}

/** The types and constants of one width: `t.f` is f32 or vec3f, `t.u('7u')` a constant of it. */
function typesOf(n: Width) {
  const type = (s: 'f' | 'u' | 'i'): string =>
    n === 1 ? { f: 'f32', u: 'u32', i: 'i32' }[s] : `vec${n}${s}`;
  const splat =
    (s: 'f' | 'u' | 'i') =>
    (c: string): string =>
      n === 1 ? c : `${type(s)}(${c})`;
  return {
    n: n === 1 ? '' : String(n),
    f: type('f'),
    u: type('u'),
    i: type('i'),
    U: splat('u'),
    I: splat('i'),
    F: splat('f'),
    zero: `exactZero${{ 1: '.x', 2: '.xy', 3: '.xyz', 4: '' }[n]}`,
  };
}

type Source = string | Readonly<Record<ExactMode, string>>;

/** Every function by name, after those it calls. */
const LIBRARY = new Map<string, Source>();

/** Bits to f32 past the compiler: `exG` as they are, `exK` with what is under `EX_LEAST` as +0. */
function guard(n: Width): void {
  const t = typesOf(n);
  const least = `0x${f32Bits(EX_LEAST).toString(16).padStart(8, '0')}u`;
  LIBRARY.set(
    `exG${t.n}`,
    `fn exG${t.n}(bits: ${t.u}) -> ${t.f} { return bitcast<${t.f}>(bits ^ ${t.zero}); }`,
  );
  LIBRARY.set(
    `exK${t.n}`,
    `fn exK${t.n}(bits: ${t.u}) -> ${t.f} {
  let r = bits ^ ${t.zero};
  return bitcast<${t.f}>(select(${t.U('0u')}, r, (r & ${t.U('0x7fffffffu')}) >= ${t.U(least)}));
}`,
  );
  LIBRARY.set(
    `exFlush${t.n}`,
    `fn exFlush${t.n}(x: ${t.f}) -> ${t.f} { return exK${t.n}(bitcast<${t.u}>(x)); }`,
  );
}

function arithmetic(n: Width): void {
  const t = typesOf(n);
  const { U, I } = t;
  const hardware = (name: string, op: string, guard = 'exG'): string =>
    `fn ${name}${t.n}(a: ${t.f}, b: ${t.f}) -> ${t.f} { return ${guard}${t.n}(bitcast<${t.u}>(a ${op} b)); }`;
  LIBRARY.set(`exAdd${t.n}`, {
    guarded: hardware('exAdd', '+'),
    // The larger magnitude first; three bits below the last place, the lowest sticky.
    integer: `fn exAdd${t.n}(a: ${t.f}, b: ${t.f}) -> ${t.f} {
  let ia = bitcast<${t.u}>(a);
  let ib = bitcast<${t.u}>(b);
  let swap = (ia & ${U('0x7fffffffu')}) < (ib & ${U('0x7fffffffu')});
  let x = select(ia, ib, swap);
  let y = select(ib, ia, swap);
  let ex = (x >> ${U('23u')}) & ${U('255u')};
  let ey = (y >> ${U('23u')}) & ${U('255u')};
  let mx = ((x & ${U('0x7fffffu')}) | ${U('0x800000u')}) << ${U('3u')};
  let my = select(${U('0u')}, ((y & ${U('0x7fffffu')}) | ${U('0x800000u')}) << ${U('3u')}, ey != ${U('0u')});
  let far = min(ex - ey, ${U('31u')});
  let lost = (my & ((${U('1u')} << far) - ${U('1u')})) != ${U('0u')};
  let part = (my >> far) | select(${U('0u')}, ${U('1u')}, lost);
  let sum = select(mx + part, mx - part, ((x ^ y) >> ${U('31u')}) != ${U('0u')});
  let up = countLeadingZeros(sum);
  let m = select(sum << ((up - ${U('5u')}) & ${U('31u')}), (sum >> ${U('1u')}) | (sum & ${U('1u')}), up == ${U('4u')});
  let e = bitcast<${t.i}>(ex + ${U('5u')}) - bitcast<${t.i}>(up);
  let r = (m + ${U('3u')} + ((m >> ${U('3u')}) & ${U('1u')})) >> ${U('3u')};
  let size = min((bitcast<${t.u}>(e - ${I('1i')}) << ${U('23u')}) + r, ${U('0x7f800000u')});
  let none = (ex == ${U('0u')}) | (sum == ${U('0u')}) | (e <= ${I('0i')});
  return exG${t.n}(select(size | (x & ${U('0x80000000u')}), ${U('0u')}, none));
}`,
  });
  LIBRARY.set(`exSub${t.n}`, {
    guarded: hardware('exSub', '-'),
    integer: `fn exSub${t.n}(a: ${t.f}, b: ${t.f}) -> ${t.f} {
  return exAdd${t.n}(a, bitcast<${t.f}>(bitcast<${t.u}>(b) ^ ${U('0x80000000u')}));
}`,
  });
  LIBRARY.set(`exMul${t.n}`, {
    guarded: hardware('exMul', '*', 'exK'),
    // The mantissas' 48-bit product from four of 12 by 12 bits, as two halves of 24.
    integer: `fn exMul${t.n}(a: ${t.f}, b: ${t.f}) -> ${t.f} {
  let ia = bitcast<${t.u}>(a);
  let ib = bitcast<${t.u}>(b);
  let ea = (ia >> ${U('23u')}) & ${U('255u')};
  let eb = (ib >> ${U('23u')}) & ${U('255u')};
  let ah = ((ia >> ${U('12u')}) & ${U('0x7ffu')}) | ${U('0x800u')};
  let bh = ((ib >> ${U('12u')}) & ${U('0x7ffu')}) | ${U('0x800u')};
  let al = ia & ${U('0xfffu')};
  let bl = ib & ${U('0xfffu')};
  let mid = ah * bl + al * bh;
  let low = al * bl + ((mid & ${U('0xfffu')}) << ${U('12u')});
  let high = ah * bh + (mid >> ${U('12u')}) + (low >> ${U('24u')});
  let rest = low & ${U('0xffffffu')};
  let full = high >= ${U('0x800000u')};
  let m = select((high << ${U('1u')}) | (rest >> ${U('23u')}), high, full);
  let below = select((rest << ${U('1u')}) & ${U('0xffffffu')}, rest, full);
  let up = select(${U('0u')}, ${U('1u')}, below + (m & ${U('1u')}) > ${U('0x800000u')});
  let e = bitcast<${t.i}>(ea + eb + select(${U('0u')}, ${U('1u')}, full)) - ${I('127i')};
  let size = min((bitcast<${t.u}>(e - ${I('1i')}) << ${U('23u')}) + m + up, ${U('0x7f800000u')});
  let none = (ea == ${U('0u')}) | (eb == ${U('0u')}) | (e <= ${I('0i')});
  return exK${t.n}(select(size | ((ia ^ ib) & ${U('0x80000000u')}), ${U('0u')}, none));
}`,
  });
}

/**
 * What both divisions share: before the mantissas' quotient, and after it. A zero divisor counts as
 * one too small for any quotient to stay in range.
 */
function division(n: Width, quotient: string): string {
  const t = typesOf(n);
  const { U, I } = t;
  return `fn exDiv${t.n}(a: ${t.f}, b: ${t.f}) -> ${t.f} {
  let ia = bitcast<${t.u}>(a);
  let ib = bitcast<${t.u}>(b);
  let ea = (ia >> ${U('23u')}) & ${U('255u')};
  let eb = (ib >> ${U('23u')}) & ${U('255u')};
  let ma = (ia & ${U('0x7fffffu')}) | ${U('0x800000u')};
  let mb = (ib & ${U('0x7fffffu')}) | ${U('0x800000u')};
  let less = select(${U('0u')}, ${U('1u')}, ma < mb);
${quotient}
  let zero = eb == ${U('0u')};
  let e = bitcast<${t.i}>(ea + ${U('127u')} - less) - select(bitcast<${t.i}>(eb), ${I('-512i')}, zero);
  let size = min((bitcast<${t.u}>(e - ${I('1i')}) << ${U('23u')}) + q, ${U('0x7f7fffffu')});
  let most = select(size, ${U('0x7f7fffffu')}, e > ${I('254i')});
  let none = (ea == ${U('0u')}) | (e <= ${I('0i')});
  let sign = (ia ^ select(ib, ${U('0u')}, zero)) & ${U('0x80000000u')};
  return exK${t.n}(select(most | sign, ${U('0u')}, none));
}`;
}

function quotients(n: Width): void {
  const t = typesOf(n);
  const { U, I, F } = t;
  // The integer next to a small x, give or take one, from the low bits of 1.5·2²³ + x: a float's
  // conversion costs more, since WGSL makes it saturate.
  const nearest = (x: string): string =>
    `bitcast<${t.i}>(${x} + ${F('12582912.0f')}) - ${I('0x4b400000i')}`;
  LIBRARY.set(`exDiv${t.n}`, {
    // The nearest integer to ma·2²³⁺ˡᵉˢˢ / mb: the guess's bits, its remainder divided by mb again,
    // and a last step of one, which the exact remainder decides. A tie cannot occur.
    guarded: division(
      n,
      `  let g = ${F('1.0f')} / bitcast<${t.f}>((ib & ${U('0x7fffffu')}) | ${U('0x3f800000u')});
  let q0 = bitcast<${t.u}>(bitcast<${t.f}>((ia & ${U('0x7fffffu')}) + ${U('0x3f800000u')} + (less << ${U('23u')})) * g) - ${U('0x3f000000u')};
  let r0 = bitcast<${t.i}>((ma << (${U('23u')} + less)) - q0 * mb);
  let k = ${nearest(`${t.f}(r0) * (g * ${F(lit(2 ** -23))})`)};
  let r = (r0 - k * bitcast<${t.i}>(mb)) << ${U('1u')};
  let one = select(${I('0i')}, ${I('1i')}, r > bitcast<${t.i}>(mb)) - select(${I('0i')}, ${I('1i')}, -r > bitcast<${t.i}>(mb));
  let q = q0 + bitcast<${t.u}>(k + one);`,
    ),
    integer: division(
      n,
      `  let r1 = ((ma << less) - mb) << ${U('8u')};
  let d1 = r1 / mb;
  let r2 = (r1 - d1 * mb) << ${U('8u')};
  let d2 = r2 / mb;
  let r3 = (r2 - d2 * mb) << ${U('7u')};
  let d3 = r3 / mb;
  let up = select(${U('0u')}, ${U('1u')}, ${U('2u')} * (r3 - d3 * mb) > mb);
  let q = ${U('0x800000u')} + (d1 << ${U('15u')}) + (d2 << ${U('7u')}) + d3 + up;`,
    ),
  });
  // x = m·2ᵉ with e odd in the bits means a mantissa in [1, 2), else in [2, 4). The root s is the
  // nearest integer to √(m·2²³) or √(m·2²⁴), and s² + s lies past the radicand.
  const root = (body: string): string => `fn exSqrt${t.n}(x: ${t.f}) -> ${t.f} {
  let i = bitcast<${t.u}>(x);
  let m = (i & ${U('0x7fffffu')}) | ${U('0x800000u')};
  let odd = (i >> ${U('23u')}) & ${U('1u')};
${body}
  let size = ((((i >> ${U('23u')}) + ${U('125u')}) >> ${U('1u')}) << ${U('23u')}) + s;
  return exG${t.n}(select(${U('0u')}, size, bitcast<${t.i}>(i) >= ${I('0x00800000i')}));
}`;
  LIBRARY.set(`exSqrt${t.n}`, {
    // The guess at 17 bits, corrected by the remainder in units of 2¹⁴, then a step of one.
    guarded: root(
      `  let v = bitcast<${t.f}>((i & ${U('0x7fffffu')}) | (${U('0x40000000u')} - (odd << ${U('23u')})));
  let y = inverseSqrt(v);
  let c = (bitcast<${t.u}>(v * y) - ${U('0x3f000000u')}) >> ${U('7u')};
  let r0 = bitcast<${t.i}>((m << (${U('10u')} - odd)) - c * c);
  let k = ${nearest(`${t.f}(r0) * (y * ${F(lit(2 ** -10))})`)};
  let s0 = bitcast<${t.i}>(c << ${U('7u')}) + k;
  let r = bitcast<${t.i}>(m << (${U('24u')} - odd)) - s0 * s0;
  let one = select(${I('0i')}, ${I('1i')}, r > s0) - select(${I('0i')}, ${I('1i')}, r <= -s0);
  let s = bitcast<${t.u}>(s0 + one);`,
    ),
    integer: root(
      `  var bits = m << (${U('8u')} - odd);
  var r = ${U('0u')};
  var d = ${U('0u')};
  for (var k = 0u; k < 24u; k++) {
    r = (r << ${U('2u')}) | (bits >> ${U('30u')});
    bits <<= ${U('2u')};
    let trial = (d << ${U('2u')}) | ${U('1u')};
    let fits = r >= trial;
    r -= select(${U('0u')}, trial, fits);
    d = (d << ${U('1u')}) | select(${U('0u')}, ${U('1u')}, fits);
  }
  let s = d + select(${U('0u')}, ${U('1u')}, r > d);`,
    ),
  });
  LIBRARY.set(
    `exInverseSqrt${t.n}`,
    `fn exInverseSqrt${t.n}(x: ${t.f}) -> ${t.f} { return exDiv${t.n}(${F('1.0f')}, exSqrt${t.n}(x)); }`,
  );
}

/** c[0] + c[1]·x + … from the highest order down. */
function poly(x: string, c: readonly number[]): string {
  return c
    .slice(0, -1)
    .reduceRight((r, ck) => `exAdd(exMul(${r}, ${x}), ${lit(ck)})`, lit(c[c.length - 1]!));
}

/** The functions of one f32; a vector takes them component by component. */
function scalars(): void {
  const add = (name: string, src: string): void => void LIBRARY.set(name, src.trim());
  const most = lit(F32_MOST);
  add(
    'exExpCore',
    `
fn exExpCore(r: f32) -> f32 {
  return exAdd(1.0f, exAdd(r, exMul(exMul(r, r), ${poly('r', EX_EXP)})));
}`,
  );
  add(
    'exScale',
    `
fn exScale(p: f32, n: i32) -> f32 {
  let bits = bitcast<u32>(p);
  let e = i32(bits >> 23u) + n;
  let size = select(bits + (bitcast<u32>(n) << 23u), 0x7f7fffffu, e >= 255i);
  return exK(select(size, 0u, e <= 0i));
}`,
  );
  add(
    'exExp',
    `
fn exExp(v: f32) -> f32 {
  let x = min(max(v, -104.0f), 89.0f);
  let n = floor(exAdd(exMul(x, ${lit(EX_LOG2E)}), 0.5f));
  return exScale(exExpCore(exSub(exSub(x, exMul(n, ${lit(EX_LN2_HI)})), exMul(n, ${lit(EX_LN2_LO)}))), i32(n));
}`,
  );
  add(
    'exExp2',
    `
fn exExp2(v: f32) -> f32 {
  let x = min(max(v, -150.0f), 129.0f);
  let n = floor(exAdd(x, 0.5f));
  return exScale(exExpCore(exMul(exSub(x, n), ${lit(EX_LN2)})), i32(n));
}`,
  );
  // x = 2ᵉ·m with m in [√½, √2): e and ln m.
  add(
    'exLogParts',
    `
fn exLogParts(x: f32) -> vec2f {
  let i = bitcast<u32>(x) + ${0x3f800000 - EX_SQRT_HALF_BITS}u;
  let t = exSub(bitcast<f32>((i & 0x7fffffu) + ${EX_SQRT_HALF_BITS}u), 1.0f);
  let z = exMul(t, t);
  let tail = exSub(exMul(exMul(z, t), ${poly('t', EX_LOG)}), exMul(0.5f, z));
  return vec2f(f32(i32(i >> 23u) - 127i), exAdd(t, tail));
}`,
  );
  add(
    'exLog',
    `
fn exLog(x: f32) -> f32 {
  let p = exLogParts(x);
  let r = exAdd(exMul(p.x, ${lit(EX_LN2_HI)}), exAdd(p.y, exMul(p.x, ${lit(EX_LN2_LO)})));
  return select(-${most}, r, x > 0.0f);
}`,
  );
  add(
    'exLog2',
    `
fn exLog2(x: f32) -> f32 {
  let p = exLogParts(x);
  return select(-${most}, exAdd(p.x, exMul(p.y, ${lit(EX_LOG2E)})), x > 0.0f);
}`,
  );
  add(
    'exPow',
    `
fn exPow(x: f32, y: f32) -> f32 {
  if (!(x > 0.0f)) { return select(select(1.0f, ${most}, y < 0.0f), 0.0f, y > 0.0f); }
  if (y == 1.0f) { return x; }
  let p = exLogParts(x);
  let c = exMul(y, p.y);
  let total = exAdd(exMul(y, p.x), exMul(c, ${lit(EX_LOG2E)}));
  let n = floor(exAdd(min(max(total, -200.0f), 200.0f), 0.5f));
  if (n < -127.0f) { return 0.0f; }
  if (n > 128.0f) { return ${most}; }
  let yh = bitcast<f32>(bitcast<u32>(y) & 0xfffff000u);
  let part = exAdd(exSub(exMul(yh, p.x), n), exMul(exSub(y, yh), p.x));
  return exScale(exExpCore(exAdd(exMul(part, ${lit(EX_LN2)}), c)), i32(n));
}`,
  );
  add(
    'exMulHigh',
    `
fn exMulHigh(a: u32, b: u32) -> u32 {
  let al = a & 0xffffu;
  let ah = a >> 16u;
  let bl = b & 0xffffu;
  let bh = b >> 16u;
  let lh = al * bh;
  let hl = ah * bl;
  let mid = ((al * bl) >> 16u) + (lh & 0xffffu) + (hl & 0xffffu);
  return ah * bh + (lh >> 16u) + (hl >> 16u) + (mid >> 16u);
}`,
  );
  // x = q·π/2 + r: r, and q modulo 4. The mantissa's 88-bit product with 2/π, shifted by the
  // exponent, holds two bits of quarter turns over 62 of fraction.
  add(
    'exTurn',
    `
fn exTurn(x: f32) -> vec2f {
  let a = abs(x);
  if (a <= ${lit(EX_QUARTER_PI)}) { return vec2f(x, 0.0f); }
  if (a >= ${lit(EX_TURN_MOST)}) { return vec2f(0.0f, 0.0f); }
  let i = bitcast<u32>(a);
  let m = (i & 0x7fffffu) | 0x800000u;
  let l = (i >> 23u) - 126u;
  let p0 = m * ${EX_TWO_OVER_PI[1]}u;
  let p1 = m * ${EX_TWO_OVER_PI[0]}u + exMulHigh(m, ${EX_TWO_OVER_PI[1]}u);
  let p2 = exMulHigh(m, ${EX_TWO_OVER_PI[0]}u) + select(0u, 1u, p1 < m * ${EX_TWO_OVER_PI[0]}u);
  let q0 = p0 << l;
  let q1 = (p1 << l) | ((p0 >> 1u) >> (31u - l));
  let q2 = (p2 << l) | ((p1 >> 1u) >> (31u - l));
  let w1 = (q2 << 6u) | (q1 >> 26u);
  let w0 = (q1 << 6u) | (q0 >> 26u);
  let q = (w1 + 0x20000000u) >> 30u;
  let f1 = w1 - (q << 30u);
  let minus = (f1 >> 31u) != 0u;
  let r0 = select(w0, ~w0 + 1u, minus);
  let r1 = select(f1, ~f1 + select(0u, 1u, w0 == 0u), minus);
  let lz = select(countLeadingZeros(r1), 32u + countLeadingZeros(r0), r1 == 0u);
  let n = lz & 31u;
  let top = select((r1 << n) | ((r0 >> 1u) >> (31u - n)), r0 << n, r1 == 0u);
  let size = exG(select(((127u - lz) << 23u) + ((top + 128u) >> 8u), 0u, (r0 | r1) == 0u));
  let r = exMul(size, ${lit(EX_HALF_PI)});
  let back = x < 0.0f;
  return vec2f(select(r, -r, minus != back), f32(select(q, (4u - q) & 3u, back)));
}`,
  );
  add(
    'exSinCore',
    `
fn exSinCore(r: f32) -> f32 {
  let z = exMul(r, r);
  return exAdd(r, exMul(exMul(r, z), ${poly('z', EX_SIN)}));
}`,
  );
  add(
    'exCosCore',
    `
fn exCosCore(r: f32) -> f32 {
  let z = exMul(r, r);
  return exAdd(exSub(1.0f, exMul(0.5f, z)), exMul(exMul(z, z), ${poly('z', EX_COS)}));
}`,
  );
  // The sine of r + q·π/2; the cosine is a quarter turn on.
  add(
    'exSinTurn',
    `
fn exSinTurn(r: f32, q: u32) -> f32 {
  if ((q & 1u) != 0u) {
    let c = exCosCore(r);
    return exFlush(select(c, -c, (q & 2u) != 0u));
  }
  let s = exSinCore(r);
  return exFlush(select(s, -s, (q & 2u) != 0u));
}`,
  );
  add(
    'exSin',
    `
fn exSin(x: f32) -> f32 {
  let t = exTurn(x);
  return exSinTurn(t.x, u32(t.y));
}`,
  );
  add(
    'exCos',
    `
fn exCos(x: f32) -> f32 {
  let t = exTurn(x);
  return exSinTurn(t.x, u32(t.y) + 1u);
}`,
  );
  add(
    'exTan',
    `
fn exTan(x: f32) -> f32 {
  let p = exTurn(x);
  let z = exMul(p.x, p.x);
  let t = exAdd(p.x, exMul(exMul(p.x, z), ${poly('z', EX_TAN)}));
  if ((u32(p.y) & 1u) != 0u) { return exDiv(-1.0f, t); }
  return t;
}`,
  );
  // The arcsine of a in [0, ½], or of √((1 − a) / 2) for a in (½, 1].
  add(
    'exAsinCore',
    `
fn exAsinCore(a: f32) -> f32 {
  let large = a > 0.5f;
  let z = select(exMul(a, a), exMul(0.5f, exSub(1.0f, a)), large);
  let s = select(a, exSqrt(z), large);
  return exAdd(s, exMul(exMul(s, z), ${poly('z', EX_ASIN)}));
}`,
  );
  add(
    'exAsin',
    `
fn exAsin(x: f32) -> f32 {
  let a = min(abs(x), 1.0f);
  let p = exAsinCore(a);
  let r = select(p, exSub(${lit(EX_HALF_PI)}, exMul(2.0f, p)), a > 0.5f);
  return exFlush(select(r, -r, x < 0.0f));
}`,
  );
  add(
    'exAcos',
    `
fn exAcos(x: f32) -> f32 {
  let a = min(abs(x), 1.0f);
  let p = exAsinCore(a);
  if (a > 0.5f) {
    let r = exMul(2.0f, p);
    return select(r, exSub(${lit(EX_PI)}, r), x < 0.0f);
  }
  return exAdd(${lit(EX_HALF_PI)}, select(-p, p, x < 0.0f));
}`,
  );
  add(
    'exAtan2',
    `
fn exAtan2(y: f32, x: f32) -> f32 {
  let ax = abs(x);
  let ay = abs(y);
  let lo = min(ax, ay);
  let hi = max(ax, ay);
  let mid = lo > exMul(${lit(EX_TAN_PI_8)}, hi);
  let t = exDiv(select(lo, exSub(lo, hi), mid), select(hi, exAdd(lo, hi), mid));
  let z = exMul(t, t);
  let s = exAdd(t, exMul(exMul(t, z), ${poly('z', EX_ATAN)}));
  let a = select(s, exAdd(${lit(EX_QUARTER_PI)}, s), mid);
  let b = select(a, exSub(${lit(EX_HALF_PI)}, a), ay > ax);
  let c = select(b, exSub(${lit(EX_PI)}, b), x < 0.0f);
  return exFlush(select(c, -c, y < 0.0f));
}`,
  );
  add('exAtan', 'fn exAtan(x: f32) -> f32 { return exAtan2(x, 1.0f); }');

  const parts: Readonly<Record<string, readonly string[]>> = {
    exExp: ['x'],
    exExp2: ['x'],
    exLog: ['x'],
    exLog2: ['x'],
    exPow: ['x', 'y'],
    exSin: ['x'],
    exCos: ['x'],
    exTan: ['x'],
    exAsin: ['x'],
    exAcos: ['x'],
    exAtan: ['x'],
    exAtan2: ['y', 'x'],
  };
  for (const [fn, params] of Object.entries(parts))
    for (const n of WIDTHS.slice(1)) {
      // exAtan2, exExp2 and exLog2 are taken.
      const name = LIBRARY.has(`${fn}${n}`) ? `${fn}V${n}` : `${fn}${n}`;
      const calls = [...'xyzw']
        .slice(0, n)
        .map((c) => `${fn}(${params.map((p) => `${p}.${c}`).join(', ')})`);
      add(
        name,
        `fn ${name}(${params.map((p) => `${p}: vec${n}f`).join(', ')}) -> vec${n}f {
  return vec${n}f(${calls.join(', ')});
}`,
      );
    }
}

function blends(n: Width): void {
  const t = typesOf(n);
  const { F } = t;
  LIBRARY.set(
    `exFract${t.n}`,
    `fn exFract${t.n}(x: ${t.f}) -> ${t.f} { return exSub${t.n}(x, floor(x)); }`,
  );
  LIBRARY.set(
    `exMix${t.n}`,
    `fn exMix${t.n}(a: ${t.f}, b: ${t.f}, t: ${t.f}) -> ${t.f} {
  return exAdd${t.n}(exMul${t.n}(a, exSub${t.n}(${F('1.0f')}, t)), exMul${t.n}(b, t));
}`,
  );
  LIBRARY.set(
    `exSmoothstep${t.n}`,
    `fn exSmoothstep${t.n}(lo: ${t.f}, hi: ${t.f}, x: ${t.f}) -> ${t.f} {
  let t = min(max(exDiv${t.n}(exSub${t.n}(x, lo), exSub${t.n}(hi, lo)), ${F('0.0f')}), ${F('1.0f')});
  return exMul${t.n}(exMul${t.n}(t, t), exSub${t.n}(${F('3.0f')}, exMul${t.n}(${F('2.0f')}, t)));
}`,
  );
}

function ramps(n: Width): void {
  const t = typesOf(n);
  const { F } = t;
  LIBRARY.set(
    `exRamp${t.n}`,
    `fn exRamp${t.n}(lo: ${t.f}, k: ${t.f}, x: ${t.f}) -> ${t.f} {
  let t = min(max(exMul${t.n}(exSub${t.n}(x, lo), k), ${F('0.0f')}), ${F('1.0f')});
  return exMul${t.n}(exMul${t.n}(t, t), exSub${t.n}(${F('3.0f')}, exMul${t.n}(${F('2.0f')}, t)));
}`,
  );
}

function vectors(n: Width): void {
  const t = typesOf(n);
  if (n === 1) {
    LIBRARY.set('exLength', 'fn exLength(v: f32) -> f32 { return exFlush(abs(v)); }');
  } else {
    const sum = [...'yzw'].slice(0, n - 1).reduce((s, c) => `exAdd(${s}, p.${c})`, 'p.x');
    LIBRARY.set(
      `exDot${n}`,
      `fn exDot${n}(a: ${t.f}, b: ${t.f}) -> f32 {
  let p = exMul${n}(a, b);
  return ${sum};
}`,
    );
    LIBRARY.set(
      `exLength${n}`,
      `fn exLength${n}(v: ${t.f}) -> f32 { return exSqrt(exDot${n}(v, v)); }`,
    );
    LIBRARY.set(
      `exNormalize${n}`,
      `fn exNormalize${n}(v: ${t.f}) -> ${t.f} {
  return exMul${n}(v, ${t.f}(exDiv(1.0f, exLength${n}(v))));
}`,
    );
  }
  LIBRARY.set(
    `exDistance${t.n}`,
    `fn exDistance${t.n}(a: ${t.f}, b: ${t.f}) -> f32 { return exLength${t.n}(exSub${t.n}(a, b)); }`,
  );
}

function packing(): void {
  LIBRARY.set(
    'exCross',
    `fn exCross(a: vec3f, b: vec3f) -> vec3f {
  return exSub3(exMul3(a.yzx, b.zxy), exMul3(a.zxy, b.yzx));
}`,
  );
  LIBRARY.set(
    'exUnpack4x8unorm',
    `fn exUnpack4x8unorm(bits: u32) -> vec4f {
  return exDiv4(vec4f((vec4u(bits) >> vec4u(0u, 8u, 16u, 24u)) & vec4u(255u)), vec4f(255.0f));
}`,
  );
  LIBRARY.set(
    'exPack4x8unorm',
    `fn exPack4x8unorm(v: vec4f) -> u32 {
  let x = exMul4(vec4f(255.0f), min(max(v, vec4f(0.0f)), vec4f(1.0f)));
  let b = vec4u(floor(exAdd4(vec4f(0.5f), x)));
  return b.x | (b.y << 8u) | (b.z << 16u) | (b.w << 24u);
}`,
  );
  // A subnormal half is a normal f32; the largest exponent counts as one more binade.
  LIBRARY.set(
    'exUnpack2x16float',
    `fn exUnpack2x16float(bits: u32) -> vec2f {
  let h = vec2u(bits & 0xffffu, bits >> 16u);
  let m = h & vec2u(0x7fffu);
  let up = countLeadingZeros(m) - vec2u(8u);
  let small = select(((vec2u(125u) - up) << vec2u(23u)) + (m << (up & vec2u(31u))), vec2u(0u), m == vec2u(0u));
  let size = select((m << vec2u(13u)) + vec2u(0x38000000u), small, m < vec2u(0x400u));
  return exK2(size | ((h & vec2u(0x8000u)) << vec2u(16u)));
}`,
  );
}

for (const n of WIDTHS) guard(n);
for (const n of WIDTHS) arithmetic(n);
for (const n of WIDTHS) quotients(n);
scalars();
for (const n of WIDTHS) blends(n);
for (const n of WIDTHS) ramps(n);
for (const n of WIDTHS) vectors(n);
packing();

const INNER = /^ex([GK]\d?|ExpCore|Scale|LogParts|MulHigh|Turn|SinCore|CosCore|SinTurn|AsinCore)$/;

/** The names a kernel may call, in the library's order. */
export const EXACT_NAMES: readonly string[] = [...LIBRARY.keys()].filter((k) => !INNER.test(k));

/**
 * The WGSL of the named functions and of all they call, each once and always in the same order.
 * The module declares `var<uniform> exactZero: vec4u` itself, bound to 16 bytes of zeros.
 */
export function exactLibrary(uses: readonly string[], mode: ExactMode): string {
  const taken = new Set<string>();
  const source = (name: string): string => {
    const s = LIBRARY.get(name);
    if (s === undefined) throw new Error(`No exact function ${name}`);
    return typeof s === 'string' ? s : s[mode];
  };
  const take = (name: string): void => {
    if (taken.has(name)) return;
    taken.add(name);
    for (const m of source(name).matchAll(/\bex[A-Z]\w*/g)) take(m[0]);
  };
  uses.forEach(take);
  return [...LIBRARY.keys()]
    .filter((name) => taken.has(name))
    .map((name) => `${source(name)}\n`)
    .join('\n');
}
