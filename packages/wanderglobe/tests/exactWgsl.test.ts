/**
 * The rewriter that turns a kernel's f32 operations into calls of the exact library (D-1010).
 * `audit` reads the output again with a small typed parser of its own, which shares nothing with
 * the rewriter, and lists every native float operation it finds.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXACT_NAMES } from '../src/world/gpu/exact/exactLib';
import { exactWgsl } from '../src/world/gpu/exact/exactWgsl';
import { LINEAR_ID_WGSL } from '../src/world/gpu/gpuContext';
import { FACE_WGSL, bicubicSamplerWgsl, gridWgsl } from '../src/world/gpu/gridWgsl';
import { NOISE_WGSL } from '../src/world/gpu/noiseWgsl';

const INTEGERS = /^(int|[iu]32|vec[234][iu])$/;
const FLOATS = /^(float|f32|vec[234]f)$/;
const NATIVE =
  /^(abs|sign|min|max|clamp|floor|ceil|round|trunc|step|select|any|all|dot|bitcast|vec[234][iuf]|[iuf]32|bool)$/;

/** Every native float operation, rounding builtin and unrounded float literal of a module. */
function audit(code: string): string[] {
  const found: string[] = [];
  const tokens =
    code
      .replace(/\/\/.*/g, '')
      .match(
        /[A-Za-z_]\w*|\d+\.\d*(?:e[+-]?\d+)?|\d+e[+-]?\d+|\d+u?|<<=|>>=|->|&&|\|\||[=!<>+\-*/%&|^]=|\+\+|--|<<|>>|\S/g,
      ) ?? [];
  let at = 0;
  const near = () => tokens.slice(Math.max(0, at - 12), at + 6).join(' ');
  const stop = (why: string): never => {
    throw new Error(`audit: ${why} near ${near()}`);
  };
  const accept = (s: string) => tokens[at] === s && (at++, true);
  const expectToken = (s: string) => accept(s) || stop(`no ${s}`);

  const type = (): string => {
    const name = tokens[at++];
    if (!accept('<')) return name;
    let s = `${name}<`;
    while (!accept('>')) {
      if (accept(',')) s += ', ';
      else if (tokens[at] === '>>') tokens.splice(at, 1, '>', '>');
      else if (/^\d+$/.test(tokens[at])) s += tokens[at++];
      else s += type();
    }
    return `${s}>`;
  };
  const functions = new Map<string, string>();
  const structs = new Map<string, Map<string, string>>();
  const module = new Map<string, string>();
  let depth = 0;
  for (at = 0; at < tokens.length;) {
    if (tokens[at] === 'fn') {
      const name = tokens[at + 1];
      for (let open = 0; at < tokens.length; at++) {
        if (tokens[at] === '(') open++;
        if (tokens[at] === ')' && --open === 0) break;
      }
      at++;
      functions.set(name, accept('->') ? type() : 'nothing');
    } else if (accept('struct')) {
      const members = new Map<string, string>();
      structs.set(tokens[at], members);
      at += 2;
      while (!accept('}')) {
        const name = tokens[at++];
        expectToken(':');
        members.set(name, type());
        accept(',');
      }
    } else if (depth === 0 && (accept('var') || accept('const'))) {
      if (accept('<')) while (!accept('>')) at++;
      const name = tokens[at++];
      if (accept(':')) module.set(name, type());
    } else {
      if (tokens[at] === '{') depth++;
      if (tokens[at] === '}') depth--;
      at++;
    }
  }

  at = 0;
  const scopes: Map<string, string>[] = [module];
  /** For every open brace, the scopes that end with it: a loop's body closes its head's too. */
  const braces: number[] = [];
  let head = false;
  const declare = (name: string, t: string) => scopes[scopes.length - 1].set(name, t);
  const lookup = (name: string) => scopes.findLast((s) => s.has(name))?.get(name);
  const element = (t: string) =>
    /^vec/.test(t)
      ? { i: 'i32', u: 'u32', f: 'f32' }[t[4]]!
      : (/^array<(.*?)(?:, \d+)?>$/.exec(t)?.[1] ?? stop(`an index into ${t}`));

  const call = (name: string): string => {
    const args: string[] = [];
    while (!accept(')')) {
      args.push(expression(0));
      accept(',');
    }
    const user = functions.get(name);
    if (user) return user;
    if (structs.has(name) || name.startsWith('array<')) return name;
    if (/^ex[A-Z]/.test(name)) {
      if (name === 'exUnpack4x8unorm') return 'vec4f';
      if (name === 'exUnpack2x16float') return 'vec2f';
      if (name === 'exPack4x8unorm') return 'u32';
      const width = Number(/(?:Atan2|Exp2|Log2|V)?([234]?)$/.exec(name)![1] || 1);
      const wide = name === 'exCross' ? 'vec3f' : width === 1 ? 'f32' : `vec${width}f`;
      for (const t of args)
        if (t !== wide && !(wide === 'f32' && t === 'float'))
          found.push(`${name}(${t}): ${near()}`);
      return /^ex(Dot|Length|Distance)/.test(name) ? 'f32' : wide;
    }
    if (!NATIVE.test(name)) found.push(`${name}: ${near()}`);
    if (/^(vec|[iuf]32|bool)/.test(name)) return name;
    if (name === 'any' || name === 'all') return 'bool';
    if (name === 'dot') {
      if (FLOATS.test(args[0])) found.push(`dot(${args[0]}): ${near()}`);
      return element(args[0]);
    }
    const typed = name === 'select' ? args.slice(0, 2) : args;
    return typed.find((t) => t !== 'int' && t !== 'float') ?? args[0];
  };

  const unary = (): string => {
    const s = tokens[at++];
    if (s === '-' || s === '!' || s === '~') return unary();
    if (s === '&') return `ptr ${unary()}`;
    if (s === '*') return unary().slice(4);
    let t: string;
    if (s === '(') {
      t = expression(0);
      expectToken(')');
    } else if (/^\d/.test(s)) {
      const float = /[.e]/.test(s);
      if (float && Math.fround(Number(s)) !== Number(s)) found.push(`the literal ${s}`);
      t = float ? 'float' : s.endsWith('u') ? 'u32' : 'int';
    } else if (s === 'true' || s === 'false') t = 'bool';
    else if (s === 'bitcast') {
      expectToken('<');
      t = type();
      expectToken('>');
      expectToken('(');
      call('bitcast');
    } else if (tokens[at] === '<' && s === 'array') {
      at--;
      const name = type();
      expectToken('(');
      t = call(name);
    } else if (accept('(')) t = call(s);
    else t = lookup(s) ?? stop(`no type for ${s}`);
    for (;;) {
      if (accept('[')) {
        expression(0);
        expectToken(']');
        t = element(t);
      } else if (accept('.')) {
        const member = tokens[at++];
        t =
          structs.get(t)?.get(member) ??
          (member.length === 1 ? element(t) : `vec${member.length}${t[4]}`);
      } else return t;
    }
  };

  const LEVELS = ['||', '&&', '|', '^', '&', '== !=', '< <= > >=', '<< >>', '+ -', '* / %'];
  const levelOf = (op: string) => LEVELS.findIndex((l) => l.split(' ').includes(op));
  function expression(least: number): string {
    let a = unary();
    for (;;) {
      const op = tokens[at];
      const level = levelOf(op);
      if (level < least) return a;
      at++;
      const b = expression(level + 1);
      if (level >= 8 && !(INTEGERS.test(a) && INTEGERS.test(b)))
        found.push(`${a} ${op} ${b}: ${near()}`);
      if (level <= 1 || level === 5 || level === 6) a = 'bool';
      else if (a === 'int' || (/^vec/.test(b) && level >= 8)) a = b;
    }
  }

  while (at < tokens.length) {
    const s = tokens[at++];
    if (s === '@') {
      at++;
      if (accept('(')) while (!accept(')')) at++;
    } else if (s === 'struct') while (!accept('}')) at++;
    else if (s === 'fn') {
      scopes.length = 1;
      scopes.push(new Map());
      at += 2;
      while (!accept(')')) {
        if (accept('@')) at += 4;
        const name = tokens[at++];
        expectToken(':');
        const t = type();
        declare(name, t.startsWith('ptr') ? `ptr ${t.slice(14, -1)}` : t);
        accept(',');
      }
      if (accept('->')) type();
    } else if (s === '{') {
      scopes.push(new Map());
      braces.push(head ? 2 : 1);
      head = false;
    } else if (s === '}') scopes.length -= braces.pop()!;
    else if (s === 'for') {
      scopes.push(new Map());
      head = true;
      expectToken('(');
    } else if (s === 'var' || s === 'let' || s === 'const') {
      if (accept('<')) while (!accept('>')) at++;
      const name = tokens[at++];
      const stated = accept(':') ? type() : undefined;
      const t = accept('=') ? expression(0) : undefined;
      declare(name, stated ?? (t === 'int' ? 'i32' : t === 'float' ? 'f32' : t!));
    } else if (s === 'if' || s === 'while') expression(0);
    else if (s === 'return') {
      if (tokens[at] !== ';') expression(0);
    } else if (s === '_') at++;
    else if (![';', ')', 'else', 'break', 'continue'].includes(s)) {
      at--;
      const t = expression(0);
      const op = tokens[at];
      if (/^(<<|>>|[-+*/%&|^])?=$/.test(op)) {
        at++;
        if (op !== '=' && FLOATS.test(t)) found.push(`${t} ${op}: ${near()}`);
        expression(0);
      } else if (op === '++' || op === '--') at++;
    }
  }
  return found;
}

