import { describe, expect, it } from 'vitest';
import * as exact from '../src/core/exact';

/** Inputs per function under one hash. */
const INPUTS = 120000;

/**
 * The hash of each function's results over fixed inputs. Every engine must give these: they were
 * run in Node 22, Chromium 159, JavaScriptCore (Bun and WebKitGTK) and SpiderMonkey 115. A change
 * here changes the generated worlds.
 */
const GOLDEN: Record<string, string> = {
  sin: 'b9f62a0d203c3b97',
  cos: '1546ac1f47de5530',
  tan: 'e8a5ae87c4e5d762',
  asin: 'c222b97a05aeb1d2',
  acos: '9b5c73ccf2f8f132',
  atan: '3dffcc3b436f29c0',
  atan2: 'e1ad4a4af01a8d16',
  exp: '66e923b33bdb6d54',
  expm1: 'bb857281e57c7a53',
  log: 'af809e1c80165b2e',
  log1p: '7b991fb0dfc7a641',
  log2: '1517422fc82f1518',
  log10: '348f0eecd214094a',
  pow: '08c00ad19f98a815',
  powNearOne: '94d3015ced8441ed',
  cbrt: '5f0bf7939da04e90',
  sinh: '3929c7b996684e3b',
  cosh: 'd73b45e9794448bd',
  tanh: 'a38abd1a231fd814',
  hypot2: '6a4369e57fb57c51',
  hypot3: '2ca7bc42b5b4f460',
  hypot4: '531ff8dd22e5186c',
};

const num = new Float64Array(1);
const words = new Uint32Array(num.buffer);

/** A generator of its own, so that the inputs stay as they are whatever happens to `rng`. */
class Inputs {
  private a = 0x9e3779b9;
  private b = 0x243f6a88;
  private c = 0xb7e15162;
  private d = 1;

  /** 32 random bits (sfc32). */
  bits(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (((this.c << 21) | (this.c >>> 11)) + t) | 0;
    return t >>> 0;
  }

  between(low: number, high: number): number {
    return low + ((this.bits() * 2097152 + (this.bits() >>> 11)) / 9007199254740992) * (high - low);
  }

  /** Any fraction and sign, with an exponent from `low` to below `high`. */
  spread(low: number, high: number): number {
    words[0] = this.bits();
    const w = this.bits();
    const exponent = 1023 + low + (this.bits() % (high - low));
    words[1] = ((w & 0x800fffff) | (exponent << 20)) >>> 0;
    return num[0]!;
  }

  /** x moved by up to four units in the last place. */
  beside(x: number): number {
    num[0] = x;
    const low = words[0]! + (this.bits() % 9) - 4;
    if (low >= 0 && low < 4294967296) words[0] = low;
    return num[0]!;
  }

  /** A number at which a function changes its way, or one just beside it. */
  edge(): number {
    const x = this.beside(EDGES[this.bits() % EDGES.length]!);
    return this.bits() & 1 ? -x : x;
  }

  /** Close to a multiple of pi/2. */
  quarterTurn(): number {
    return this.beside((1 + (this.bits() % (2 << (this.bits() % 24)))) * 1.5707963267948966);
  }
}

// prettier-ignore
const EDGES = [
  0, 5e-324, 2.2250738585072014e-308, 1e-300, 6.938893903907228e-18, 2.7755575615628914e-17,
  5.551115123125783e-17, 1.862645149230957e-9, 3.725290298461914e-9, 7.450580596923828e-9, 0.1, 0.25,
  0.2928932188134524, 0.3, 1 / 3, 0.34657359027997264, 0.41421356237309503, 0.4375, 0.5, 0.67434,
  0.6875, 0.7071067811865476, 0.78125, 0.7853981633974483, 0.975, 1, 1.0397207708399179, 1.1875,
  1.4142135623730951, 1.5, 1.7320508075688772, 2, 2.356194490192345, 2.4375, 2.718281828459045, 3, 4,
  10, 22, 38.816242111356935, 709.782712893384, 710.4758600739439, 745.1332191019411, 1022, 1023, 1024,
  1074, 1075, 1647099.3, 2147483648, 9007199254740992, 18446744073709551616, 73786976294838206464,
  1e300, 1.7976931348623157e308, Infinity, NaN,
];

