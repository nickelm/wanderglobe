/*
 * The generator's own transcendental functions, bit for bit the same in every engine (D-1010).
 *
 * ECMAScript leaves the last bits of `Math.sin`, `Math.exp`, `Math.pow` and their kind to the engine,
 * and V8, JavaScriptCore and SpiderMonkey round them differently. Only + - * / and `Math.sqrt` are
 * exact everywhere. These functions use nothing else, besides comparisons, integer operations and
 * views on a number's bits, so a seed gives the same world in every browser.
 *
 * They are ports of fdlibm 5.3 and of the later forms of `log2` and `cbrt` in FreeBSD's msun, the
 * same algorithms V8 has in Node 22, whose results they give to the bit; `hypot` follows V8 alone, and
 * `pow` has V8's one departure from Sun's formula. The reasoning behind each is in fdlibm's sources
 * (https://www.netlib.org/fdlibm/); the names of the coefficients are Sun's. Two things differ from
 * the C and never change a result: a number is scaled by a power of two with a table and a
 * multiplication where the C adds to the exponent bits, and flags are not raised.
 *
 * ====================================================
 * Copyright (C) 1993, 2004 by Sun Microsystems, Inc. All rights reserved.
 *
 * Developed at SunSoft, a Sun Microsystems, Inc. business.
 * Permission to use, copy, modify, and distribute this
 * software is freely granted, provided that this notice
 * is preserved.
 * ====================================================
 *
 * Tests: tests/exact.test.ts holds a hash of each function's results, the same in Node, Chromium,
 * JavaScriptCore and SpiderMonkey. A change to a formula here changes the generated worlds.
 */

/** One number and its two 32-bit words, the low word first: every platform with a browser is little-endian. */
const num = new Float64Array(1);
const word = new Int32Array(num.buffer);

/** The remainder of the last `remPio2`, its rounded value and its tail. */
const rem = new Float64Array(2);

/** 2^k at index k + 1074, for k from -1074 to 1023. */
const pow2 = /* @__PURE__ */ powersOfTwo();

function powersOfTwo(): Float64Array {
  const table = new Float64Array(2098);
  let p = 1;
  for (let k = 0; k <= 1023; k++, p *= 2) table[1074 + k] = p;
  p = 1;
  for (let k = 0; k <= 1074; k++, p /= 2) table[1074 - k] = p;
  return table;
}

/** The sign, the exponent and the first 20 bits of the fraction. */
function high(x: number): number {
  num[0] = x;
  return word[1]!;
}

/** The number with the low 32 bits of its fraction cut off. */
function cut(x: number): number {
  num[0] = x;
  word[0] = 0;
  return num[0]!;
}

// ---------------------------------------------------------------------------------------------
// Sine, cosine, tangent
// ---------------------------------------------------------------------------------------------

/** The least number whose high word is above that of pi/4 and 2^20 pi/2. */
const PIO4_END = 0.7853984832763672;
const MEDIUM_END = 1647100;

const INVPIO2 = 6.36619772367581382433e-1;
/** pi/2 in three parts of 33 bits, and what each leaves. */
const PIO2_1 = 1.57079632673412561417;
const PIO2_1T = 6.07710050650619224932e-11;
const PIO2_2 = 6.0771005063039659766e-11;
const PIO2_2T = 2.02226624879595063154e-21;
const PIO2_3 = 2.0222662487111664558e-21;
const PIO2_3T = 8.47842766036889956997e-32;

/** The high words of n pi/2 for n from 1 to 32. */
// prettier-ignore
const NPIO2_HIGH = new Int32Array([
  0x3ff921fb, 0x400921fb, 0x4012d97c, 0x401921fb, 0x401f6a7a, 0x4022d97c, 0x4025fdbb, 0x402921fb,
  0x402c463a, 0x402f6a7a, 0x4031475c, 0x4032d97c, 0x40346b9c, 0x4035fdbb, 0x40378fdb, 0x403921fb,
  0x403ab41b, 0x403c463a, 0x403dd85a, 0x403f6a7a, 0x40407e4c, 0x4041475c, 0x4042106c, 0x4042d97c,
  0x4043a28c, 0x40446b9c, 0x404534ac, 0x4045fdbb, 0x4046c6cb, 0x40478fdb, 0x404858eb, 0x404921fb,
]);

/** 2/pi after the binary point, 24 bits each. */
// prettier-ignore
const TWO_OVER_PI = new Int32Array([
  0xa2f983, 0x6e4e44, 0x1529fc, 0x2757d1, 0xf534dd, 0xc0db62, 0x95993c, 0x439041, 0xfe5163, 0xabdebb,
  0xc561b7, 0x246e3a, 0x424dd2, 0xe00649, 0x2eea09, 0xd1921c, 0xfe1deb, 0x1cb129, 0xa73ee8, 0x8235f5,
  0x2ebb44, 0x84e99c, 0x7026b4, 0x5f7e41, 0x3991d6, 0x398353, 0x39f49c, 0x845f8b, 0xbdf928, 0x3b1ff8,
  0x97ffde, 0x05980f, 0xef2f11, 0x8b5a0a, 0x6d1f6d, 0x367ecf, 0x27cb09, 0xb74f46, 0x3f669e, 0x5fea2d,
  0x7527ba, 0xc7ebe5, 0xf17b3d, 0x0739f7, 0x8a5292, 0xea6bfb, 0x5fb11f, 0x8d5d08, 0x560330, 0x46fc7b,
  0x6babf0, 0xcfbc20, 0x9af436, 0x1da9e3, 0x91615e, 0xe61b08, 0x659985, 0x5f14a0, 0x68408d, 0xffd880,
  0x4d7327, 0x310606, 0x1556ca, 0x73a8c9, 0x60e27b, 0xc08c6b,
]);