const IO = '@group(0) @binding(0) var<storage, read_write> out: array<f32>;\n';
/** A kernel round these statements, with a, b, c as f32, v, w as vec3f and i, u as integers. */
const kernel = (body: string, module = '') => `${IO}${module}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  var a = out[0]; var b = out[1]; var c = out[2];
  var v = vec3f(a, b, c); var w = v.zyx;
  var i = i32(gid.x); var u = gid.y; var q = 0.0;
${body}
}`;
/** The output's lines past the frame of `kernel`. */
function rewrite(body: string, module = ''): string {
  const { code } = exactWgsl(kernel(body, module));
  expect(audit(code)).toEqual([]);
  const lines = code.split('\n').map((l) => l.trim());
  return lines.slice(lines.indexOf('var q = 0.0;') + 1, -2).join('\n');
}
/** The rewritten text of an expression of type f32 (or another). */
const expr = (e: string, module = '') =>
  rewrite(`let r = ${e};`, module).slice('let r = '.length, -1);

describe('the audit of the output', () => {
  it('finds what a rewriter could leave behind', () => {
    const bad = (body: string) => audit(kernel(body)).length;
    expect(bad('')).toBe(0);
    for (const s of [
      'q = a + b;',
      'q = -a * 2.0;',
      'q += a;',
      'v = v / a;',
      'v = a * v;',
      'q = v.x - w[1];',
      'q = sqrt(a);',
      'q = min(a, fract(b));',
      'q = dot(v, w);',
      'q = 0.1;',
      'let f = f32(i) * a;',
      'for (var x = 0.0; x < 1.0; x += 0.5) { }',
      'if (a * b > 0.0) { }',
      'q = select(0.0, 1.0, a > b) * a;',
      'q = out[i + 1] % b;',
      'v = exAdd3(v, a);',
    ])
      expect(bad(s), s).toBe(1);
    for (const s of [
      'i = i * 2 + 1;',
      'u ^= u >> 3u;',
      'q = f32(i % 3 - 1);',
      'q = max(-a, abs(b));',
    ])
      expect(bad(s), s).toBe(0);
  });
});

