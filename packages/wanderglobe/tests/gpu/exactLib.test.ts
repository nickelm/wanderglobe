/**
 * The exact WGSL library (D-1010) on Dawn against its twin on the CPU, bit for bit: every
 * function at every width in both modes, over more than 100,000 inputs each with the edge cases
 * among them; the probe; and what the guard is for.
 */
import { describe, expect, it } from 'vitest';
import { EX_LEAST, exMul, exactMirror, f32FromBits } from '../../src/world/gpu/exact/exactF32';
import { EXACT_NAMES, type ExactMode, exactLibrary } from '../../src/world/gpu/exact/exactLib';
import { probeExact, probeTriples, probeWords } from '../../src/world/gpu/exact/exactProbe';
import type { GpuContext } from '../../src/world/gpu/gpuContext';
import { testGpu } from './device';

const gpu = await testGpu();

/** Numbers of each argument: whole vectors of every width. */
const COUNT = 120_000;
const MODES: readonly ExactMode[] = ['guarded', 'integer'];

const next = probeWords(1983);
const unit = (): number => next() / 2 ** 32;
type Draw = () => number;
const within =
  (lo: number, hi: number): Draw =>
  () =>
    lo + (hi - lo) * unit();
/** Either sign, spread evenly over the exponents. */
const scales =
  (lo: number, hi: number): Draw =>
  () =>
    (next() & 1 ? 1 : -1) * 2 ** within(lo, hi)();
const oneOf =
  (...draws: Draw[]): Draw =>
  () =>
    draws[next() % draws.length]!();
const plain: Draw = () =>
  [0, -0, 1, -1, 0.5, -0.5, 2, 3, 0.25, 255, 2 ** 24, 1 + 2 ** -23, 1 - 2 ** -24][next() % 13]!;
/** Multiples of π/2 as f32 holds them, and the values beside them. */
const quarterTurns: Draw = () => (next() % 13000) * (Math.PI / 2) * (1 + ((next() % 5) - 2) * 6e-8);

/** The arguments a function is tried with; without an entry, the probe's triples. */
const DRAWS: Readonly<Record<string, readonly Draw[]>> = {
  exExp: [oneOf(within(-110, 95), within(-1, 1), scales(-30, 100), plain)],
  exExp2: [oneOf(within(-155, 135), within(-1, 1), scales(-30, 100), plain)],
  exLog: [oneOf(scales(-125, 127), within(0.5, 2), within(0.5, 2), plain)],
  exLog2: [oneOf(scales(-125, 127), within(0.5, 2), within(0.5, 2), plain)],
  exPow: [
    oneOf(() => Math.abs(scales(-20, 27)()), within(0, 2), scales(-125, 127), plain),
    oneOf(within(-8, 8), within(0, 1), within(-60, 60), plain),
  ],
  exSin: [oneOf(within(-1e4, 1e4), within(-4, 4), scales(-40, 30), quarterTurns, plain)],
  exCos: [oneOf(within(-1e4, 1e4), within(-4, 4), scales(-40, 30), quarterTurns, plain)],
  exTan: [oneOf(within(-1e4, 1e4), within(-1, 1), scales(-40, 30), quarterTurns, plain)],
  exAsin: [oneOf(within(-1.1, 1.1), scales(-40, 0), plain)],
  exAcos: [oneOf(within(-1.1, 1.1), scales(-40, 0), plain)],
  exAtan: [oneOf(within(-10, 10), scales(-60, 60), plain)],
  exAtan2: [
    oneOf(within(-10, 10), scales(-60, 60), plain),
    oneOf(scales(-60, 60), scales(-2, 2), plain),
  ],
  exFract: [oneOf(within(-100, 100), scales(-60, 30), plain)],
  exMix: [scales(-20, 20), scales(-20, 20), oneOf(within(0, 1), within(-2, 3), plain)],
  exSmoothstep: [
    oneOf(within(-10, 10), plain),
    oneOf(within(-10, 10), within(-10, 10), plain),
    oneOf(within(-12, 12), plain),
  ],
  exRamp: [within(-10, 10), oneOf(within(-3, 3), scales(-10, 10), plain), within(-12, 12)],
  exNormalize: [oneOf(scales(-10, 10), scales(-50, 50), plain)],
  exLength: [oneOf(scales(-10, 10), scales(-50, 50), plain)],
  exDistance: [oneOf(within(-1, 1), scales(-50, 50), plain), oneOf(within(-1, 1), plain)],
  exPack4x8unorm: [oneOf(within(-0.2, 1.2), () => (next() % 511) / 510, plain)],
};