/** pi/2 in parts of 24 bits. */
// prettier-ignore
const PIO2_PARTS = new Float64Array([
  1.57079625129699707031, 7.54978941586159635335e-8, 5.39030252995776476554e-15,
  3.28200341580791294123e-22, 1.27065575308067607349e-29, 1.22933308981111328932e-36,
  2.73370053816464559624e-44, 2.16741683877804819444e-51,
]);

const TWO24 = 16777216;
const TWON24 = 5.9604644775390625e-8;

/** The scratch of `remPio2Large`. */
const xParts = new Float64Array(3);
const iq = new Int32Array(20);
const f = new Float64Array(20);
const fq = new Float64Array(20);
const q = new Float64Array(20);

/** Payne and Hanek's reduction, for a positive finite x above 2^20 pi/2; the quarter turn, 0 to 7. */
function remPio2Large(x: number): number {
  // x = (xParts[0] + xParts[1] 2^-24 + xParts[2] 2^-48) 2^e0
  const e0 = (high(x) >> 20) - 1046;
  let z = x * pow2[1074 - e0]!;
  for (let i = 0; i < 2; i++) {
    xParts[i] = z | 0;
    z = (z - xParts[i]!) * TWO24;
  }
  xParts[2] = z;
  let jx = 2;
  while (xParts[jx] === 0) jx--;

  const jk = 4;
  const jv = Math.max(0, ((e0 - 3) / 24) | 0);
  let q0 = e0 - 24 * (jv + 1);
  for (let i = 0, j = jv - jx; i <= jx + jk; i++, j++) f[i] = j < 0 ? 0 : TWO_OVER_PI[j]!;
  let fw: number;
  for (let i = 0; i <= jk; i++) {
    fw = 0;
    for (let j = 0; j <= jx; j++) fw += xParts[j]! * f[jx + i - j]!;
    q[i] = fw;
  }

  let jz = jk;
  let n: number;
  let ih: number;
  for (;;) {
    // q[] into iq[], backwards
    z = q[jz]!;
    for (let i = 0, j = jz; j > 0; i++, j--) {
      fw = (TWON24 * z) | 0;
      iq[i] = (z - TWO24 * fw) | 0;
      z = q[j - 1]! + fw;
    }
    z *= pow2[1074 + q0]!;
    z -= 8 * Math.floor(z * 0.125);
    n = z | 0;
    z -= n;
    ih = 0;
    if (q0 > 0) {
      const i = iq[jz - 1]! >> (24 - q0);
      n += i;
      iq[jz - 1]! -= i << (24 - q0);
      ih = iq[jz - 1]! >> (23 - q0);
    } else if (q0 === 0) ih = iq[jz - 1]! >> 23;
    else if (z >= 0.5) ih = 2;

    if (ih > 0) {
      // the fraction is above 1/2: take 1 less it
      n += 1;
      let carry = 0;
      for (let i = 0; i < jz; i++) {
        const j = iq[i]!;
        if (carry === 0) {
          if (j !== 0) {
            carry = 1;
            iq[i] = 0x1000000 - j;
          }
        } else iq[i] = 0xffffff - j;
      }
      if (q0 === 1) iq[jz - 1]! &= 0x7fffff;
      else if (q0 === 2) iq[jz - 1]! &= 0x3fffff;
      if (ih === 2) {
        z = 1 - z;
        if (carry !== 0) z -= pow2[1074 + q0]!;
      }
    }

    if (z !== 0) break;
    let left = 0;
    for (let i = jz - 1; i >= jk; i--) left |= iq[i]!;
    if (left !== 0) break;
    // all the bits so far cancelled: take more terms of 2/pi
    let k = 1;
    while (iq[jk - k] === 0) k++;
    for (let i = jz + 1; i <= jz + k; i++) {
      f[jx + i] = TWO_OVER_PI[jv + i]!;
      fw = 0;
      for (let j = 0; j <= jx; j++) fw += xParts[j]! * f[jx + i - j]!;
      q[i] = fw;
    }
    jz += k;
  }

  if (z === 0) {
    jz -= 1;
    q0 -= 24;
    while (iq[jz] === 0) {
      jz--;
      q0 -= 24;
    }
  } else {
    z *= pow2[1074 - q0]!;
    if (z >= TWO24) {
      fw = (TWON24 * z) | 0;
      iq[jz] = (z - TWO24 * fw) | 0;
      jz += 1;
      q0 += 24;
      iq[jz] = fw | 0;
    } else iq[jz] = z | 0;
  }

  // the bits back to numbers, times pi/2
  fw = pow2[1074 + q0]!;
  for (let i = jz; i >= 0; i--) {
    q[i] = fw * iq[i]!;
    fw *= TWON24;
  }
  for (let i = jz; i >= 0; i--) {
    fw = 0;
    for (let k = 0; k <= jk && k <= jz - i; k++) fw += PIO2_PARTS[k]! * q[i + k]!;
    fq[jz - i] = fw;
  }
  fw = 0;
  for (let i = jz; i >= 0; i--) fw += fq[i]!;
  rem[0] = ih === 0 ? fw : -fw;
  fw = fq[0]! - fw;
  for (let i = 1; i <= jz; i++) fw += fq[i]!;
  rem[1] = ih === 0 ? fw : -fw;
  return n & 7;
}

/**
 * Leaves x less n pi/2, within pi/4, in `rem` and returns n, of which the last two bits count, for
 * an x from pi/4. Sine, cosine and tangent take a negative x by their symmetry.
 */
function remPio2(x: number): number {
  if (x < MEDIUM_END) {
    const n = (x * INVPIO2 + 0.5) | 0;
    if (n < 32 && high(x) !== NPIO2_HIGH[n - 1]) {
      const r = x - n * PIO2_1;
      const w = n * PIO2_1T;
      const r0 = r - w;
      rem[0] = r0;
      rem[1] = r - r0 - w;
      return n;
    }
    return remPio2Near(x, n);
  }
  if (x < Infinity) return remPio2Large(x);
  rem[0] = rem[1] = NaN;
  return 0;
}