type Draw = (i: Inputs) => number[];

const trig: Draw[] = [
  (i) => [i.between(-3.2, 3.2)],
  (i) => [i.between(-100, 100)],
  (i) => [i.quarterTurn()],
  (i) => [i.spread(-40, 1024)],
];
const logs: Draw[] = [
  (i) => [i.between(0, 2)],
  (i) => [i.between(0, 1e6)],
  (i) => [i.beside(1 + i.spread(-52, -1))],
  (i) => [Math.abs(i.spread(-1023, 1024))],
];
const smallAndLarge: Draw[] = [
  (i) => [i.between(-1, 1)],
  (i) => [i.between(-20, 20)],
  (i) => [i.between(-750, 720)],
  (i) => [i.spread(-60, 10)],
];
const slopes: Draw[] = [
  (i) => [i.between(-1, 1), i.between(-1, 1)],
  (i) => [i.spread(-80, 80), i.spread(-80, 80)],
  (i) => [i.edge(), i.edge()],
];
const lengths = (parts: number): Draw[] => [
  (i) => Array.from({ length: parts }, () => i.between(-1000, 1000)),
  (i) => Array.from({ length: parts }, () => i.spread(-30, 30)),
  (i) => Array.from({ length: parts }, () => i.spread(-1023, 1024)),
  (i) => Array.from({ length: parts }, () => i.edge()),
];

/**
 * Each function with the inputs its hash and its comparison run over, and how many units in the last
 * place another engine's built-in may be away, if more than one.
 */
const CASES: Record<string, { name: keyof typeof exact; draws: Draw[]; within?: number }> = {
  sin: { name: 'sin', draws: trig },
  cos: { name: 'cos', draws: trig },
  tan: { name: 'tan', draws: trig },
  asin: { name: 'asin', draws: [(i) => [i.between(-1, 1)], (i) => [i.spread(-60, 0)]] },
  acos: { name: 'acos', draws: [(i) => [i.between(-1, 1)], (i) => [i.spread(-60, 0)]] },
  atan: { name: 'atan', draws: [(i) => [i.between(-3, 3)], (i) => [i.spread(-60, 80)]] },
  atan2: { name: 'atan2', draws: slopes },
  exp: { name: 'exp', draws: smallAndLarge },
  expm1: { name: 'expm1', draws: smallAndLarge },
  log: { name: 'log', draws: logs },
  log1p: { name: 'log1p', draws: [(i) => [i.between(-1, 1)], (i) => [i.spread(-60, 100)]] },
  log2: { name: 'log2', draws: logs },
  log10: { name: 'log10', draws: logs, within: 2 },
  pow: {
    name: 'pow',
    draws: [
      (i) => [i.between(0, 10), i.between(-3, 3)],
      (i) => [i.between(0, 1000), (i.bits() % 13) / 2 - 3],
      (i) => [i.spread(-80, 80), (i.bits() % 41) - 20],
      (i) => [Math.abs(i.spread(-1023, 1024)), i.spread(-20, 8)],
      (i) => [i.edge(), i.edge()],
    ],
  },
  // above 2^31 fdlibm loses up to some hundred units, and so does V8 in Node 22
  powNearOne: {
    name: 'pow',
    draws: [(i) => [1 + i.spread(-40, -18), i.spread(15, 40)]],
    within: 4096,
  },
  cbrt: { name: 'cbrt', draws: [(i) => [i.between(-1000, 1000)], (i) => [i.spread(-1023, 1024)]] },
  sinh: { name: 'sinh', draws: smallAndLarge, within: 2 },
  cosh: { name: 'cosh', draws: smallAndLarge, within: 2 },
  tanh: { name: 'tanh', draws: smallAndLarge, within: 2 },
  hypot2: { name: 'hypot', draws: lengths(2) },
  hypot3: { name: 'hypot', draws: lengths(3) },
  hypot4: { name: 'hypot', draws: lengths(4) },
};