/** The three arguments' numbers, one after another. */
function given(base: string): Uint32Array {
  const out = new Uint32Array(3 * COUNT);
  if (base.startsWith('exUnpack')) {
    // Every half in turn; the bytes and the rest at random.
    for (let k = 0; k < COUNT; k++) out[k] = (k & 0xffff) | (next() & 0xffff0000);
    return out;
  }
  const draws = DRAWS[base];
  const values = new Float32Array(out.buffer);
  const triples = new Float32Array(probeTriples(COUNT).buffer);
  for (let k = 0; k < COUNT; k++)
    for (let a = 0; a < 3; a++) {
      const x = draws ? (draws[a]?.() ?? 0) : triples[3 * k + a]!;
      const r = Math.fround(x);
      values[a * COUNT + k] = Math.abs(r) < EX_LEAST ? 0 : r;
    }
  return out;
}

interface Variant {
  name: string;
  /** Components of an argument and of the result. */
  takes: number;
  gives: number;
  args: number;
}

function variant(name: string): Variant {
  const src = exactLibrary([name], 'guarded').split(`fn ${name}(`)[1]!;
  const [params, rest] = src.split(') -> ') as [string, string];
  const width = (type: string): number => (type.startsWith('vec') ? Number(type[3]) : 1);
  return {
    name,
    args: params.split(':').length - 1,
    takes: width(params.split(': ')[1]!),
    gives: width(rest),
  };
}

/** The library's functions with all their widths, by the name of the f32 one. */
const families = new Map<string, Variant[]>();
for (const name of EXACT_NAMES) {
  const base = /^ex(Exp2|Log2|Atan2)$/.test(name) ? name : name.replace(/V?[234]$/, '');
  families.set(base, [...(families.get(base) ?? []), variant(name)]);
}

/** A kernel that calls every width of one function over all the numbers. */
function kernelOf(variants: readonly Variant[], mode: ExactMode): string {
  const items = 24_000;
  let at = 0;
  const blocks = variants.map((v) => {
    const unsigned = v.name.startsWith('exUnpack');
    const read = (arg: number): string => {
      const parts = Array.from(
        { length: v.takes },
        (_, c) => `given[${arg * COUNT + c}u + ${v.takes}u * i]`,
      );
      if (unsigned) return parts[0]!;
      const f = parts.map((p) => `bitcast<f32>(${p})`);
      return v.takes === 1 ? f[0]! : `vec${v.takes}f(${f.join(', ')})`;
    };
    const args = Array.from({ length: v.args }, (_, a) => read(a)).join(', ');
    const calls = COUNT / v.takes;
    const parts = v.gives === 1 ? ['r'] : [...'xyzw'].slice(0, v.gives).map((c) => `r.${c}`);
    const block = `  for (var i = id.x; i < ${calls}u; i += ${items}u) {
    let r = ${v.name}(${args});
${parts.map((p, c) => `    found[${at + c}u + ${v.gives}u * i] = bitcast<u32>(${p});`).join('\n')}
  }`;
    at += calls * v.gives;
    return block;
  });
  return `@group(0) @binding(0) var<uniform> exactZero: vec4u;
@group(0) @binding(1) var<storage, read> given: array<u32>;
@group(0) @binding(2) var<storage, read_write> found: array<u32>;

${exactLibrary(
  variants.map((v) => v.name),
  mode,
)}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= ${items}u) { return; }
${blocks.join('\n')}
}
`;
}

const bitsOf = (values: readonly number[], whole: boolean): Uint32Array =>
  whole ? new Uint32Array(values) : new Uint32Array(new Float32Array(values).buffer);

function mirrorOf(variants: readonly Variant[], input: Uint32Array): Uint32Array {
  const floats = new Float32Array(input.buffer);
  const all: number[] = [];
  for (const v of variants) {
    const from = v.name.startsWith('exUnpack') ? input : floats;
    for (let i = 0; i < COUNT / v.takes; i++) {
      const args = Array.from({ length: v.args }, (_, a) =>
        Array.from(from.subarray(a * COUNT + v.takes * i, a * COUNT + v.takes * (i + 1))),
      );
      all.push(...exactMirror(v.name, ...args));
    }
  }
  return bitsOf(all, variants[0]!.name.startsWith('exPack'));
}

async function run(g: GpuContext, code: string, input: Uint32Array, words: number) {
  const zero = g.uniformFrom(new Uint32Array(4));
  const a = g.storageFrom(input);
  const b = g.storage(4 * words);
  const errors = g.errors.length;
  g.dispatch(g.kernel(code), [zero, a, b], [Math.ceil(24_000 / 64)]);
  const found = new Uint32Array(await g.read(b));
  expect(g.errors.slice(errors)).toEqual([]);
  for (const buffer of [zero, a, b]) buffer.destroy();
  return found;
}