/** `remPio2` where x may lie so close to n pi/2 that the first bits cancel: then with more of pi/2. */
function remPio2Near(x: number, n: number): number {
  let r = x - n * PIO2_1;
  let w = n * PIO2_1T;
  let r0 = r - w;
  const e = high(x) >> 20;
  if (e - ((high(r0) >> 20) & 0x7ff) > 16) {
    let t = r;
    w = n * PIO2_2;
    r = t - w;
    w = n * PIO2_2T - (t - r - w);
    r0 = r - w;
    if (e - ((high(r0) >> 20) & 0x7ff) > 49) {
      t = r;
      w = n * PIO2_3;
      r = t - w;
      w = n * PIO2_3T - (t - r - w);
      r0 = r - w;
    }
  }
  rem[0] = r0;
  rem[1] = r - r0 - w;
  return n;
}

const S1 = -1.66666666666666324348e-1;
const S2 = 8.33333333332248946124e-3;
const S3 = -1.98412698298579493134e-4;
const S4 = 2.75573137070700676789e-6;
const S5 = -2.50507602534068634195e-8;
const S6 = 1.58969099521155010221e-10;

/** The sine of x + y within pi/4, where y is the tail of x. */
function kernelSin(x: number, y: number): number {
  if (Math.abs(x) < 7.450580596923828e-9) return x;
  const z = x * x;
  const v = z * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  return x - (z * (0.5 * y - v * r) - y - v * S1);
}

const C1 = 4.16666666666666019037e-2;
const C2 = -1.38888888888741095749e-3;
const C3 = 2.48015872894767294178e-5;
const C4 = -2.75573143513906633035e-7;
const C5 = 2.0875723212981748279e-9;
const C6 = -1.13596475577881948265e-11;

/** The cosine of x + y within pi/4, where y is the tail of x. */
function kernelCos(x: number, y: number): number {
  const ax = Math.abs(x);
  if (ax < 7.450580596923828e-9) return 1;
  const z = x * x;
  const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  // 0.3 and 0.78125, as the high words have them
  if (ax < 0.2999999523162842) return 1 - (0.5 * z - (z * r - x * y));
  let qx = 0.28125;
  if (ax < 0.7812504768371582) {
    // a quarter of x, cut after 20 bits of fraction: below 1/2 the last bit is half as large
    const m = (ax * 4194304) | 0;
    qx = (m & ~(m >> 21)) * 5.9604644775390625e-8;
  }
  const hz = 0.5 * z - qx;
  return 1 - qx - (hz - (z * r - x * y));
}

/** The sine of x radians. */
export function sin(x: number): number {
  const ax = Math.abs(x);
  if (ax < PIO4_END) {
    if (ax < 7.450580596923828e-9) return x;
    const z = x * x;
    return x + z * x * (S1 + z * (S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)))));
  }
  const n = remPio2(ax);
  const s = (n & 1) === 0 ? kernelSin(rem[0]!, rem[1]!) : kernelCos(rem[0]!, rem[1]!);
  // the sign by a product: a branch on it is a coin toss for the processor
  return s * (1 - ((n ^ (high(x) >>> 30)) & 2));
}

/** The cosine of x radians. */
export function cos(x: number): number {
  const ax = Math.abs(x);
  if (ax < PIO4_END) return kernelCos(ax, 0);
  const n = remPio2(ax);
  const c = (n & 1) === 0 ? kernelCos(rem[0]!, rem[1]!) : kernelSin(rem[0]!, rem[1]!);
  return c * (1 - ((n + 1) & 2));
}

const PIO4 = 7.85398163397448278999e-1;
const PIO4_LO = 3.06161699786838301793e-17;
const T0 = 3.33333333333334091986e-1;
const T1 = 1.33333333333201242699e-1;
const T2 = 5.39682539762260521377e-2;
const T3 = 2.18694882948595424599e-2;
const T4 = 8.86323982359930005737e-3;
const T5 = 3.59207910759131235356e-3;
const T6 = 1.45620945432529025516e-3;
const T7 = 5.88041240820264096874e-4;
const T8 = 2.46463134818469906812e-4;
const T9 = 7.817944429395570923e-5;
const T10 = 7.14072491382608190305e-5;
const T11 = -1.85586374855275456654e-5;
const T12 = 2.59073051863633712884e-5;

/** -1 / (x + r) with less than a unit of error, where w is x + r rounded. */
function minusInverse(w: number, x: number, r: number): number {
  const z = cut(w);
  const v = r - (z - x);
  const a = -1 / w;
  const t = cut(a);
  return t + a * (1 + t * z + t * v);
}

/** The tangent of x + y within pi/4, where y is the tail of x, or with `inverse` -1 over it. */
function kernelTan(x: number, y: number, inverse: boolean): number {
  const ax = Math.abs(x);
  if (ax < 3.725290298461914e-9) return inverse ? minusInverse(x + y, x, y) : x;
  const near = ax >= 0.6743354797363281;
  const negative = x < 0;
  if (near) {
    if (negative) {
      x = -x;
      y = -y;
    }
    x = PIO4 - x + (PIO4_LO - y);
    y = 0;
  }
  const z = x * x;
  let w = z * z;
  let r = T1 + w * (T3 + w * (T5 + w * (T7 + w * (T9 + w * T11))));
  const v = z * (T2 + w * (T4 + w * (T6 + w * (T8 + w * (T10 + w * T12)))));
  const s = z * x;
  r = y + z * (s * (r + v) + y);
  r += T0 * s;
  w = x + r;
  if (near) {
    const i = inverse ? -1 : 1;
    const t = i - 2 * (x - ((w * w) / (w + i) - r));
    return negative ? -t : t;
  }
  return inverse ? minusInverse(w, x, r) : w;
}