type Fn = (...x: number[]) => number;

/** Runs `visit` over the inputs of a case, a share of them at the edges. */
function overInputs(key: string, count: number, visit: (x: number[]) => void): void {
  const inputs = new Inputs();
  const { draws } = CASES[key]!;
  const all = draws[0]!(new Inputs()).length === 1 ? [...draws, (i: Inputs) => [i.edge()]] : draws;
  for (let n = 0; n < count; n++) visit(all[n % all.length]!(inputs));
}

/** The words of a result, one after the other through FNV-1a with a shift; every NaN is the same. */
function hashOf(key: string): string {
  const fn = exact[CASES[key]!.name] as Fn;
  let h = 2166136261;
  let k = 2654435769;
  overInputs(key, INPUTS, (x) => {
    num[0] = fn(...x);
    if (num[0] !== num[0]) {
      words[0] = 0;
      words[1] = 0x7ff80000;
    }
    h = Math.imul(h ^ words[0]!, 16777619);
    h = Math.imul(h ^ words[1]! ^ (h >>> 13), 16777619);
    k = Math.imul(k ^ words[1]!, 1540483477);
    k = Math.imul(k ^ words[0]! ^ (k >>> 15), 1540483477);
  });
  return (h >>> 0).toString(16).padStart(8, '0') + (k >>> 0).toString(16).padStart(8, '0');
}

/** How many units in the last place two numbers are apart, 0 for the same bits or two NaN. */
function unitsApart(a: number, b: number): number {
  if (Object.is(a, b)) return 0;
  if (a !== a || b !== b || a < 0 !== b < 0) return Infinity;
  if (a === b) return 1;
  num[0] = a;
  const [low, high] = [words[0]!, words[1]!];
  num[0] = b;
  return Math.abs((high - words[1]!) * 4294967296 + (low - words[0]!));
}