describe('exactWgsl: expressions', () => {
  it('keeps precedence and associativity', () => {
    expect(expr('a - b - c')).toBe('exSub(exSub(a, b), c)');
    expect(expr('a - (b - c)')).toBe('exSub(a, exSub(b, c))');
    expect(expr('a * b + c * q')).toBe('exAdd(exMul(a, b), exMul(c, q))');
    expect(expr('a + b * c')).toBe('exAdd(a, exMul(b, c))');
    expect(expr('-a * b')).toBe('exMul(-a, b)');
    expect(expr('-(a * b)')).toBe('-exMul(a, b)');
    expect(expr('a - -b')).toBe('exSub(a, -b)');
    expect(expr('a / b / c')).toBe('exDiv(exDiv(a, b), c)');
    expect(expr('a / b * c')).toBe('exMul(exDiv(a, b), c)');
    expect(expr('a * b < c + q && !(a > b)')).toBe('(exMul(a, b) < exAdd(c, q)) && (!(a > b))');
  });

  it('leaves integers native, with their grouping', () => {
    expect(expr('i - 3 - i * 2')).toBe('(i - 3) - (i * 2)');
    expect(expr('(i / 3) % 3 - 1')).toBe('((i / 3) % 3) - 1');
    expect(expr('i32((u >> 8u) & 0xffu)')).toBe('i32((u >> 8u) & 255u)');
    expect(expr('u << 3')).toBe('u << 3u');
    expect(expr('i - -1')).toBe('i - (-1)');
    expect(expr('vec3u(u) * 1664525u + 1013904223u')).toBe('(vec3u(u) * 1664525u) + 1013904223u');
    expect(expr('dot(vec2i(i, 1), vec2i(2))')).toBe('dot(vec2i(i, 1), vec2i(2))');
    expect(rewrite('var k = gid; k.x += k.y * k.z; k ^= k >> vec3u(16u);')).toBe(
      'var k = gid;\nk.x += k.y * k.z;\nk ^= k >> vec3u(16u);',
    );
  });

  it('splats a scalar beside a vector', () => {
    expect(expr('v * a')).toBe('exMul3(v, vec3f(a))');
    expect(expr('a * v')).toBe('exMul3(vec3f(a), v)');
    expect(expr('v - 1.5')).toBe('exSub3(v, vec3f(1.5))');
    expect(expr('v.xy / (a + b)')).toBe('exDiv2(v.xy, vec2f(exAdd(a, b)))');
    expect(expr('v * R', 'const R: f32 = 0.1;\n')).toBe('exMul3(v, vec3f(R))');
    expect(expr('vec4f(v, a) + vec4f(a)')).toBe('exAdd4(vec4f(v, a), vec4f(a))');
    expect(expr('vec3f(vec3i(i))')).toBe('vec3f(vec3i(i))');
    expect(expr('vec3<f32>(a, 0, 1)')).toBe('vec3f(a, 0.0, 1.0)');
  });

  it('calls the library for the builtins that round', () => {
    expect(expr('mix(v, w, 0.5)')).toBe('exMix3(v, w, vec3f(0.5))');
    expect(expr('mix(a, b, c)')).toBe('exMix(a, b, c)');
    expect(expr('dot(v, w) * length(v.xz)')).toBe('exMul(exDot3(v, w), exLength2(v.xz))');
    expect(expr('normalize(cross(v, w))')).toBe('exNormalize3(exCross(v, w))');
    expect(expr('distance(v, w)')).toBe('exDistance3(v, w)');
    expect(expr('pow(atan2(a, b), 2)')).toBe('exPow(exAtan2(a, b), 2.0)');
    expect(expr('smoothstep(0, b, a)')).toBe('exSmoothstep(0.0, b, a)');
    expect(expr('unpack2x16float(u).y')).toBe('exUnpack2x16float(u).y');
    expect(expr('unpack4x8unorm(u) * a')).toBe('exMul4(exUnpack4x8unorm(u), vec4f(a))');
    expect(expr('pack4x8unorm(vec4f(v, 1.0))')).toBe('exPack4x8unorm(vec4f(v, 1.0))');
    // exExp2 and its like are other functions of a scalar.
    expect(expr('exp(v.xy)')).toBe('exExpV2(v.xy)');
    expect(expr('exp2(a)')).toBe('exExp2(a)');
    expect(expr('fract(v)')).toBe('exFract3(v)');
  });

  it('multiplies by the folded inverse where the edges of a smoothstep are constant', () => {
    expect(expr('smoothstep(0, 1.5, a)')).toBe(`exRamp(0.0, ${Math.fround(1 / 1.5)}, a)`);
    // Falling, and with each step rounded to f32.
    const [lo, hi] = [Math.fround(0.9), Math.fround(0.2)];
    const inverse = Math.fround(1 / Math.fround(hi - lo));
    expect(expr('smoothstep(LO, 0.2, a)', 'const LO: f32 = 0.9;\n')).toBe(
      `exRamp(LO, ${inverse}, a)`,
    );
    expect(expr('smoothstep(vec2f(0, 1), vec2f(2, 5), v.xy)')).toBe(
      'exRamp2(vec2f(0.0, 1.0), vec2f(0.5, 0.25), v.xy)',
    );
    // A step stays what the library makes of it.
    expect(expr('smoothstep(2.0, 2.0, a)')).toBe('exSmoothstep(2.0, 2.0, a)');
    expect(expr('smoothstep(3e38 + 300.0, 3e38 - 300.0, a)')).toMatch(/^exSmoothstep\(/);
  });

  it('calls only what the library has', () => {
    const all: string[] = [];
    for (const [n, x] of [1, 2, 3, 4].map((n) => [n, n === 1 ? 'a' : `vec${n}f(a)`] as const)) {
      const one = 'sqrt inverseSqrt exp exp2 log log2 sin cos tan asin acos atan fract length';
      for (const f of one.split(' ')) all.push(`${f}(${x})`);
      for (const f of ['pow', 'atan2', 'distance']) all.push(`${f}(${x}, ${x})`);
      for (const f of ['mix', 'smoothstep']) all.push(`${f}(${x}, ${x}, ${x})`);
      for (const op of '+-*/%') all.push(`${x} ${op} ${x}`);
      if (n > 1) all.push(`dot(${x}, ${x})`, `normalize(${x})`);
    }
    all.push('cross(v, w)', 'unpack4x8unorm(u)', 'unpack2x16float(u)', 'pack4x8unorm(vec4f(a))');
    const { code, uses } = exactWgsl(kernel(all.map((e, k) => `let r${k} = ${e};`).join('\n')));
    expect(audit(code)).toEqual([]);
    expect(uses).toEqual([...new Set(uses)].sort());
    expect(uses.length).toBeGreaterThan(80);
    expect(uses.filter((name) => !EXACT_NAMES.includes(name))).toEqual([]);
    expect([...new Set(code.match(/\bex[A-Z]\w*/g))].sort()).toEqual(uses);
  });

  it('leaves the exact builtins native', () => {
    expect(expr('select(a, 1, a > b)')).toBe('select(a, 1.0, a > b)');
    expect(expr('select(1, 0, a >= 0)')).toBe('select(1, 0, a >= 0.0)');
    expect(expr('clamp(floor(v), vec3f(0), w)')).toBe('clamp(floor(v), vec3f(0.0), w)');
    expect(expr('any(v.xy < vec2f(-a))')).toBe('any(v.xy < vec2f(-a))');
    expect(expr('step(a, 1) + sign(b)')).toBe('exAdd(step(a, 1.0), sign(b))');
    expect(expr('bitcast<f32>(u) + bitcast<vec3f>(gid).x')).toBe(
      'exAdd(bitcast<f32>(u), bitcast<vec3f>(gid).x)',
    );
  });

  it('gives a remainder of f32 a function of its own', () => {
    const { code, uses } = exactWgsl(kernel('q = (a * b) % 3.0;'));
    expect(audit(code)).toEqual([]);
    expect(code).toContain('q = exactRemainder(exMul(a, b), 3.0);');
    expect(code).toContain('return exSub(a, exMul(b, trunc(exDiv(a, b))));');
    expect(uses).toEqual(['exDiv', 'exMul', 'exSub']);
  });
});

describe('exactWgsl: constants', () => {
  it('folds abstract floats in doubles and rounds once', () => {
    expect(expr('a * (1.0 - 0.2)')).toBe('exMul(a, 0.800000011920929)');
    // A pair whose sum shows whether the terms were rounded before it.
    const once = Math.fround(0.1 + 0.6);
    const twice = Math.fround(Math.fround(0.1) + Math.fround(0.6));
    expect(once).not.toBe(twice);
    expect(expr('a + (0.1 + 0.6)')).toBe(`exAdd(a, ${once})`);
    expect(expr('a + (0.1 + 0.6f)')).toBe(`exAdd(a, ${twice})`);
    const module = 'const X = 0.1;\nconst Y: f32 = 0.6;\n';
    expect(expr('a + (X + 0.6)', module)).toBe(`exAdd(a, ${once})`);
    expect(expr('a + (X + Y)', module)).toBe(`exAdd(a, ${twice})`);
  });

  it('prints every f32 as its exact value', () => {
    expect(expr('0.1')).toBe('0.10000000149011612');
    expect(expr('1')).toBe('1');
    expect(expr('vec2f(1, 2.5)')).toBe('vec2f(1.0, 2.5)');
    expect(expr('3.4e38')).toBe('3.3999999521443642e+38');
    expect(expr('1e-40 + a')).toBe('exAdd(0.0, a)');
    expect(expr('1e-31 + a')).toBe('exAdd(0.0, a)');
    expect(expr('1e-30 + a')).toBe(`exAdd(${Math.fround(1e-30)}, a)`);
    expect(expr('-0.0')).toBe('0.0');
    expect(expr('a - 1e-9')).toBe('exSub(a, 9.999999717180685e-10)');
    expect(expr('vec3f(0.1)')).toBe('vec3f(0.10000000149011612)');
  });

  it('folds through module constants, conversions and integers', () => {
    const module = 'const N: i32 = 3 * 2 - 1;\nconst Q: f32 = 0.785398163397448;\n';
    expect(expr('a * (2.0 * Q / f32(N))', module)).toBe(
      `exMul(a, ${Math.fround(Math.fround(2 * Math.fround(0.785398163397448)) / 5)})`,
    );
    expect(expr('f32(256u) * a', module)).toBe('exMul(256.0, a)');
    expect(expr('i % N', module)).toBe('i % N');
    expect(expr('i % (N - 1)', module)).toBe('i % 4');
    expect(expr('-7 / 2 + i')).toBe('(-3) + i');
    expect(expr('u + (0xffffffffu * 2u + 3u)')).toBe('u + 1u');
    expect(expr('sqrt(2.0) * a')).toBe(`exMul(${Math.fround(Math.SQRT2)}, a)`);
    expect(expr('max(0.1, 0.2) + a')).toBe('exAdd(0.20000000298023224, a)');
    expect(exactWgsl(kernel('i = N;', module)).code).toContain('const N: i32 = 5;');
  });

  it('indexes a constant array by constants and at run time', () => {
    const module =
      'const K = array<vec4f, 2>(vec4f(0.1, 2, 3, 4), vec4f(5.0));\nconst Z = K[0].x;\n';
    expect(expr('K[1].y * a', module)).toBe('exMul(5.0, a)');
    expect(expr('K[i * 2 + 1].xyz', module)).toBe('K[(i * 2) + 1].xyz');
    expect(expr('Z + a', module)).toBe('exAdd(Z, a)');
    expect(exactWgsl(kernel('q = K[i].x;', module)).code).toContain(
      'const K: array<vec4f, 2> = array<vec4f, 2>(vec4f(0.10000000149011612, 2.0, 3.0, 4.0), vec4f(5.0));',
    );
  });

  it('divides by a power of two by multiplying', () => {
    expect(expr('a / 2.0')).toBe('exMul(a, 0.5)');
    expect(expr('a / f32(64)')).toBe('exMul(a, 0.015625)');
    expect(expr('v / 0.25')).toBe('exMul3(v, vec3f(4.0))');
    expect(expr('v.xy / vec2f(2, -8)')).toBe('exMul2(v.xy, vec2f(0.5, -0.125))');
    expect(expr('a / 3.0')).toBe('exDiv(a, 3.0)');
    expect(expr('2.0 / a')).toBe('exDiv(2.0, a)');
    expect(expr('v.xy / vec2f(2, 3)')).toBe('exDiv2(v.xy, vec2f(2.0, 3.0))');
  });

  it('calls the library at run time where a constant argument needs it, but not in a constant', () => {
    expect(expr('log(a) / log(0.86)')).toBe('exDiv(exLog(a), exLog(0.8600000143051147))');
    const module = 'const L: f32 = log(2.0);\n';
    expect(() => rewrite('q = L;', module)).toThrow(/line 2: the constant L does not fold/);
    // Out of reach, it does no harm.
    expect(rewrite('q = a;', module)).toBe('q = a;');
  });

  it('refuses constants that are out of range', () => {
    expect(() => expr('a + 1e39')).toThrow(/line \d+: .*range/);
    expect(() => expr('1.0 / (2.0 - 2.0)')).toThrow(/division by zero/);
    expect(() => expr('u + 5000000000')).toThrow(/range/);
    expect(() => expr('u + 1.5')).toThrow(/a float constant where u32/);
  });
});

describe('exactWgsl: statements', () => {
  it('turns compound assignments into calls', () => {
    expect(rewrite('q += a * b;')).toBe('q = exAdd(q, exMul(a, b));');
    expect(rewrite('q *= q * a;')).toBe('q = exMul(q, exMul(q, a));');
    expect(rewrite('q /= 4.0; q -= 1;')).toBe('q = exMul(q, 0.25);\nq = exSub(q, 1.0);');
    expect(rewrite('v *= a;')).toBe('v = exMul3(v, vec3f(a));');
    expect(rewrite('v.y += a;')).toBe('v.y = exAdd(v.y, a);');
    expect(rewrite('v[i] -= a;')).toBe('v[i] = exSub(v[i], a);');
    expect(rewrite('out[u * 2u + 1u] += a;')).toBe(
      'out[(u * 2u) + 1u] = exFlush(exAdd(out[(u * 2u) + 1u], a));',
    );
    expect(rewrite('i += 2; i <<= 1;')).toBe('i += 2;\ni <<= 1u;');
  });

  it('evaluates an index that calls a function once', () => {
    const module = 'var<private> n: i32;\nfn next() -> i32 { n++; return n; }\n';
    expect(rewrite('out[next()] += a;', module)).toBe(
      '{ let exactAt0 = next(); out[exactAt0] = exFlush(exAdd(out[exactAt0], a)); }',
    );
    expect(rewrite('out[next()] = a;', module)).toBe('out[next()] = exFlush(a);');
    expect(() => rewrite('for (; a < b; out[next()] += a) { }', module)).toThrow(/line 10: .*for/);
  });

  it('settles the bits of a zero where they are read', () => {
    expect(rewrite('out[1] = select(-1.0, 0.0, a > b);')).toBe(
      'out[1] = exFlush(select(-1.0, 0.0, a > b));',
    );
    expect(rewrite('out[1] = a * b; out[2] = 1; q = -a;')).toBe(
      'out[1] = exMul(a, b);\nout[2] = 1.0;\nq = -a;',
    );
    // A sum is -0 where both of its terms are.
    expect(rewrite('u = bitcast<u32>(min(a, 0)); u = bitcast<u32>(a + b);')).toBe(
      'u = bitcast<u32>(exFlush(min(a, 0.0)));\nu = bitcast<u32>(exFlush(exAdd(a, b)));',
    );
    const module = `struct S { k: u32, f: f32 }
@group(0) @binding(1) var<storage, read_write> s: array<S>;
@group(0) @binding(2) var<storage, read_write> r: array<vec4f>;
`;
    expect(rewrite('r[i] = vec4f(v, 0); r[i] = vec4f(a * v, 0); s[i].f = a;', module)).toBe(
      'r[i] = exFlush4(vec4f(v, 0.0));\nr[i] = vec4f(exMul3(vec3f(a), v), 0.0);\ns[i].f = exFlush(a);',
    );
    // A buffer's name may be a local's too.
    expect(rewrite('var r = v; r.x = a;', module)).toBe('var r = v;\nr.x = a;');
    expect(() => rewrite('s[i] = S(1, a);', module)).toThrow(/S written whole into storage/);
  });

  it('keeps control flow', () => {
    expect(rewrite('for (var x = 0.0; x < 1.0; x += 0.1) { if (x > a) { break; } q += x; }')).toBe(
      [
        'for (var x = 0.0; x < 1.0; x = exAdd(x, 0.10000000149011612)) {',
        'if (x > a) {',
        'break;',
        '}',
        'q = exAdd(q, x);',
        '}',
      ].join('\n'),
    );
    expect(rewrite('var k = 0u; for (; k + 1u < u; k++) { continue; }')).toBe(
      'var k = 0u;\nfor (; (k + 1u) < u; k++) {\ncontinue;\n}',
    );
    expect(rewrite('if (a > b) { q = a; } else if (a < b) { q = b; } else { return; }')).toBe(
      'if (a > b) {\nq = a;\n} else if (a < b) {\nq = b;\n} else {\nreturn;\n}',
    );
    expect(rewrite('while (q < a) { q = q + 1; }')).toBe('while (q < a) {\nq = exAdd(q, 1.0);\n}');
  });

  it('resolves shadowed names to the innermost declaration', () => {
    // The kernels have locals named floor, length, round and half, and buffers named h and w.
    const module = 'const N: f32 = 2.0;\nfn f(N: i32) -> i32 { return N * 3; }\n';
    expect(rewrite('{ let N = i; let r = N * N; } let s = N * a; i = f(i);', module)).toBe(
      '{\nlet N = i;\nlet r = N * N;\n}\nlet s = exMul(N, a);\ni = f(i);',
    );
    expect(
      rewrite('let r = floor(a); { let floor = v; let s = floor * a; } let t = floor(b);'),
    ).toBe(
      'let r = floor(a);\n{\nlet floor = v;\nlet s = exMul3(floor, vec3f(a));\n}\nlet t = floor(b);',
    );
    expect(rewrite('{ let a = i; let r = a + a; { let a = a > 1; } } q = a + a;')).toBe(
      '{\nlet a = i;\nlet r = a + a;\n{\nlet a = a > 1;\n}\n}\nq = exAdd(a, a);',
    );
    expect(rewrite('for (var a = 0; a < 3; a++) { i += a * a; } q = a * a;')).toBe(
      'for (var a = 0; a < 3; a++) {\ni += a * a;\n}\nq = exMul(a, a);',
    );
    expect(() => rewrite('let floor = a; q = floor(b);')).toThrow(/line 8: floor is a variable/);
  });

  it('types structs, arrays of vectors, pointers and nested calls', () => {
    const module = `struct In { p: vec3f, k: i32, }
struct Out { inner: In, sum: array<vec2f, 3>, };
var<private> T: array<vec3f, 2> = array<vec3f, 2>(vec3f(1, 0, 0), vec3f(0.1));
fn make(p: vec3f, k: i32) -> Out { var o: Out; o.inner = In(p, k); o.sum[1] = p.xy; return o; }
fn grow(best: ptr<function, vec4f>, by: f32) { if (by > (*best).x) { *best = *best * by; } }
`;
    expect(rewrite('var o = make(v * a, 2); q = o.inner.p.x + o.sum[i].y;', module)).toBe(
      'var o = make(exMul3(v, vec3f(a)), 2);\nq = exAdd(o.inner.p.x, o.sum[i].y);',
    );
    expect(rewrite('var o = make(T[i] + v, i * 2); o.sum[o.inner.k] += v.xy;', module)).toBe(
      'var o = make(exAdd3(T[i], v), i * 2);\no.sum[o.inner.k] = exAdd2(o.sum[o.inner.k], v.xy);',
    );
    expect(rewrite('var b4 = vec4f(0.0); grow(&b4, a + b);', module)).toBe(
      'var b4 = vec4f(0.0);\ngrow(&b4, exAdd(a, b));',
    );
    const { code } = exactWgsl(kernel('var b4 = vec4f(a); grow(&b4, 1);', module));
    expect(audit(code)).toEqual([]);
    expect(code).toContain('*best = exMul4(*best, vec4f(by));');
    expect(code).toContain('grow(&b4, 1.0);');
    expect(code).not.toContain('struct');
  });
});

describe('exactWgsl: the module', () => {
  const source = `const USED: f32 = 1.5; const UNUSED: f32 = 2.5;
struct S { a: f32 } struct Never { a: f32 }
@group(0) @binding(1) var<storage, read> x: array<S>;
@group(0) @binding(5) var<storage, read> unread: array<f32>;
@group(1) @binding(9) var<storage, read> other: array<f32>;
@group(0) @binding(0) var<storage, read_write> y: array<f32>;
var<private> p: f32 = 0.0;
fn helper(k: u32) -> f32 { return x[k].a * USED; }
fn never() -> f32 { return unread[0] + p + UNUSED + other[0]; }
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) gid: vec3u) { y[gid.x] = helper(gid.x); }
@compute @workgroup_size(8, 8) fn second() { y[0] = never(); }
`;

  it('keeps what the entry point reaches and nothing else', () => {
    const { code, zeroBinding, uses } = exactWgsl(source);
    expect(code).toBe(`@group(0) @binding(6) var<uniform> exactZero: vec4u;
const USED: f32 = 1.5;
struct S {
  a: f32,
}
@group(0) @binding(1) var<storage, read> x: array<S>;
@group(0) @binding(0) var<storage, read_write> y: array<f32>;
fn helper(k: u32) -> f32 {
  return exMul(x[k].a, USED);
}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) gid: vec3u) {
  _ = exactZero.x;
  y[gid.x] = exFlush(helper(gid.x));
}
`);
    expect(zeroBinding).toBe(6);
    expect(uses).toEqual(['exFlush', 'exMul']);
    const second = exactWgsl(source, { entry: 'second' });
    expect(second.zeroBinding).toBe(6);
    expect(second.uses).toEqual(['exAdd', 'exFlush']);
    expect(second.code).toContain('@compute @workgroup_size(8, 8) fn second()');
    expect(second.code).toContain('@group(1) @binding(9)');
    expect(second.code).not.toContain('helper');
  });

  it('gives the same text every time', () => {
    expect(exactWgsl(source)).toEqual(exactWgsl(source));
    expect(() => exactWgsl(source, { entry: 'third' })).toThrow(/no function third/);
  });

  it('refuses what it does not know, by line', () => {
    const refused = (body: string, message: RegExp, module = '') =>
      expect(() => exactWgsl(kernel(body, module)), body).toThrow(message);
    // The body starts at line 8 of the module.
    refused('q = fma(a, b, c);', /line 8: the function fma is not supported/);
    refused('\nq = nothing(a);', /line 9: the function nothing/);
    refused('q = nothing;', /line 8: nothing is not a value/);
    refused('q = i;', /line 8: i32 where f32/);
    refused('q = a + i;', /line 8: operands of types f32, i32/);
    refused('q = v * w.xy;', /line 8: vec3f \* vec2f/);
    refused('q = dot(v, w.xy);', /line 8: dot of/);
    refused('q = v.q;', /line 8: \.q of vec3f/);
    refused('q = v.xy.z;', /line 8: \.z of vec2f/);
    refused('switch (i) { default { } }', /line 8: the statement switch/);
    refused('loop { break; }', /line 8: the statement loop/);
    refused('let m = mat3x3<f32>();', /line 8: the type mat3x3<f32>/);
    refused('let m = vec3(a, b, c);', /line 8: the function vec3/);
    refused('q = 1.0h;', /line 8: f16/);
    refused('q = 0x1.8p1;', /line 8: the number 0x1\./);
    refused('q = a & 1u;', /line 8/);
    refused('i = i & 1 + 2;', /line 8/);
    refused('let r = a < b < c;', /line 8/);
    refused('let r = a < b && b < c || c < a;', /line 8/);
    refused('if (a) { }', /line 8: a condition of type f32/);
    refused('let exAdd = a;', /line 8: the name exAdd is reserved/);
    refused('let vec3f = a;', /line 8: the name vec3f is reserved/);
    refused('q = a $ b;', /line 8: unexpected character/);
    refused('/* q = a;', /comment that does not end/);
    refused('q = a', /line \d+: expected/);
    refused('', /line 2: mix hides/, 'fn mix(a: f32) -> f32 { return a; }\n');
    refused('', /line 2: "override" is not supported/, 'override X: f32 = 1.0;\n');
    refused('', /line 2: "alias" is not supported/, 'alias F = f32;\n');
    refused('q = A;', /line 2: the constant A is defined by itself/, 'const A = B; const B = A;\n');
    refused('i = i32(t[0]);', /the type atomic/, 'var<workgroup> t: array<atomic<u32>, 4>;\n');
  });
});

describe('exactWgsl: the kernels’ own sources', () => {
  const modules: Record<string, string> = {
    'the face and grid functions': `${FACE_WGSL}${gridWgsl(64)}${gridWgsl(32, 't_')}${LINEAR_ID_WGSL}
@group(0) @binding(0) var<storage, read> src: array<f32>;
@group(0) @binding(1) var<storage, read_write> dst: array<f32>;
${bicubicSamplerWgsl('sampleSrc', 'src', 't_')}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let id = linearId(gid, nwg);
  if (id >= CELL_COUNT) { return; }
  let d = cellDir(i32(id));
  let uv = projectToFace(d, dirFace(d));
  dst[id] = sampleSrc(cellFace(dirCell(d)), uv.x, uv.y) + f32(neighbor(i32(id), 3) + t_neighbor(0, 1));
}`,
    'the noise functions': `${NOISE_WGSL}
@group(0) @binding(0) var<storage, read> perm: array<u32>;
@group(0) @binding(1) var<storage, read_write> dst: array<f32>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let q = vec3f(gid) * 0.37;
  dst[gid.x] = fbm3(q, 0u, 4, 2.0, 0.5) + ridged3(q, 512u, 3, 2.1, 0.45);
}`,
  };
  for (const [name, source] of Object.entries(modules))
    it(`leaves no native float operation in ${name}`, () => {
      expect(audit(source).length).toBeGreaterThan(20);
      const { code, uses } = exactWgsl(source);
      expect(audit(code)).toEqual([]);
      expect(uses).toContain('exMul');
      expect(uses.filter((use) => !EXACT_NAMES.includes(use))).toEqual([]);
    });

  it('rewrites the Catmull-Rom sampler term by term', () => {
    const { code } = exactWgsl(modules['the face and grid functions']);
    expect(code).toContain(
      'return exNormalize3(exAdd3(exAdd3(FACE_NORMAL[face], exMul3(vec3f(su), FACE_U[face])), exMul3(vec3f(sv), FACE_V[face])));',
    );
    expect(code).toContain('const QUARTER_PI: f32 = 0.7853981852531433;');
  });
});

describe('the stages before the rivers', () => {
  // CI has no GPU to take the fingerprints of tests/gpu/exact*.test.ts, so this guards them there.
  const read = (file: string) =>
    readFileSync(new URL(`../src/world/gpu/${file}`, import.meta.url), 'utf8');

  it('compile their kernels exact', () => {
    for (const file of ['detailStage.ts', 'upsample.ts', 'erosion.ts', 'landformMasks.ts']) {
      const text = read(file);
      expect(text, file).toMatch(/exactKernel(Soon)?\(/);
      expect(text, file).not.toMatch(/\.kernel(Soon)?\(|createComputePipeline/);
    }
    // The tile synthesizer: the bare ground is exact but where a comparison asks otherwise.
    // The two that are compiled ahead without it are the drawing kernel's text (no bare level).
    expect(read('tileSynth.ts').match(/gpu\.kernel(Soon)?\([^\n;]*/g)).toEqual([
      "gpu.kernelSoon(tileKernelText(shape, null), 'main', DATA_TILES)] : []),",
      "gpu.kernel(text, 'main', DATA_TILES)",
      "gpu.kernelSoon(this.text, 'main', DATA_TILES)",
      'gpu.kernel(code)',
    ]);
  });
});