/** The tangent of x radians. */
export function tan(x: number): number {
  const ax = Math.abs(x);
  if (ax < PIO4_END) return kernelTan(x, 0, false);
  const n = remPio2(ax);
  const t = kernelTan(rem[0]!, rem[1]!, (n & 1) !== 0);
  return x > 0 ? t : -t;
}

// ---------------------------------------------------------------------------------------------
// The inverse functions
// ---------------------------------------------------------------------------------------------

const PIO2 = 1.570796326794896558;
const PIO2_LO = 6.12323399573676603587e-17;
const PI = 3.141592653589793116;
const PI_LO = 1.2246467991473532e-16;

const PS0 = 1.66666666666666657415e-1;
const PS1 = -3.25565818622400915405e-1;
const PS2 = 2.01212532134862925881e-1;
const PS3 = -4.00555345006794114027e-2;
const PS4 = 7.91534994289814532176e-4;
const PS5 = 3.4793310759602116757e-5;
const QS1 = -2.40339491173441421878;
const QS2 = 2.02094576023350569471;
const QS3 = -6.8828397160545329303e-1;
const QS4 = 7.70381505559019352791e-2;

/** (asin(s) - s) / s with t = s², s at most 1/2. */
function asinRatio(t: number): number {
  return (
    (t * (PS0 + t * (PS1 + t * (PS2 + t * (PS3 + t * (PS4 + t * PS5)))))) /
    (1 + t * (QS1 + t * (QS2 + t * (QS3 + t * QS4))))
  );
}

/** The arcsine of x, within pi/2. */
export function asin(x: number): number {
  const ax = Math.abs(x);
  if (ax < 0.5) {
    if (ax < 7.450580596923828e-9) return x;
    return x + x * asinRatio(x * x);
  }
  if (!(ax < 1)) return ax === 1 ? x * PIO2 + x * PIO2_LO : NaN;
  const t = (1 - ax) * 0.5;
  const r = asinRatio(t);
  const s = Math.sqrt(t);
  let a: number;
  // 0.975, as the high word has it
  if (ax >= 0.9749999046325684) a = PIO2 - (2 * (s + s * r) - PIO2_LO);
  else {
    const w = cut(s);
    const c = (t - w * w) / (s + w);
    a = PIO4 - (2 * s * r - (PIO2_LO - 2 * c) - (PIO4 - 2 * w));
  }
  return x > 0 ? a : -a;
}

/** The arccosine of x, from 0 to pi. */
export function acos(x: number): number {
  const ax = Math.abs(x);
  if (ax < 0.5) {
    if (ax < 6.938900521352129e-18) return PIO2 + PIO2_LO;
    return PIO2 - (x - (PIO2_LO - x * asinRatio(x * x)));
  }
  if (!(ax < 1)) return x === 1 ? 0 : x === -1 ? PI + 2 * PIO2_LO : NaN;
  const z = (1 - ax) * 0.5;
  const s = Math.sqrt(z);
  const r = asinRatio(z);
  if (x < 0) return PI - 2 * (s + (r * s - PIO2_LO));
  const df = cut(s);
  const c = (z - df * df) / (s + df);
  return 2 * (df + (r * s + c));
}

const AT0 = 3.33333333333329318027e-1;
const AT1 = -1.99999999998764832476e-1;
const AT2 = 1.42857142725034663711e-1;
const AT3 = -1.1111110405462355788e-1;
const AT4 = 9.09088713343650656196e-2;
const AT5 = -7.69187620504482999495e-2;
const AT6 = 6.66107313738753120669e-2;
const AT7 = -5.83357013379057348645e-2;
const AT8 = 4.97687799461593236017e-2;
const AT9 = -3.6531572744216915527e-2;
const AT10 = 1.62858201153657823623e-2;

/** The arctangent of a number that is not negative, or NaN. */
function atanPositive(ax: number): number {
  let x = ax;
  let hi = 0;
  let lo = 0;
  if (ax < 0.4375) {
    if (ax < 1.862645149230957e-9) return ax;
  } else if (ax < 1.1875) {
    if (ax < 0.6875) {
      hi = 4.63647609000806093515e-1;
      lo = 2.26987774529616870924e-17;
      x = (2 * ax - 1) / (2 + ax);
    } else {
      hi = PIO4;
      lo = 3.06161699786838301793e-17;
      x = (ax - 1) / (ax + 1);
    }
  } else if (ax < 2.4375) {
    hi = 9.82793723247329054082e-1;
    lo = 1.39033110312309984516e-17;
    x = (ax - 1.5) / (1 + 1.5 * ax);
  } else {
    if (ax >= 73786976294838206464) return PIO2 + PIO2_LO;
    hi = PIO2;
    lo = PIO2_LO;
    x = -1 / ax;
  }
  const z = x * x;
  const w = z * z;
  const s1 = z * (AT0 + w * (AT2 + w * (AT4 + w * (AT6 + w * (AT8 + w * AT10)))));
  const s2 = w * (AT1 + w * (AT3 + w * (AT5 + w * (AT7 + w * AT9))));
  return hi - (x * (s1 + s2) - lo - x);
}

/** The arctangent of x, within pi/2. */
export function atan(x: number): number {
  return x < 0 ? -atanPositive(-x) : x === 0 ? x : atanPositive(x);
}

/** The angle of the point (x, y) from the x axis, from -pi to pi. */
export function atan2(y: number, x: number): number {
  const slope = Math.abs(y / x);
  // 2^-59 to 2^59; a number that is 0, infinite or not one leaves the range as well
  if (!(slope > 1.734723475976807e-18 && slope < 576460752303423488)) return atan2Edge(y, x);
  const z = atanPositive(slope);
  if (x > 0) return y > 0 ? z : -z;
  return y > 0 ? PI - (z - PI_LO) : z - PI_LO - PI;
}