describe('exact functions', () => {
  it.each(Object.keys(CASES))('%s gives the same bits as on every engine it was run in', (key) => {
    expect(hashOf(key)).toBe(GOLDEN[key]);
  });

  // The built-ins need not agree to the bit. In Node 22 they do; Chromium 159 stays this close.
  it.each(Object.keys(CASES))('%s lies close to the built-in', (key) => {
    const { name, within = 1 } = CASES[key]!;
    const fn = exact[name] as Fn;
    const builtIn = Math[name] as Fn;
    let worst = 0;
    let at: number[] = [];
    overInputs(key, 40000, (x) => {
      const apart = unitsApart(fn(...x), builtIn(...x));
      if (apart > worst) {
        worst = apart;
        at = x;
      }
    });
    expect(worst, `${name}(${at.join(', ')})`).toBeLessThanOrEqual(within);
  });

  it('keeps the sign of zero and passes what is not a number', () => {
    const { sin, tan, asin, atan, expm1, log1p, cbrt, sinh, tanh } = exact;
    for (const fn of [sin, tan, asin, atan, expm1, log1p, cbrt, sinh, tanh]) {
      expect(fn(0)).toBe(0);
      expect(fn(-0)).toBe(-0);
    }
    for (const [key, { name }] of Object.entries(CASES)) {
      if (key.startsWith('hypot')) continue;
      expect((exact[name] as Fn)(NaN, NaN), name).toBeNaN();
    }
  });

  it('handles the ends of the circular functions', () => {
    for (const fn of [exact.sin, exact.cos, exact.tan]) {
      expect(fn(Infinity)).toBeNaN();
      expect(fn(-Infinity)).toBeNaN();
    }
    expect(exact.cos(0)).toBe(1);
    expect(exact.sin(Math.PI / 2)).toBe(1);
    expect(exact.cos(Math.PI)).toBe(-1);
    // Payne and Hanek: the true values to 17 digits
    expect(exact.sin(1e22)).toBe(-0.8522008497671888);
    expect(exact.cos(1e22)).toBe(0.523214785395139);
    expect(exact.asin(1)).toBe(Math.PI / 2);
    expect(exact.asin(-1)).toBe(-Math.PI / 2);
    expect(exact.acos(1)).toBe(0);
    expect(exact.acos(-1)).toBe(Math.PI);
    for (const fn of [exact.asin, exact.acos]) {
      expect(fn(1.0000000000000002)).toBeNaN();
      expect(fn(-Infinity)).toBeNaN();
    }
    expect(exact.atan(Infinity)).toBe(Math.PI / 2);
    expect(exact.atan(-Infinity)).toBe(-Math.PI / 2);
  });

  it('handles the axes and the infinities of atan2', () => {
    const { atan2 } = exact;
    const inf = Infinity;
    // prettier-ignore
    const table: [number, number, number][] = [
      [0, 0, 0], [-0, 0, -0], [0, -0, Math.PI], [-0, -0, -Math.PI],
      [0, 1, 0], [-0, 1, -0], [0, -1, Math.PI], [-0, -1, -Math.PI],
      [1, 0, Math.PI / 2], [1, -0, Math.PI / 2], [-1, 0, -Math.PI / 2], [-1, -0, -Math.PI / 2],
      [1, inf, 0], [-1, inf, -0], [1, -inf, Math.PI], [-1, -inf, -Math.PI],
      [inf, 1, Math.PI / 2], [-inf, -1, -Math.PI / 2],
      [inf, inf, Math.PI / 4], [-inf, inf, -Math.PI / 4],
      [inf, -inf, (3 * Math.PI) / 4], [-inf, -inf, (-3 * Math.PI) / 4],
      [1, 1, Math.PI / 4], [1, 1e-300, Math.PI / 2], [1e-300, -1, Math.PI], [5e-324, 1e300, 0],
    ];
    for (const [y, x, angle] of table) expect(atan2(y, x), `atan2(${y}, ${x})`).toBe(angle);
    expect(atan2(NaN, 0)).toBeNaN();
    expect(atan2(0, NaN)).toBeNaN();
  });

  it('handles the ends of the exponentials and logarithms', () => {
    const { exp, expm1, log, log1p, log2, log10, sinh, cosh, tanh, cbrt } = exact;
    expect(exp(0)).toBe(1);
    expect(exp(1)).toBe(Math.E);
    expect(exp(-Infinity)).toBe(0);
    expect(exp(Infinity)).toBe(Infinity);
    expect(exp(709.782712893384)).toBe(1.7976931348622732e308);
    expect(exp(709.7827128933841)).toBe(Infinity);
    expect(exp(-745.1332191019411)).toBe(5e-324);
    expect(exp(-745.1332191019412)).toBe(0);
    expect(expm1(-Infinity)).toBe(-1);
    expect(expm1(Infinity)).toBe(Infinity);
    expect(expm1(710)).toBe(Infinity);
    for (const fn of [log, log2, log10]) {
      expect(fn(1)).toBe(0);
      expect(fn(0)).toBe(-Infinity);
      expect(fn(-0)).toBe(-Infinity);
      expect(fn(-1)).toBeNaN();
      expect(fn(Infinity)).toBe(Infinity);
    }
    expect(log1p(-1)).toBe(-Infinity);
    expect(log1p(-1.0000000000000002)).toBeNaN();
    expect(log1p(Infinity)).toBe(Infinity);
    for (let k = -1074; k <= 1023; k++) expect(log2(exact.pow(2, k))).toBe(k);
    for (let k = 0; k <= 22; k++) expect(log10(Number(10n ** BigInt(k)))).toBe(k);
    expect(sinh(-Infinity)).toBe(-Infinity);
    expect(sinh(711)).toBe(Infinity);
    expect(cosh(-Infinity)).toBe(Infinity);
    expect(cosh(0)).toBe(1);
    expect(tanh(Infinity)).toBe(1);
    expect(tanh(-40)).toBe(-1);
    expect(cbrt(-Infinity)).toBe(-Infinity);
    for (let n = -300; n <= 300; n++) expect(cbrt(n * n * n)).toBe(n + 0);
  });

  it('gives the exact powers exactly', () => {
    const { pow } = exact;
    let up = 1;
    for (let k = 0; k <= 1023; k++, up *= 2) if (pow(2, k) !== up) expect.fail(`2^${k}`);
    let down = 1;
    for (let k = 0; k <= 1074; k++, down /= 2) if (pow(2, -k) !== down) expect.fail(`2^-${k}`);
    expect(pow(2, 1024)).toBe(Infinity);
    expect(pow(2, -1075)).toBe(0);
    for (let base = 2; base <= 400; base++) {
      let p = 1n;
      for (let n = 1; n < 60; n++) {
        p *= BigInt(base);
        const want = Number(p);
        if (BigInt(want) !== p) break;
        if (pow(base, n) !== want) expect.fail(`${base}^${n}`);
        if (pow(-base, n) !== (n % 2 === 1 ? -want : want)) expect.fail(`(-${base})^${n}`);
      }
    }
    overInputs('cbrt', 20000, ([x]) => {
      if (!Object.is(pow(x!, 2), x! === x! ? x! * x! : NaN)) expect.fail(`${x}^2`);
      if (!Object.is(pow(x!, 1), x!)) expect.fail(`${x}^1`);
      if (!Object.is(pow(x!, -1), 1 / x!)) expect.fail(`${x}^-1`);
      const root = x === -Infinity ? Infinity : x === 0 ? 0 : Math.sqrt(x!);
      if (!Object.is(pow(x!, 0.5), root)) expect.fail(`${x}^0.5`);
    });
  });

  it('handles the special cases of pow', () => {
    const { pow } = exact;
    const inf = Infinity;
    // prettier-ignore
    const table: [number, number, number][] = [
      [NaN, 0, 1], [NaN, -0, 1], [inf, 0, 1], [0, 0, 1], [1, NaN, NaN], [NaN, 1, NaN],
      [1, inf, NaN], [1, -inf, NaN], [-1, inf, NaN], [-1, -inf, NaN],
      [2, inf, inf], [2, -inf, 0], [-2, inf, inf], [0.5, inf, 0], [0.5, -inf, inf], [-0.5, inf, 0],
      [inf, 3, inf], [inf, -3, 0], [-inf, 3, -inf], [-inf, 4, inf], [-inf, 2.5, inf], [-inf, 0.5, inf],
      [-inf, -3, -0], [-inf, -4, 0], [-inf, -0.5, 0],
      [0, 3, 0], [0, -3, inf], [-0, 3, -0], [-0, 4, 0], [-0, 0.5, 0], [-0, -3, -inf], [-0, -4, inf],
      [-0, -0.5, inf], [-0, -1, -inf],
      [-8, 1 / 3, NaN], [-2, 0.5, NaN], [-1, 3, -1], [-1, 4, 1], [-1, 9007199254740994, 1],
      [-1, 9007199254740991, -1], [-2, 2000, inf], [-2, 2001, -inf], [-2, -2001, -0],
      [2, 1e300, inf], [0.5, 1e300, 0], [1.0000000000000002, 1e300, inf], [0.9999999999999999, 1e300, 0],
      [-1.5, 4294967297, -inf], [1.0000000000000002, 4503599627370496, 2.718281828459045],
    ];
    for (const [x, y, z] of table) expect(pow(x, y), `pow(${x}, ${y})`).toBe(z);
  });

  it('handles the special cases of hypot', () => {
    const { hypot } = exact;
    expect(hypot(3, -4)).toBe(5);
    expect(hypot(0, -0)).toBe(0);
    expect(hypot(-0, -0, -0)).toBe(0);
    expect(hypot(-7, 0, 0, 0)).toBe(7);
    const far = exact.pow(2, 600);
    expect(hypot(3 * far, 4 * far)).toBe(5 * far);
    expect(hypot(2, 3, 6)).toBe(7);
    expect(hypot(1, 1, 1, 1)).toBe(2);
    expect(hypot(NaN, 1)).toBeNaN();
    expect(hypot(0, NaN, 0)).toBeNaN();
    expect(hypot(NaN, -Infinity)).toBe(Infinity);
    expect(hypot(Infinity, NaN, 0)).toBe(Infinity);
    expect(hypot(1, 2, NaN, Infinity)).toBe(Infinity);
  });
});