describe('the exact library', () => {
  it('gives each function once, after what it calls', () => {
    const text = exactLibrary(['exPow3', 'exSmoothstep', 'exDiv'], 'guarded');
    const names = [...text.matchAll(/^fn (\w+)/gm)].map((m) => m[1]);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('exScale');
    expect(exactLibrary(['exDiv', 'exPow3', 'exSmoothstep'], 'guarded')).toBe(text);
    expect(() => exactLibrary(['exNone'], 'guarded')).toThrow();
  });

  it('has every width and no name twice', () => {
    for (const base of ['exAdd', 'exDiv', 'exSqrt', 'exPow', 'exSmoothstep'])
      expect(families.get(base)!.map((v) => v.takes)).toEqual([1, 2, 3, 4]);
    for (const name of [
      'exAtanV2',
      'exExpV2',
      'exLogV2',
      'exAtan22',
      'exExp22',
      'exDot4',
      'exCross',
    ])
      expect(EXACT_NAMES).toContain(name);
    expect(variant('exAtan2')).toEqual({ name: 'exAtan2', args: 2, takes: 1, gives: 1 });
    expect(variant('exDot3')).toEqual({ name: 'exDot3', args: 2, takes: 3, gives: 1 });
  });
});

describe.skipIf(!gpu)('the exact library on the GPU', () => {
  it.each([...families.keys()])(
    '%s equals the CPU in both modes',
    async (base) => {
      const variants = families.get(base)!;
      const input = given(base);
      const want = mirrorOf(variants, input);
      for (const mode of MODES) {
        const found = await run(gpu!, kernelOf(variants, mode), input, want.length);
        let wrong = 0;
        let first = '';
        for (let k = 0; k < want.length; k++)
          if (want[k] !== found[k] && !wrong++)
            first = `${k}: ${f32FromBits(want[k]!)}, found ${f32FromBits(found[k]!)}`;
        expect(wrong, `${base} ${mode}, first at ${first}`).toBe(0);
      }
    },
    60_000,
  );

  it('corrects guesses up to 64 units in the last place off', async () => {
    // Of a 24-bit result, 32 units when its mantissa is 1 and 64 when it is near 2.
    const off = 2 ** -18;
    for (const base of ['exDiv', 'exSqrt'])
      for (const factor of [1 - off, 1 - off / 2, 1 + off / 2, 1 + off]) {
        const variants = [variant(base)];
        const input = given(base);
        const code = kernelOf(variants, 'guarded');
        const skewed = code
          .replace('let g = 1.0f / ', `let g = ${factor}f / `)
          .replace('inverseSqrt(v)', `${factor}f * inverseSqrt(v)`);
        expect(skewed).not.toBe(code);
        const found = await run(gpu!, skewed, input, COUNT);
        expect(found, `${base} times ${factor}`).toEqual(mirrorOf(variants, input));
      }
  });

  it('holds where a compiler rewrites the plain expression', async () => {
    // a · 0.7 · 1.9: the constants may be multiplied with each other first.
    const kernel = (product: string, library: string): string => `
@group(0) @binding(0) var<uniform> exactZero: vec4u;
@group(0) @binding(1) var<storage, read> given: array<f32>;
@group(0) @binding(2) var<storage, read_write> found: array<f32>;
${library}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  _ = exactZero.x;
  let a = given[id.x];
  found[id.x] = ${product};
}`;
    const input = given('exMul');
    const values = new Float32Array(input.buffer);
    const words = 24_000;
    const want = bitsOf(
      Array.from(values.subarray(0, words), (a) =>
        exMul(exMul(a, Math.fround(0.7)), Math.fround(1.9)),
      ),
      false,
    );
    const guarded = kernel('exMul(exMul(a, 0.7f), 1.9f)', exactLibrary(['exMul'], 'guarded'));
    expect(await run(gpu!, guarded, input, words)).toEqual(want);
    const plainly = await run(gpu!, kernel('a * 0.7f * 1.9f', ''), input, words);
    const wrong = plainly.filter((bits, k) => bits !== want[k]).length;
    // Mesa's compiler and SwiftShader's both do it; another GPU's may leave the order alone.
    if (/llvmpipe|swiftshader/i.test(gpu!.device.adapterInfo.description))
      expect(wrong).toBeGreaterThan(words / 10);
  });

  it('passes the probe', async () => {
    expect(await probeExact(gpu!)).toBe(true);
  });
});