/** `atan2` close to an axis, on it, at infinity and where a number is not one. */
function atan2Edge(y: number, x: number): number {
  if (x !== x || y !== y) return NaN;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const west = x < 0 || (x === 0 && 1 / x < 0);
  const south = y < 0 || (y === 0 && 1 / y < 0);
  let a = PIO2;
  if (ay === 0) a = west ? PI : 0;
  else if (ay === Infinity) a = ax !== Infinity ? PIO2 : west ? 3 * PIO4 : PIO4;
  else if (ax === Infinity) a = west ? PI : 0;
  else if (ax !== 0) {
    // by the exponents: beyond 2^60 apart, one of them is as good as 0
    const k = (high(ay) - high(ax)) >> 20;
    if (k <= 60) {
      a = west && k < -60 ? 0 : atanPositive(ay / ax);
      if (west) a = PI - (a - PI_LO);
    }
  }
  return south ? -a : a;
}

// ---------------------------------------------------------------------------------------------
// Exponentials and logarithms
// ---------------------------------------------------------------------------------------------

const LN2_HI = 6.9314718036912381649e-1;
const LN2_LO = 1.90821492927058770002e-10;
const INVLN2 = 1.442695040888963387;
/** ln 2 / 2 and 3 ln 2 / 2, as the high words have them. */
const HALF_LN2_END = 0.3465735912322998;
const HALF_LN2_3 = 1.0397205352783203;
/** The largest x whose exponential is finite, and the least whose exponential is not 0. */
const EXP_MAX = 7.09782712893383973096e2;
const EXP_MIN = -7.4513321910194110842e2;

const P1 = 1.66666666666666019037e-1;
const P2 = -2.77777777770155933842e-3;
const P3 = 6.61375632143793436117e-5;
const P4 = -1.6533902205465251539e-6;
const P5 = 4.13813679705723846039e-8;

/** y 2^k for a y near 1 and a k from -1075 to 1024, rounded once. */
function scale(y: number, k: number): number {
  if (k < -1021) return y * pow2[1074 + k + 1000]! * 9.3326361850321887899e-302;
  if (k > 1023) return y * 2 * pow2[2097]!;
  return y * pow2[1074 + k]!;
}

/** e to the power x. */
export function exp(x: number): number {
  const ax = Math.abs(x);
  if (ax < HALF_LN2_END) {
    if (ax < 3.725290298461914e-9) return 1 + x;
    const t = x * x;
    const c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
    return 1 - ((x * c) / (c - 2) - x);
  }
  if (!(x <= EXP_MAX)) return x > EXP_MAX ? Infinity : NaN;
  if (x < EXP_MIN) return 0;
  // the way below is one unit low here
  if (x === 1) return 2.718281828459045;
  let k: number;
  if (ax < HALF_LN2_3) k = x < 0 ? -1 : 1;
  else k = (INVLN2 * x + (x < 0 ? -0.5 : 0.5)) | 0;
  const hi = x - k * LN2_HI;
  const lo = k * LN2_LO;
  const r = hi - lo;
  const t = r * r;
  const c = r - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  return scale(1 - (lo - (r * c) / (2 - c) - hi), k);
}

const Q1 = -3.33333333333331316428e-2;
const Q2 = 1.58730158725481460165e-3;
const Q3 = -7.93650757867487942473e-5;
const Q4 = 4.00821782732936239552e-6;
const Q5 = -2.01099218183624371326e-7;

/** e to the power x, less 1, close to 0 too. */
export function expm1(x: number): number {
  const ax = Math.abs(x);
  let k = 0;
  let c = 0;
  if (ax < HALF_LN2_END) {
    if (ax < 5.551115123125783e-17) return x;
  } else {
    if (!(x <= EXP_MAX)) return x > EXP_MAX ? Infinity : NaN;
    // 56 ln 2, as the high word has it
    if (x <= -38.81622314453125) return -1;
    if (ax < HALF_LN2_3) k = x < 0 ? -1 : 1;
    else k = (INVLN2 * x + (x < 0 ? -0.5 : 0.5)) | 0;
    const hi = x - k * LN2_HI;
    const lo = k * LN2_LO;
    x = hi - lo;
    c = hi - x - lo;
  }
  const hfx = 0.5 * x;
  const hxs = x * hfx;
  const r1 = 1 + hxs * (Q1 + hxs * (Q2 + hxs * (Q3 + hxs * (Q4 + hxs * Q5))));
  const t = 3 - r1 * hfx;
  let e = hxs * ((r1 - t) / (6 - x * t));
  if (k === 0) return x - (x * e - hxs);
  e = x * (e - c) - c;
  e -= hxs;
  if (k === -1) return 0.5 * (x - e) - 0.5;
  if (k === 1) return x < -0.25 ? -2 * (e - (x + 0.5)) : 1 + 2 * (x - e);
  if (k <= -2 || k > 56) return scale(1 - (e - x), k) - 1;
  const p = pow2[1074 - k]!;
  return scale(k < 20 ? 1 - p - (e - x) : x - (e + p) + 1, k);
}

const LG1 = 6.66666666666673513e-1;
const LG2 = 3.999999999940941908e-1;
const LG3 = 2.857142874366239149e-1;
const LG4 = 2.222219843214978396e-1;
const LG5 = 1.818357216161805012e-1;
const LG6 = 1.531383769920937332e-1;
const LG7 = 1.479819860511658591e-1;
const TWO54 = 18014398509481984;
const MIN_NORMAL = 2.2250738585072014e-308;

/** The natural logarithm. */
export function log(x: number): number {
  let k = 0;
  if (!(x >= MIN_NORMAL && x < Infinity)) {
    if (!(x > 0)) return x === 0 ? -Infinity : NaN;
    if (x === Infinity) return x;
    k = -54;
    x *= TWO54;
  }
  let hx = high(x);
  const e = (hx >> 20) - 1023;
  hx &= 0xfffff;
  // the fraction above the root of 2 goes to the next power
  const up = ((hx + 0x95f64) >> 20) & 1;
  const f = x * pow2[1074 - e - up]! - 1;
  k += e + up;
  if ((0xfffff & (2 + hx)) < 3) {
    if (f === 0) return k === 0 ? 0 : k * LN2_HI + k * LN2_LO;
    const r = f * f * (0.5 - 0.3333333333333333 * f);
    return k === 0 ? f - r : k * LN2_HI - (r - k * LN2_LO - f);
  }
  const s = f / (2 + f);
  const z = s * s;
  const w = z * z;
  const t1 = w * (LG2 + w * (LG4 + w * LG6));
  const t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)));
  const r = t2 + t1;
  if (((hx - 0x6147a) | (0x6b851 - hx)) > 0) {
    const hfsq = 0.5 * f * f;
    if (k === 0) return f - (hfsq - s * (hfsq + r));
    return k * LN2_HI - (hfsq - (s * (hfsq + r) + k * LN2_LO) - f);
  }
  if (k === 0) return f - s * (f - r);
  return k * LN2_HI - (s * (f - r) - k * LN2_LO - f);
}

/** The natural logarithm of 1 + x, close to 0 too. */
export function log1p(x: number): number {
  if (!(x > -1)) return x === -1 ? -Infinity : NaN;
  const ax = Math.abs(x);
  if (ax < 1.862645149230957e-9) return ax < 5.551115123125783e-17 ? x : x - x * x * 0.5;
  if (x === Infinity) return x;
  let k = 0;
  let c = 0;
  let f = x;
  // -0.2929 to 0.41422, as the high words have them
  let hu = 1;
  if (!(x > -0.2928934097290039 && x < 0.4142136573791504)) {
    let u = x;
    if (x < 9007199254740992) {
      u = 1 + x;
      hu = high(u);
      k = (hu >> 20) - 1023;
      c = (k > 0 ? 1 - (u - x) : x - (u - 1)) / u;
    } else {
      hu = high(u);
      k = (hu >> 20) - 1023;
    }
    hu &= 0xfffff;
    if (hu >= 0x6a09e) {
      k += 1;
      hu = (0x100000 - hu) >> 2;
    }
    f = u * pow2[1074 - k]! - 1;
  }
  const hfsq = 0.5 * f * f;
  if (hu === 0) {
    if (f === 0) return k === 0 ? 0 : k * LN2_HI + (c + k * LN2_LO);
    const r = hfsq * (1 - 0.6666666666666666 * f);
    return k === 0 ? f - r : k * LN2_HI - (r - (k * LN2_LO + c) - f);
  }
  const s = f / (2 + f);
  const z = s * s;
  const r = z * (LG1 + z * (LG2 + z * (LG3 + z * (LG4 + z * (LG5 + z * (LG6 + z * LG7))))));
  if (k === 0) return f - (hfsq - s * (hfsq + r));
  return k * LN2_HI - (hfsq - (s * (hfsq + r) + (k * LN2_LO + c)) - f);
}

/** The logarithm to base 2, exact for a power of 2. */
export function log2(x: number): number {
  let k = 0;
  if (!(x >= MIN_NORMAL && x < Infinity)) {
    if (!(x > 0)) return x === 0 ? -Infinity : NaN;
    if (x === Infinity) return x;
    k = -54;
    x *= TWO54;
  }
  if (x === 1) return 0;
  const hx = high(x);
  const e = (hx >> 20) - 1023;
  const up = (((hx & 0xfffff) + 0x95f64) >> 20) & 1;
  const f = x * pow2[1074 - e - up]! - 1;
  k += e + up;
  const s = f / (2 + f);
  const z = s * s;
  const w = z * z;
  const t1 = w * (LG2 + w * (LG4 + w * LG6));
  const t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)));
  const hfsq = 0.5 * f * f;
  const r = s * (hfsq + (t2 + t1));
  const hi = cut(f - hfsq);
  const lo = f - hi - hfsq + r;
  // 1 / ln 2 in two parts
  const ivln2hi = 1.44269504072144627571;
  const ivln2lo = 1.67517131648865118353e-10;
  const high2 = hi * ivln2hi;
  const low2 = (lo + hi) * ivln2lo + lo * ivln2hi;
  const sum = k + high2;
  return low2 + (k - sum + high2) + sum;
}

/** The logarithm to base 10. */
export function log10(x: number): number {
  let k = 0;
  if (!(x >= MIN_NORMAL && x < Infinity)) {
    if (!(x > 0)) return x === 0 ? -Infinity : NaN;
    if (x === Infinity) return x;
    k = -54;
    x *= TWO54;
  }
  k += (high(x) >> 20) - 1023;
  const e = (high(x) >> 20) - 1023;
  // below 1 the part left is in [1/2, 1), so that the two terms have one sign
  const up = k < 0 ? 1 : 0;
  const y = k + up;
  const z =
    y * 3.69423907715893078616e-13 + 4.34294481903251816668e-1 * log(x * pow2[1074 - e - up]!);
  return z + y * 3.01029995663611771306e-1;
}

// ---------------------------------------------------------------------------------------------
// Powers and roots
// ---------------------------------------------------------------------------------------------

const L1 = 5.99999999999994648725e-1;
const L2 = 4.28571428578550184252e-1;
const L3 = 3.33333329818377432918e-1;
const L4 = 2.72728123808534006489e-1;
const L5 = 2.30660745775561754067e-1;
const L6 = 2.06975017800338417784e-1;
const LG2_FULL = 6.93147180559945286227e-1;
const LG2_H = 6.93147182464599609375e-1;
const LG2_L = -1.90465429995776804525e-9;
/** -(1024 - log2(the overflow and half a unit)). */
const OVT = 8.008566259537294e-17;
/** 2 / (3 ln 2). */
const CP = 9.61796693925975554329e-1;
const CP_H = 9.61796700954437255859e-1;
const CP_L = -7.02846165095275826516e-9;
const IVLN2_H = 1.44269502162933349609;
const IVLN2_L = 1.92596299112661746887e-8;

/** x to the power y. `x ** y` in source is `Math.pow` and rounds as the engine likes. */
export function pow(x: number, y: number): number {
  // the cases with one rounding, as fdlibm has them
  if (y === 2) return x * x;
  if (y === 1) return x;
  if (y === 0.5 && x >= MIN_NORMAL) return Math.sqrt(x);
  if (y === -1) return 1 / x;
  if (y === 0) return 1;
  if (x !== x || y !== y) return NaN;

  const ax = Math.abs(x);
  const ay = Math.abs(y);
  if (ay === Infinity) {
    if (ax === 1) return NaN;
    return ax > 1 === y > 0 ? Infinity : 0;
  }
  let sign = 1;
  if (x < 0 || (x === 0 && 1 / x < 0)) {
    if (Math.floor(y) !== y) {
      if (ax !== 0 && ax !== Infinity) return NaN;
    } else if (ay < 9007199254740992 && Math.floor(y * 0.5) * 2 !== y) sign = -1;
  }
  if (ax === 0 || ax === Infinity) return sign * ((ax === 0) === y > 0 ? 0 : Infinity);
  if (ax === 1) return sign;
  // x >= 0 for y = 1/2 below the normal numbers
  if (y === 0.5) return Math.sqrt(x);

  // log2(ax) = t1 + t2, t1 with 32 bits of its fraction 0
  let t1: number;
  let t2: number;
  if (ay >= 2147485696) {
    // |y| above 2^31: past the range unless x is close to 1
    const small = ax < 0.9999995231628418;
    if (ay >= 18446761665895596032 || small || ax >= 1.0000009536743164) {
      return ax < 1 === y < 0 ? sign * Infinity : sign * 0;
    }
    const t = ax - 1;
    const w = t * t * (0.5 - t * (0.3333333333333333 - t * 0.25));
    const u = IVLN2_H * t;
    const v = t * IVLN2_L - w * INVLN2;
    t1 = cut(u + v);
    t2 = v - (t1 - u);
  } else {
    let a = ax;
    let n = 0;
    if (a < MIN_NORMAL) {
      a *= 9007199254740992;
      n = -53;
    }
    const ix = high(a);
    let e = (ix >> 20) - 1023;
    const j = ix & 0xfffff;
    // the interval: a in [sqrt(3)/2, sqrt(3/2)) about 1, or up to sqrt(3) about 1.5
    let bp = 1;
    // th = a + bp cut
    let th = 2 + (j >> 1) * 1.9073486328125e-6;
    if (j > 0x3988e) {
      if (j < 0xbb67a) {
        bp = 1.5;
        th += 0.5;
      } else {
        e += 1;
        th = 1.5 + (j >> 1) * 9.5367431640625e-7;
      }
    }
    n += e;
    a *= pow2[1074 - e]!;
    let u = a - bp;
    let v = 1 / (a + bp);
    const ss = u * v;
    const sh = cut(ss);
    let tl = a - (th - bp);
    const sl = v * (u - sh * th - sh * tl);
    let s2 = ss * ss;
    let r = s2 * s2 * (L1 + s2 * (L2 + s2 * (L3 + s2 * (L4 + s2 * (L5 + s2 * L6)))));
    r += sl * (sh + ss);
    s2 = sh * sh;
    // a number from 2 to 4, cut as `cut` does
    th = (((3 + s2 + r) * 524288) | 0) * 1.9073486328125e-6;
    tl = r - (th - 3 - s2);
    u = sh * th;
    v = sl * th + tl * ss;
    const ph = cut(u + v);
    const pl = v - (ph - u);
    const zh = CP_H * ph;
    const zl = CP_L * ph + pl * CP + (bp === 1 ? 0 : 1.35003920212974897128e-8);
    const dph = bp === 1 ? 0 : 5.84962487220764160156e-1;
    t1 = cut(zh + zl + dph + n);
    t2 = zl - (t1 - n - dph - zh);
  }

  // y log2(ax) = ph + pl
  const y1 = cut(y);
  const pl = (y - y1) * t1 + y * t2;
  let ph = y1 * t1;
  let z = pl + ph;
  if (z >= 1024) {
    if (z > 1024 || pl + OVT > z - ph) return sign * Infinity;
  } else if (z <= -1075) {
    if (z < -1075 || pl <= z - ph) return sign * 0;
  }

  // 2 to the power ph + pl
  let n = 0;
  // above 1/2, as the high word has it
  if (z >= 0.5000004768371582 || z <= -0.5000004768371582) {
    // the nearest integer, a half away from 0
    n = z < 0 ? -((0.5 - z) | 0) : (z + 0.5) | 0;
    ph -= n;
  }
  const t = cut(pl + ph);
  const u = t * LG2_H;
  const v = (pl - (t - ph)) * LG2_FULL + t * LG2_L;
  z = u + v;
  const w = v - (z - u);
  const zz = z * z;
  const c = z - zz * (P1 + zz * (P2 + zz * (P3 + zz * (P4 + zz * P5))));
  // fdlibm has (z * c) / (c - 2) - (w + z * w). V8 in Node 22 has the last term in the divisor, and
  // the pinned worlds were made with it; over 20,000 powers the error was at most 0.93 units in the
  // last place, where fdlibm's was 0.78.
  const r = (z * c) / (c - 2 - (w + z * w));
  return sign * scale(1 - (r - z), n);
}

/** The cube root, of a negative number too. */
export function cbrt(x: number): number {
  const ax = Math.abs(x);
  if (!(ax > 0 && ax < Infinity)) return x;
  // a first guess to 5 bits by a third of the exponent
  let guess: number;
  if (ax < MIN_NORMAL) guess = ((high(ax * TWO54) / 3) | 0) + 696219795;
  else guess = ((high(ax) / 3) | 0) + 715094163;
  let t = ((guess & 0xfffff) | 0x100000) * pow2[31 + (guess >> 20)]!;
  let r = t * t * (t / ax);
  t =
    t *
    (1.87595182427177009643 +
      r * (-1.88497979543377169875 + r * 1.62142972010535446614) +
      r * r * r * (-0.758397934778766047437 + r * 0.145996192886612446982));
  // rounded to 23 bits, away from 0, so that t * t is exact
  num[0] = t;
  const low = word[0]!;
  word[0] = (low ^ 0x80000000) & 0xc0000000;
  if (low < 0) word[1]! += 1;
  t = num[0]!;
  r = ax / (t * t);
  t += t * ((r - t) / (t + t + r));
  return x < 0 ? -t : t;
}

// ---------------------------------------------------------------------------------------------
// Hyperbolic functions
// ---------------------------------------------------------------------------------------------

/** The largest x whose hyperbolic sine and cosine are finite. */
const COSH_MAX = 710.4758600739439;

/** The hyperbolic cosine. */
export function cosh(x: number): number {
  const ax = Math.abs(x);
  if (ax < 22) {
    if (ax < 0.3465735912322998) {
      const t = expm1(ax);
      const w = 1 + t;
      if (ax < 2.7755575615628914e-17) return w;
      return 1 + (t * t) / (w + w);
    }
    const t = exp(ax);
    return 0.5 * t + 0.5 / t;
  }
  return halfExp(ax);
}

/** The hyperbolic sine. */
export function sinh(x: number): number {
  const ax = Math.abs(x);
  if (ax < 3.725290298461914e-9) return x;
  let h: number;
  if (ax < 22) {
    const t = expm1(ax);
    h = ax < 1 ? 0.5 * (2 * t - (t * t) / (t + 1)) : 0.5 * (t + t / (t + 1));
  } else h = halfExp(ax);
  return x < 0 ? -h : h;
}

/** Half of e to the power x for x from 22, also where e to the power x is past the range. */
function halfExp(x: number): number {
  // the logarithm of the largest number, as the high word has it
  if (x < 709.7822265625) return 0.5 * exp(x);
  if (x > COSH_MAX) return Infinity;
  const w = exp(0.5 * x);
  return 0.5 * w * w;
}

/** The hyperbolic tangent. */
export function tanh(x: number): number {
  const ax = Math.abs(x);
  if (ax < 3.725290298461914e-9) return x;
  let h = 1;
  if (ax < 1) {
    const t = expm1(-2 * ax);
    h = -t / (t + 2);
  } else if (ax < 22) h = 1 - 2 / (expm1(2 * ax) + 2);
  else if (ax !== ax) return NaN;
  return x < 0 ? -h : h;
}

// ---------------------------------------------------------------------------------------------
// The length of a vector
// ---------------------------------------------------------------------------------------------

/**
 * The length of a vector of two, three or four parts, as V8's `Math.hypot` rounds it: scaled by the
 * largest part, the squares summed after Kahan.
 */
export function hypot(a: number, b: number, c?: number, d?: number): number {
  if (c === undefined) return hypot2(a, b);
  if (d === undefined) return hypot3(a, b, c);
  return hypot4(a, b, c, d);
}

function hypot2(a: number, b: number): number {
  const x = Math.abs(a);
  const y = Math.abs(b);
  // the largest part over itself is 1, and two squares need no compensation
  const most = Math.max(x, y);
  if (most === 0) return 0;
  const n = Math.min(x, y) / most;
  const l = Math.sqrt(1 + n * n) * most;
  return l === l ? l : notFinite(x, y, 0, 0);
}

function hypot3(a: number, b: number, c: number): number {
  const x = Math.abs(a);
  const y = Math.abs(b);
  const z = Math.abs(c);
  const most = Math.max(x, y, z);
  if (most === 0) return 0;
  let n = x / most;
  let sum = n * n;
  n = y / most;
  let add = n * n;
  let next = sum + add;
  const lost = next - sum - add;
  sum = next;
  n = z / most;
  add = n * n - lost;
  next = sum + add;
  const l = Math.sqrt(next) * most;
  return l === l ? l : notFinite(x, y, z, 0);
}

function hypot4(a: number, b: number, c: number, d: number): number {
  const x = Math.abs(a);
  const y = Math.abs(b);
  const z = Math.abs(c);
  const w = Math.abs(d);
  const most = Math.max(x, y, z, w);
  if (most === 0) return 0;
  let n = x / most;
  let sum = n * n;
  n = y / most;
  let add = n * n;
  let next = sum + add;
  let lost = next - sum - add;
  sum = next;
  n = z / most;
  add = n * n - lost;
  next = sum + add;
  lost = next - sum - add;
  sum = next;
  n = w / most;
  add = n * n - lost;
  const l = Math.sqrt(sum + add) * most;
  return l === l ? l : notFinite(x, y, z, w);
}

/** An infinite part makes the length infinite, beside a NaN too. */
function notFinite(x: number, y: number, z: number, w: number): number {
  return x === Infinity || y === Infinity || z === Infinity || w === Infinity ? Infinity : NaN;
}
