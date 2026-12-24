/**
 * Rewrites a compute kernel's WGSL so that every f32 operation that rounds is a call of the exact
 * library (exactLib.ts), and the kernel gives the same bits on every GPU (D-1010).
 *
 * A shader compiler may fuse a * b + c, reorder a sum and approximate a quotient or a sine, each
 * in its own way. The library's functions leave it no such choice, so the rewriter's one job is to
 * leave no native f32 arithmetic in the kernel. It parses the source, gives every expression its
 * type and prints it again; whatever it does not know, or cannot type, throws an error that names
 * the line.
 *
 * The subset is what the generator's kernels use: scalars and vectors of i32, u32, f32 and bool,
 * arrays, structs, pointers to function variables, `if`, `for`, `while`, compound assignment. No
 * matrices, atomics, textures, f16, `switch`, `loop`, overrides or aliases.
 *
 * The f32 remainder is a function of the module's own, built from the library's.
 *
 * What stays native is exact by itself: negation, comparisons, select, min, max, clamp, abs, sign,
 * floor, ceil, round, trunc, step, bitcast, conversions and everything on integers.
 *
 * One thing about them is open: which zero they give. A compiler may turn select(-1.0, 0.0, c)
 * into a -0 and min(-0.0, 0.0) into either. The library never reads a zero's sign, so a value is
 * settled where its bits leave the arithmetic: on the way into a storage buffer and in a bitcast
 * to an integer, by the library's exFlush, unless it is a result of the library already. A sum
 * is settled too: that of two zeros has their sign.
 *
 * Constant expressions are folded here, since an implementation may evaluate them in a precision
 * of its choice: abstract floats in doubles, f32 with a rounding after every operation, results
 * under the library's least magnitude to 0. Float constants print as the exact f32 value.
 *
 * A smoothstep between constant edges multiplies by their folded inverse distance (`exRamp`).
 */
import { EX_LEAST } from './exactF32';

export interface ExactKernel {
  /** The rewritten module, without the library's text. */
  code: string;
  /** The binding in group 0 of the uniform `exactZero`, a vec4u of zeros. */
  zeroBinding: number;
  /** The library functions the kernel calls, sorted. */
  uses: string[];
}

// ---------------------------------------------------------------------------------------------
// Types

type Kind = 'i32' | 'u32' | 'f32' | 'bool' | 'aint' | 'afloat';
/** A scalar (n = 1) or a vector. `key` names a type uniquely, and is its WGSL text. */
interface NumType {
  k: 'num';
  key: string;
  kind: Kind;
  n: number;
}
interface ArrayType {
  k: 'array';
  key: string;
  of: Type;
  /** Undefined for a runtime array. */
  size: number | undefined;
}
interface StructType {
  k: 'struct';
  key: string;
  decl: StructDecl;
  members: Map<string, Type>;
}
interface PtrType {
  k: 'ptr';
  key: string;
  space: string;
  of: Type;
}
type Type = NumType | ArrayType | StructType | PtrType;

const NUM_TYPES = new Map<string, NumType>();
const SUFFIX: Partial<Record<Kind, string>> = { i32: 'i', u32: 'u', f32: 'f' };
for (const kind of ['i32', 'u32', 'f32', 'bool', 'aint', 'afloat'] as const) {
  for (let n = 1; n <= 4; n++) {
    const key = n === 1 ? kind : kind in SUFFIX ? `vec${n}${SUFFIX[kind]}` : `vec${n}<${kind}>`;
    NUM_TYPES.set(`${kind}${n}`, { k: 'num', key, kind, n });
  }
}
const num = (kind: Kind, n = 1): NumType => NUM_TYPES.get(`${kind}${n}`)!;
/** The predeclared names: f32, vec3f and so on. */
const NAMED_TYPES = new Map<string, NumType>();
for (const kind of ['i32', 'u32', 'f32', 'bool'] as const) {
  for (let n = 1; n <= 4; n++)
    if (n === 1 || kind !== 'bool') NAMED_TYPES.set(num(kind, n).key, num(kind, n));
}
const isAbstract = (t: Type): boolean =>
  t.k === 'num' && (t.kind === 'aint' || t.kind === 'afloat');
const isFloat = (kind: Kind): boolean => kind === 'f32' || kind === 'afloat';

// ---------------------------------------------------------------------------------------------
// Syntax tree

interface TypeNode {
  name: string;
  line: number;
  /** array<of, size>, vecN<of>, ptr<space, of>, bitcast<of>. */
  of?: TypeNode;
  size?: Expr;
  space?: string;
}
type Expr = { line: number } & (
  | { k: 'lit'; kind: Kind; v: number | boolean }
  | { k: 'id'; name: string }
  | { k: 'unary'; op: string; a: Expr }
  | { k: 'binary'; op: string; a: Expr; b: Expr }
  /** `type` for a constructor or bitcast with a template list. */
  | { k: 'call'; name: string; type?: TypeNode; args: Expr[] }
  | { k: 'index'; a: Expr; i: Expr }
  | { k: 'member'; a: Expr; name: string }
);
type Stmt = { line: number } & (
  | { k: 'let' | 'const' | 'var'; name: string; type?: TypeNode; init?: Expr }
  | { k: 'assign'; op: string; a: Expr; b: Expr }
  | { k: 'phony'; b: Expr }
  | { k: 'step'; op: string; a: Expr }
  | { k: 'call'; call: Expr }
  | { k: 'if'; cond: Expr; then: Stmt[]; other?: Stmt[] }
  | { k: 'for'; init?: Stmt; cond?: Expr; update?: Stmt; body: Stmt[] }
  | { k: 'while'; cond: Expr; body: Stmt[] }
  | { k: 'block'; body: Stmt[] }
  | { k: 'return'; a?: Expr }
  | { k: 'break' | 'continue' }
);
interface Attribute {
  name: string;
  line: number;
  args: Expr[];
}
interface Field {
  name: string;
  line: number;
  attributes: Attribute[];
  type: TypeNode;
}
interface DeclBase {
  name: string;
  line: number;
  attributes: Attribute[];
  /** The declaration's text, once the entry point is known to reach it. */
  out?: string;
}
interface StructDecl extends DeclBase {
  k: 'struct';
  members: Field[];
  resolved?: StructType;
}
interface VarDecl extends DeclBase {
  k: 'var';
  template: string[];
  type: TypeNode;
  init?: Expr;
  resolved?: Type;
}
interface ConstDecl extends DeclBase {
  k: 'const';
  type?: TypeNode;
  init: Expr;
  value?: { t: Type; c: Const };
  busy?: boolean;
}
interface FnDecl extends DeclBase {
  k: 'fn';
  params: Field[];
  result?: TypeNode;
  body: Stmt[];
  signature?: { params: Type[]; result: Type | null };
}
type Decl = StructDecl | VarDecl | ConstDecl | FnDecl;

function fail(line: number, message: string): never {
  throw new Error(`exactWgsl: line ${line}: ${message}`);
}

// ---------------------------------------------------------------------------------------------
// Parser

const SPACE = /[ \t\r\n\f\v]+|\/\/[^\n]*/y;
const TOKEN =
  /([A-Za-z_]\w*)|(0[xX][0-9a-fA-F]+[iu]?|(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?[fh]?|\d+[eE][+-]?\d+[fh]?|\d+[iufh]?)|(<<=|>>=|->|&&|\|\||[=!<>+\-*/%&|^]=|\+\+|--|<<|>>|[-+*/%&|^~!<>=(){}[\],;:.@])/y;

interface Token {
  /** i identifier, n number, o operator, e end. */
  k: 'i' | 'n' | 'o' | 'e';
  s: string;
  line: number;
}

function tokenize(source: string): Token[] {
  const out: Token[] = [];
  let at = 0;
  let line = 1;
  const countLines = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (source.charCodeAt(i) === 10) line++;
  };
  while (at < source.length) {
    SPACE.lastIndex = at;
    if (SPACE.test(source)) {
      countLines(at, SPACE.lastIndex);
      at = SPACE.lastIndex;
      continue;
    }
    if (source.startsWith('/*', at)) {
      const from = at;
      let depth = 0;
      do {
        const mark = source.slice(at, at + 2);
        if (mark === '') fail(line, 'a comment that does not end');
        if (mark === '/*') depth++;
        else if (mark === '*/') depth--;
        at += mark === '/*' || mark === '*/' ? 2 : 1;
      } while (depth > 0);
      countLines(from, at);
      continue;
    }
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(source);
    if (!m) fail(line, `unexpected character ${JSON.stringify(source[at])}`);
    at = TOKEN.lastIndex;
    if (m[2] !== undefined && /[\w.]/.test(source[at] ?? ' '))
      fail(line, `the number ${m[2]}${source[at]} is not supported`);
    out.push({ k: m[1] !== undefined ? 'i' : m[2] !== undefined ? 'n' : 'o', s: m[0], line });
  }
  out.push({ k: 'e', s: 'the end of the source', line });
  return out;
}

const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);
const COMPARE = new Set(['==', '!=', '<', '<=', '>', '>=']);
const UNSUPPORTED_STATEMENTS = new Set([
  'switch',
  'loop',
  'discard',
  'continuing',
  'const_assert',
  'case',
  'default',
  'fallthrough',
]);

class Parser {
  private at = 0;
  constructor(private readonly tokens: Token[]) {}

  module(): Decl[] {
    const out: Decl[] = [];
    while (this.peek.k !== 'e') {
      if (this.accept(';')) continue;
      const attributes = this.attributes();
      const { s, line } = this.peek;
      if (s === 'struct') out.push(this.struct(attributes));
      else if (s === 'const') {
        this.at++;
        const name = this.name();
        const type = this.accept(':') ? this.type() : undefined;
        this.expect('=');
        out.push({ k: 'const', name, line, attributes, type, init: this.expression() });
        this.expect(';');
      } else if (s === 'var') {
        this.at++;
        const template: string[] = [];
        if (this.accept('<')) {
          do template.push(this.name());
          while (this.accept(','));
          this.closeTemplate();
        }
        const name = this.name();
        if (!this.accept(':')) fail(line, `the module variable ${name} states no type`);
        const type = this.type();
        const init = this.accept('=') ? this.expression() : undefined;
        this.expect(';');
        out.push({ k: 'var', name, line, attributes, template, type, init });
      } else if (s === 'fn') out.push(this.fn(attributes));
      else fail(line, `${JSON.stringify(s)} is not supported at module scope`);
    }
    return out;
  }

  private get peek(): Token {
    return this.tokens[this.at];
  }
  private accept(s: string): boolean {
    const t = this.tokens[this.at];
    if (t.s !== s || t.k === 'e') return false;
    this.at++;
    return true;
  }
  private expect(s: string): void {
    if (!this.accept(s))
      fail(this.peek.line, `expected ${JSON.stringify(s)}, found ${JSON.stringify(this.peek.s)}`);
  }
  private name(): string {
    const t = this.peek;
    if (t.k !== 'i') fail(t.line, `expected a name, found ${JSON.stringify(t.s)}`);
    this.at++;
    return t.s;
  }
  /** The `>` of a template list, also where the tokenizer joined it to what follows. */
  private closeTemplate(): void {
    const t = this.peek;
    if (t.k === 'o' && t.s.length > 1 && t.s[0] === '>')
      this.tokens[this.at] = { ...t, s: t.s.slice(1) };
    else this.expect('>');
  }

  private attributes(): Attribute[] {
    const out: Attribute[] = [];
    while (this.accept('@')) {
      const line = this.peek.line;
      const name = this.name();
      out.push({ name, line, args: this.accept('(') ? this.list(')') : [] });
    }
    return out;
  }

  private list(end: string): Expr[] {
    const out: Expr[] = [];
    while (!this.accept(end)) {
      out.push(this.expression());
      if (!this.accept(',')) {
        this.expect(end);
        break;
      }
    }
    return out;
  }

  private fields(end: string): Field[] {
    const out: Field[] = [];
    while (!this.accept(end)) {
      const attributes = this.attributes();
      const line = this.peek.line;
      const name = this.name();
      this.expect(':');
      out.push({ name, line, attributes, type: this.type() });
      if (!this.accept(',')) {
        this.expect(end);
        break;
      }
    }
    return out;
  }

  private struct(attributes: Attribute[]): StructDecl {
    const line = this.peek.line;
    this.at++;
    const name = this.name();
    this.expect('{');
    return { k: 'struct', name, line, attributes, members: this.fields('}') };
  }

  private fn(attributes: Attribute[]): FnDecl {
    const line = this.peek.line;
    this.at++;
    const name = this.name();
    this.expect('(');
    const params = this.fields(')');
    let result: TypeNode | undefined;
    if (this.accept('->')) {
      if (this.peek.s === '@') fail(this.peek.line, 'an attribute on a result is not supported');
      result = this.type();
    }
    return { k: 'fn', name, line, attributes, params, result, body: this.block() };
  }

  private type(): TypeNode {
    const line = this.peek.line;
    const node: TypeNode = { name: this.name(), line };
    if (this.accept('<')) this.template(node);
    return node;
  }

  /** What follows the `<` of a type's template list. */
  private template(node: TypeNode): void {
    if (node.name === 'ptr') {
      node.space = this.name();
      this.expect(',');
    }
    node.of = this.type();
    // The size may be an expression, but not one with a bare `>`.
    if (node.name === 'array' && this.accept(',') && !this.peek.s.startsWith('>'))
      node.size = this.additive();
    this.accept(',');
    this.closeTemplate();
  }

  private block(): Stmt[] {
    this.expect('{');
    const out: Stmt[] = [];
    while (!this.accept('}')) {
      if (this.peek.k === 'e') this.expect('}');
      if (!this.accept(';')) out.push(this.statement());
    }
    return out;
  }

  private statement(): Stmt {
    const { s, line } = this.peek;
    switch (s) {
      case '{':
        return { k: 'block', line, body: this.block() };
      case 'if': {
        this.at++;
        const cond = this.expression();
        const then = this.block();
        let other: Stmt[] | undefined;
        if (this.accept('else')) other = this.peek.s === 'if' ? [this.statement()] : this.block();
        return { k: 'if', line, cond, then, other };
      }
      case 'for': {
        this.at++;
        this.expect('(');
        const init = this.peek.s === ';' ? undefined : this.simple();
        this.expect(';');
        const cond = this.peek.s === ';' ? undefined : this.expression();
        this.expect(';');
        const update = this.peek.s === ')' ? undefined : this.simple();
        this.expect(')');
        return { k: 'for', line, init, cond, update, body: this.block() };
      }
      case 'while':
        this.at++;
        return { k: 'while', line, cond: this.expression(), body: this.block() };
      case 'return': {
        this.at++;
        const a = this.peek.s === ';' ? undefined : this.expression();
        this.expect(';');
        return { k: 'return', line, a };
      }
      case 'break':
      case 'continue':
        this.at++;
        this.expect(';');
        return { k: s, line };
      default: {
        const out = this.simple();
        this.expect(';');
        return out;
      }
    }
  }

  /** A statement that may stand in the head of a `for`: a declaration, an assignment, a call. */
  private simple(): Stmt {
    const { s, line } = this.peek;
    if (UNSUPPORTED_STATEMENTS.has(s)) fail(line, `the statement ${s} is not supported`);
    if (s === 'let' || s === 'const' || s === 'var') {
      this.at++;
      if (s === 'var' && this.accept('<')) {
        if (!this.accept('function')) fail(line, `var<${this.peek.s}> is not supported here`);
        this.closeTemplate();
      }
      const name = this.name();
      const type = this.accept(':') ? this.type() : undefined;
      const init = this.accept('=') ? this.expression() : undefined;
      if (!init && (s !== 'var' || !type)) fail(line, `${name} has no value`);
      return { k: s, line, name, type, init };
    }
    if (s === '_') {
      this.at++;
      this.expect('=');
      return { k: 'phony', line, b: this.expression() };
    }
    const a = this.unary();
    const op = this.peek.s;
    if (ASSIGN.has(op)) {
      this.at++;
      return { k: 'assign', line, op, a, b: this.expression() };
    }
    if (op === '++' || op === '--') {
      this.at++;
      return { k: 'step', line, op, a };
    }
    if (a.k !== 'call') fail(line, `expected a statement, found ${JSON.stringify(op)}`);
    return { k: 'call', line, call: a };
  }

  /**
   * WGSL's own grammar: && and || do not mix without parentheses, nor do the bitwise operators,
   * the shifts and the comparisons, and a mix is an error here as it is there.
   */
  private expression(): Expr {
    const first = this.at;
    let a = this.relational();
    const op = this.peek.s;
    if (op === '&&' || op === '||') {
      while (this.peek.s === op) a = this.join(a, op, () => this.relational());
    } else if (op === '&' || op === '|' || op === '^') {
      const end = this.at;
      this.at = first;
      a = this.unary();
      if (this.at !== end) fail(this.peek.line, `an operand of ${op} needs parentheses`);
      while (this.peek.s === op) a = this.join(a, op, () => this.unary());
    }
    return a;
  }
  private join(a: Expr, op: string, next: () => Expr): Expr {
    const line = this.peek.line;
    this.at++;
    return { k: 'binary', line, op, a, b: next() };
  }
  private relational(): Expr {
    const a = this.shift();
    return COMPARE.has(this.peek.s) ? this.join(a, this.peek.s, () => this.shift()) : a;
  }
  private shift(): Expr {
    const first = this.at;
    const a = this.additive();
    const op = this.peek.s;
    if (op !== '<<' && op !== '>>') return a;
    const end = this.at;
    this.at = first;
    const left = this.unary();
    if (this.at !== end) fail(this.peek.line, `the left operand of ${op} needs parentheses`);
    return this.join(left, op, () => this.unary());
  }
  private additive(): Expr {
    let a = this.multiplicative();
    while (this.peek.s === '+' || this.peek.s === '-')
      a = this.join(a, this.peek.s, () => this.multiplicative());
    return a;
  }
  private multiplicative(): Expr {
    let a = this.unary();
    while (this.peek.s === '*' || this.peek.s === '/' || this.peek.s === '%')
      a = this.join(a, this.peek.s, () => this.unary());
    return a;
  }
  private unary(): Expr {
    const { s, line, k } = this.peek;
    if (k === 'o' && (s === '-' || s === '!' || s === '~' || s === '*' || s === '&')) {
      this.at++;
      return { k: 'unary', line, op: s, a: this.unary() };
    }
    let a = this.primary();
    for (;;) {
      const at = this.peek.line;
      if (this.accept('[')) {
        a = { k: 'index', line: at, a, i: this.expression() };
        this.expect(']');
      } else if (this.accept('.')) a = { k: 'member', line: at, a, name: this.name() };
      else return a;
    }
  }
  private primary(): Expr {
    const { s, line, k } = this.peek;
    if (this.accept('(')) {
      const a = this.expression();
      this.expect(')');
      return a;
    }
    if (k === 'n') {
      this.at++;
      return number(s, line);
    }
    if (k !== 'i') fail(line, `expected an expression, found ${JSON.stringify(s)}`);
    this.at++;
    if (s === 'true' || s === 'false') return { k: 'lit', line, kind: 'bool', v: s === 'true' };
    if (this.peek.s === '<' && /^(array|bitcast|vec[234]|mat[234]x[234]|atomic|ptr)$/.test(s)) {
      this.at++;
      const type: TypeNode = { name: s, line };
      this.template(type);
      this.expect('(');
      return { k: 'call', line, name: s, type, args: this.list(')') };
    }
    if (this.accept('(')) return { k: 'call', line, name: s, args: this.list(')') };
    return { k: 'id', line, name: s };
  }
}

function number(s: string, line: number): Expr {
  const hex = /^0[xX]/.test(s);
  const last = s[s.length - 1];
  if (!hex && last === 'h') fail(line, 'f16 is not supported');
  const suffix = last === 'i' || last === 'u' || (!hex && last === 'f') ? last : '';
  const v = Number(suffix ? s.slice(0, -1) : s);
  if (suffix === 'f') return { k: 'lit', line, kind: 'f32', v: toF32(v, line) };
  if (!hex && /[.eE]/.test(s)) return { k: 'lit', line, kind: 'afloat', v };
  if (v > (suffix === 'i' ? 0x7fffffff : suffix === 'u' ? 0xffffffff : Number.MAX_SAFE_INTEGER))
    fail(line, `the integer ${s} is out of range`);
  return { k: 'lit', line, kind: suffix === 'i' ? 'i32' : suffix === 'u' ? 'u32' : 'aint', v };
}

// ---------------------------------------------------------------------------------------------
// Constants

/** A constant: a scalar, a vector's components or an array's elements. */
type Const = number | boolean | Const[];

const BITS = new DataView(new ArrayBuffer(4));
/** Whether an f32 is ± a power of two whose reciprocal is over the least normal. */
function isPowerOfTwo(x: number): boolean {
  BITS.setFloat32(0, x);
  const bits = BITS.getUint32(0);
  const exponent = (bits >>> 23) & 0xff;
  return (bits & 0x7fffff) === 0 && exponent >= 1 && exponent <= 252;
}

/** The f32 nearest v, and 0 for what is under the library's least magnitude. */
function toF32(v: number, line: number): number {
  const r = Math.fround(v);
  if (!Number.isFinite(r)) fail(line, `the constant ${v} is out of f32's range`);
  return Math.abs(r) < EX_LEAST ? 0 : r;
}

function convertConst(v: number | boolean, from: Kind, to: Kind, line: number): number | boolean {
  if (from === to) return v;
  if (to === 'bool') return Boolean(v);
  const x = Number(v);
  if (to === 'f32') return toF32(x, line);
  if (to === 'afloat') return x;
  if (to === 'aint') return fail(line, 'a constant cannot become an abstract integer');
  const lo = to === 'i32' ? -0x80000000 : 0;
  const hi = to === 'i32' ? 0x7fffffff : 0xffffffff;
  if (isFloat(from)) return Math.min(hi, Math.max(lo, Math.trunc(x))) + 0;
  if (from === 'aint') {
    if (x < lo || x > hi) fail(line, `the constant ${x} is out of ${to}'s range`);
    return x;
  }
  return to === 'i32' ? x | 0 : x >>> 0;
}

function floatText(v: number): string {
  const s = String(v);
  return /[.e]/.test(s) ? s : `${s}.0`;
}

/** Rounds or wraps an operation's result to its kind. */
function settle(kind: Kind, v: number, line: number): number {
  if (kind === 'f32') return toF32(v, line);
  if (kind === 'i32') return v | 0;
  if (kind === 'u32') return v >>> 0;
  if (!Number.isFinite(v)) fail(line, 'a constant that is not finite');
  if (kind === 'aint' && !Number.isSafeInteger(v)) fail(line, 'an integer constant out of range');
  return kind === 'aint' ? v + 0 : v;
}

function foldArithmetic(op: string, kind: Kind, a: number, b: number, line: number): number {
  switch (op) {
    case '+':
      return settle(kind, a + b, line);
    case '-':
      return settle(kind, a - b, line);
    case '*':
      return kind === 'i32' || kind === 'u32'
        ? settle(kind, Math.imul(a, b), line)
        : settle(kind, a * b, line);
    default: {
      if (b === 0) fail(line, 'a constant division by zero');
      if (!isFloat(kind)) return settle(kind, op === '%' ? a % b : (a - (a % b)) / b, line);
      const q = settle(kind, a / b, line);
      if (op === '/') return q;
      // The remainder as WGSL defines it, step by step.
      return settle(kind, a - settle(kind, b * Math.trunc(q), line), line);
    }
  }
}

function foldBits(op: string, kind: Kind, a: number, b: number): number {
  const x = BigInt(a);
  const y = BigInt(b);
  const r =
    op === '&' ? x & y : op === '|' ? x | y : op === '^' ? x ^ y : op === '<<' ? x << y : x >> y;
  return Number(kind === 'u32' ? BigInt.asUintN(32, r) : kind === 'i32' ? BigInt.asIntN(32, r) : r);
}

function foldCompare(op: string, a: number | boolean, b: number | boolean): boolean {
  switch (op) {
    case '==':
      return a === b;
    case '!=':
      return a !== b;
    case '<':
      return a < b;
    case '<=':
      return a <= b;
    case '>':
      return a > b;
    default:
      return a >= b;
  }
}

/** Round half to even, as WGSL's round. */
function roundEven(x: number): number {
  const lo = Math.floor(x);
  if (x - lo !== 0.5) return Math.round(x);
  return lo % 2 === 0 ? lo : lo + 1;
}

// ---------------------------------------------------------------------------------------------
// Builtins

/** Componentwise builtins that are exact, so they stay native: their arity and their folding. */
const NATIVE: Record<string, { n: number; float?: boolean; fold: (...x: number[]) => number }> = {
  abs: { n: 1, fold: Math.abs },
  sign: { n: 1, fold: Math.sign },
  min: { n: 2, fold: Math.min },
  max: { n: 2, fold: Math.max },
  clamp: { n: 3, fold: (x, lo, hi) => Math.min(Math.max(x, lo), hi) },
  floor: { n: 1, float: true, fold: Math.floor },
  ceil: { n: 1, float: true, fold: Math.ceil },
  round: { n: 1, float: true, fold: roundEven },
  trunc: { n: 1, float: true, fold: Math.trunc },
  step: { n: 2, float: true, fold: (edge, x) => (edge <= x ? 1 : 0) },
};

/** Componentwise builtins that round: their arity and their name in the library. */
const LIBRARY: Record<string, { n: number; ex: string }> = {
  sqrt: { n: 1, ex: 'exSqrt' },
  inverseSqrt: { n: 1, ex: 'exInverseSqrt' },
  exp: { n: 1, ex: 'exExp' },
  exp2: { n: 1, ex: 'exExp2' },
  log: { n: 1, ex: 'exLog' },
  log2: { n: 1, ex: 'exLog2' },
  sin: { n: 1, ex: 'exSin' },
  cos: { n: 1, ex: 'exCos' },
  tan: { n: 1, ex: 'exTan' },
  asin: { n: 1, ex: 'exAsin' },
  acos: { n: 1, ex: 'exAcos' },
  atan: { n: 1, ex: 'exAtan' },
  fract: { n: 1, ex: 'exFract' },
  pow: { n: 2, ex: 'exPow' },
  atan2: { n: 2, ex: 'exAtan2' },
  smoothstep: { n: 3, ex: 'exSmoothstep' },
};

const ARITHMETIC: Record<string, string> = {
  '+': 'exAdd',
  '-': 'exSub',
  '*': 'exMul',
  '/': 'exDiv',
  '%': 'exactRemainder',
};

/** The f32 remainder as WGSL defines it, a - b * trunc(a / b), of the library's functions. */
function remainder(n: number): string {
  const s = n === 1 ? '' : String(n);
  const t = num('f32', n).key;
  return `fn exactRemainder${s}(a: ${t}, b: ${t}) -> ${t} {
  return exSub${s}(a, exMul${s}(b, trunc(exDiv${s}(a, b))));
}`;
}

/** Builtins with a signature of their own. */
const PACKING: Record<string, { ex: string; from: NumType; to: NumType }> = {
  unpack4x8unorm: { ex: 'exUnpack4x8unorm', from: num('u32'), to: num('f32', 4) },
  pack4x8unorm: { ex: 'exPack4x8unorm', from: num('f32', 4), to: num('u32') },
  unpack2x16float: { ex: 'exUnpack2x16float', from: num('u32'), to: num('f32', 2) },
};

/** Names the output or the library relies on; a declaration must not hide them. */
const RESERVED = /^(ex[A-Z]\w*|exact[A-Z]\w*|vec[234][fiu]?|[fiu]32|bool|array|ptr|bitcast)$/;
const BUILTINS = new Set([
  ...Object.keys(NATIVE),
  ...Object.keys(LIBRARY),
  ...Object.keys(PACKING),
  ...['select', 'any', 'all', 'dot', 'cross', 'length', 'distance', 'normalize', 'mix'],
  ...['countLeadingZeros', 'countOneBits', 'countTrailingZeros', 'extractBits', 'insertBits'],
  ...['firstLeadingBit', 'firstTrailingBit', 'fma', 'frexp', 'ldexp', 'modf', 'reverseBits'],
  ...['quantizeToF16', 'saturate', 'transpose', 'arrayLength'],
]);

const ATTRIBUTES = new Set([
  'compute',
  'workgroup_size',
  'builtin',
  'group',
  'binding',
  'align',
  'size',
]);

// ---------------------------------------------------------------------------------------------
// Rewriter

/** An expression with its type: a constant's value, or its text in the output. */
interface Value {
  t: Type;
  c?: Const;
  /** Empty for a constant without a name. */
  s: string;
  /** Whether the text can stand as an operand without parentheses. */
  atom: boolean;
  /** The module constant the text names. */
  ref?: ConstDecl;
  /** Whether an f32's bits are the library's own, with no -0 and nothing subnormal. */
  settled?: boolean;
}
interface Local {
  t: Type;
  c?: Const;
  /** Undefined for an abstract constant, which has no declaration in the output. */
  s?: string;
}

const SWIZZLE: Record<string, number> = { x: 0, y: 1, z: 2, w: 3, r: 0, g: 1, b: 2, a: 3 };

class Rewriter {
  private readonly decls = new Map<string, Decl>();
  private readonly uses = new Set<string>();
  /** The widths of the f32 remainders, whose function comes with the kernel. */
  private readonly remainders = new Set<number>();
  private readonly queue: FnDecl[] = [];
  private scopes: Map<string, Local>[] = [];
  private lines: string[] = [];
  private indent = '';
  private result: Type | null = null;
  /** Where a compound assignment puts the indices it must evaluate once. */
  private once: string[] | null = null;
  private onceCount = 0;

  constructor(private readonly module: Decl[]) {
    for (const d of module) {
      this.checkName(d.name, d.line);
      if (BUILTINS.has(d.name)) fail(d.line, `${d.name} hides the builtin function`);
      if (this.decls.has(d.name)) fail(d.line, `${d.name} is declared twice`);
      this.decls.set(d.name, d);
    }
  }

  run(entry: string): ExactKernel {
    const main = this.decls.get(entry);
    if (main?.k !== 'fn') throw new Error(`exactWgsl: there is no function ${entry}`);
    // The highest binding of the module, reached or not, so the number does not hang on the entry.
    let zeroBinding = 0;
    for (const d of this.module) {
      if (d.k !== 'var') continue;
      const at = (name: string) => {
        const a = d.attributes.find((x) => x.name === name);
        return a ? this.constInt(a.args[0], a.line) : -1;
      };
      if (at('group') === 0) zeroBinding = Math.max(zeroBinding, at('binding') + 1);
    }
    this.use(main);
    for (let d = this.queue.shift(); d; d = this.queue.shift()) d.out = this.fn(d, d === main);
    const parts = [`@group(0) @binding(${zeroBinding}) var<uniform> exactZero: vec4u;`];
    for (const n of [...this.remainders].sort()) parts.push(remainder(n));
    for (const d of this.module) if (d.out !== undefined) parts.push(d.out);
    return { code: parts.join('\n') + '\n', zeroBinding, uses: [...this.uses].sort() };
  }

  // Declarations

  /** Marks a declaration as reached and prints it, or queues it when it is a function. */
  private use(d: Decl): void {
    if (d.out !== undefined) return;
    d.out = '';
    const outer = this.scopes;
    this.scopes = [];
    if (d.k === 'fn') this.queue.push(d);
    else if (d.k === 'struct') {
      const members = this.structType(d).members;
      const list = d.members.map(
        (m) =>
          `  ${this.attributes(m.attributes)}${m.name}: ${this.typeText(members.get(m.name)!)},\n`,
      );
      d.out = `struct ${d.name} {\n${list.join('')}}`;
    } else if (d.k === 'const') {
      const { t, c } = this.constant(d);
      d.out = `const ${d.name}: ${this.typeText(t)} = ${this.constText(c, t)};`;
    } else {
      const space = d.template[0];
      if (!['storage', 'uniform', 'private', 'workgroup'].includes(space))
        fail(d.line, `the address space of ${d.name} is not supported`);
      const t = this.varType(d);
      const template = d.template.join(', ');
      d.out = `${this.attributes(d.attributes)}var<${template}> ${d.name}: ${this.typeText(t)}`;
      if (d.init) {
        const v = this.coerce(this.expr(d.init), t, d.line);
        if (v.c === undefined) fail(d.line, `the value of ${d.name} does not fold to a literal`);
        d.out += ` = ${this.constText(v.c, t)}`;
      }
      d.out += ';';
    }
    this.scopes = outer;
  }

  private varType(d: VarDecl): Type {
    return (d.resolved ??= this.type(d.type));
  }

  private structType(d: StructDecl): StructType {
    if (!d.resolved) {
      const members = new Map<string, Type>();
      for (const m of d.members) members.set(m.name, this.type(m.type));
      d.resolved = { k: 'struct', key: d.name, decl: d, members };
    }
    return d.resolved;
  }

  private constant(d: ConstDecl): { t: Type; c: Const } {
    if (d.value) return d.value;
    if (d.busy) fail(d.line, `the constant ${d.name} is defined by itself`);
    d.busy = true;
    const outer = this.scopes;
    this.scopes = [];
    d.value = this.constExpr(d.init, d.type, d.name, d.line);
    this.scopes = outer;
    d.busy = false;
    return d.value;
  }

  private constExpr(
    init: Expr,
    type: TypeNode | undefined,
    name: string,
    line: number,
  ): { t: Type; c: Const } {
    let v = this.expr(init);
    if (type) v = this.coerce(v, this.type(type), line);
    if (v.c === undefined)
      fail(line, `the constant ${name} does not fold: only exact arithmetic and sqrt do`);
    return { t: v.t, c: v.c };
  }

  private constInt(e: Expr | undefined, line: number): number {
    const v = e && this.expr(e);
    if (typeof v?.c !== 'number' || v.t.k !== 'num' || isFloat(v.t.kind))
      return fail(line, 'expected an integer constant');
    return v.c;
  }

  private signature(d: FnDecl): { params: Type[]; result: Type | null } {
    return (d.signature ??= {
      params: d.params.map((p) => this.type(p.type)),
      result: d.result ? this.type(d.result) : null,
    });
  }

  private attributes(list: Attribute[]): string {
    return list
      .map((a) => {
        if (!ATTRIBUTES.has(a.name)) fail(a.line, `the attribute @${a.name} is not supported`);
        if (a.args.length === 0) return `@${a.name} `;
        const args = a.args.map((e) =>
          a.name === 'builtin' && e.k === 'id' ? e.name : String(this.constInt(e, a.line)),
        );
        return `@${a.name}(${args.join(', ')}) `;
      })
      .join('');
  }

  private fn(d: FnDecl, entry: boolean): string {
    const { params, result } = this.signature(d);
    this.scopes = [new Map()];
    this.lines = [];
    this.indent = '  ';
    this.result = result;
    this.onceCount = 0;
    const list = d.params.map((p, i) => {
      this.declare(p.name, { t: params[i], s: p.name }, p.line);
      return `${this.attributes(p.attributes)}${p.name}: ${this.typeText(params[i])}`;
    });
    const attributes = this.attributes(d.attributes);
    const head = `${attributes}fn ${d.name}(${list.join(', ')})`;
    // Named here, the uniform stands in the automatic layout of every kernel, also one that calls
    // nothing of the library.
    if (entry) this.lines.push('  _ = exactZero.x;');
    for (const s of d.body) this.statement(s);
    this.scopes = [];
    const arrow = result ? ` -> ${this.typeText(result)}` : '';
    return `${head}${arrow} {\n${this.lines.join('\n')}\n}`;
  }

  // Types

  private type(node: TypeNode): Type {
    const { name, line, of } = node;
    if (!of) {
      const named = NAMED_TYPES.get(name);
      if (named) return named;
      const d = this.decls.get(name);
      if (d?.k === 'struct') return this.structType(d);
      return fail(line, `the type ${name} is not supported`);
    }
    if (name === 'array') {
      const t = this.type(of);
      const size = node.size && this.constInt(node.size, line);
      return this.arrayType(t, size);
    }
    if (/^vec[234]$/.test(name)) {
      const t = this.type(of);
      if (t.k === 'num' && t.n === 1) return num(t.kind, Number(name[3]));
    }
    if (name === 'ptr') {
      const t = this.type(of);
      return { k: 'ptr', key: `ptr<${node.space}, ${t.key}>`, space: node.space!, of: t };
    }
    return fail(line, `the type ${name}<${of.name}> is not supported`);
  }

  private arrayType(of: Type, size: number | undefined): ArrayType {
    const key = size === undefined ? `array<${of.key}>` : `array<${of.key}, ${size}>`;
    return { k: 'array', key, of, size };
  }

  /** A type's text, with its structs marked as reached. */
  private typeText(t: Type): string {
    let inner = t;
    while (inner.k === 'array' || inner.k === 'ptr') inner = inner.of;
    if (inner.k === 'struct') this.use(inner.decl);
    return t.key;
  }

  // Names

  private checkName(name: string, line: number): void {
    if (RESERVED.test(name)) fail(line, `the name ${name} is reserved for the exact library`);
  }

  private declare(name: string, local: Local, line: number): void {
    this.checkName(name, line);
    const scope = this.scopes[this.scopes.length - 1];
    if (scope.has(name)) fail(line, `${name} is declared twice`);
    scope.set(name, local);
  }

  private local(name: string): Local | undefined {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const found = this.scopes[i].get(name);
      if (found) return found;
    }
    return undefined;
  }

  // Statements

  private body(list: Stmt[]): void {
    this.scopes.push(new Map());
    const outer = this.indent;
    this.indent += '  ';
    for (const s of list) this.statement(s);
    this.indent = outer;
    this.scopes.pop();
  }

  private emit(s: string): void {
    this.lines.push(this.indent + s);
  }

  private condition(e: Expr): string {
    const v = this.expr(e);
    if (v.t !== num('bool')) fail(e.line, `a condition of type ${v.t.key}`);
    return this.text(v);
  }

  private statement(s: Stmt): void {
    switch (s.k) {
      case 'if': {
        let head = `if (${this.condition(s.cond)}) {`;
        let at = s;
        for (;;) {
          this.emit(head);
          this.body(at.then);
          const { other } = at;
          if (!other) break;
          const [next] = other;
          if (other.length !== 1 || next.k !== 'if') {
            this.emit('} else {');
            this.body(other);
            break;
          }
          head = `} else if (${this.condition(next.cond)}) {`;
          at = next;
        }
        this.emit('}');
        return;
      }
      case 'while':
        this.emit(`while (${this.condition(s.cond)}) {`);
        this.body(s.body);
        this.emit('}');
        return;
      case 'for': {
        this.scopes.push(new Map());
        const init = s.init ? this.simple(s.init) : '';
        const cond = s.cond ? this.condition(s.cond) : '';
        const update = s.update ? this.simple(s.update) : '';
        this.emit(`for (${init}; ${cond}; ${update}) {`);
        this.body(s.body);
        this.emit('}');
        this.scopes.pop();
        return;
      }
      case 'block':
        this.emit('{');
        this.body(s.body);
        this.emit('}');
        return;
      case 'return': {
        if (!s.a !== !this.result) fail(s.line, 'a return that does not fit the function');
        this.emit(
          s.a
            ? `return ${this.text(this.coerce(this.expr(s.a), this.result!, s.line))};`
            : 'return;',
        );
        return;
      }
      case 'break':
      case 'continue':
        this.emit(`${s.k};`);
        return;
      case 'assign': {
        const once: string[] = [];
        const line = this.simple(s, once);
        if (once.length === 0) this.emit(`${line};`);
        else this.emit(`{ ${once.join(' ')} ${line}; }`);
        return;
      }
      default: {
        const line = this.simple(s);
        if (line) this.emit(`${line};`);
      }
    }
  }

  /** The text of a statement that may stand in the head of a `for`, without its semicolon. */
  private simple(s: Stmt, once: string[] | null = null): string {
    switch (s.k) {
      case 'const': {
        const { t, c } = this.constExpr(s.init!, s.type, s.name, s.line);
        if (isAbstract(t)) {
          this.declare(s.name, { t, c }, s.line);
          return '';
        }
        this.declare(s.name, { t, c, s: s.name }, s.line);
        return `const ${s.name}: ${this.typeText(t)} = ${this.constText(c, t)}`;
      }
      case 'let':
      case 'var': {
        const type = s.type && this.type(s.type);
        const stated = type ? `: ${this.typeText(type)}` : '';
        if (!s.init) {
          this.declare(s.name, { t: type!, s: s.name }, s.line);
          return `var ${s.name}${stated}`;
        }
        const init = this.expr(s.init);
        const v = type ? this.coerce(init, type, s.line) : this.concrete(init, s.line);
        const text = this.text(v);
        this.declare(s.name, { t: v.t, s: s.name }, s.line);
        return `${s.k} ${s.name}${stated} = ${text}`;
      }
      case 'assign':
        return this.assign(s.a, s.op, s.b, s.line, once);
      case 'phony':
        return `_ = ${this.text(this.concrete(this.expr(s.b), s.line))}`;
      case 'step': {
        const v = this.expr(s.a);
        if (v.t.k !== 'num' || v.t.n !== 1 || (v.t.kind !== 'i32' && v.t.kind !== 'u32'))
          fail(s.line, `${s.op} on ${v.t.key}`);
        return `${this.text(v)}${s.op}`;
      }
      case 'call': {
        if (s.call.k !== 'call') return fail(s.line, 'expected a call');
        const d = this.decls.get(s.call.name);
        if (this.local(s.call.name) || d?.k !== 'fn')
          fail(s.line, `the statement ${s.call.name}(...) calls no function of the module`);
        return this.userCall(d as FnDecl, s.call.args, s.line);
      }
      default:
        return fail(s.line, `the statement ${s.k} is not supported here`);
    }
  }

  private assign(a: Expr, op: string, b: Expr, line: number, once: string[] | null): string {
    if (op === '=') {
      const left = this.expr(a);
      const value = this.coerce(this.expr(b), left.t, line);
      const right = this.inStorage(a) ? this.settleBits(value, line) : value;
      return `${this.text(left)} = ${this.text(right)}`;
    }
    // A float's left side is printed twice, so an index that calls a function is read once first.
    const float = (t: Type) => t.k === 'num' && t.kind === 'f32';
    const hoisted: string[] = [];
    this.once = hoisted;
    const left = this.expr(a);
    this.once = null;
    if (left.c !== undefined) fail(line, 'an assignment to a constant');
    const binary = op.slice(0, -1);
    const right = this.expr(b);
    const sum = this.binary(binary, left, right, line);
    if (sum.t.key !== left.t.key) fail(line, `${left.t.key} ${op} ${right.t.key}`);
    if (hoisted.length > 0) {
      if (!once) fail(line, 'an index with a call in the head of a for is not supported');
      once.push(...hoisted);
    }
    if (float(left.t)) {
      const settled = this.inStorage(a) ? this.settleBits(sum, line) : sum;
      return `${this.text(left)} = ${this.text(settled)}`;
    }
    const t = left.t as NumType;
    const kind = binary === '<<' || binary === '>>' ? 'u32' : t.kind;
    const value = isAbstract(right.t) ? this.toKind(right, kind, line) : right;
    return `${this.text(left)} ${op} ${this.text(value)}`;
  }

  // Values

  private value(t: Type, s: string, atom = true, settled = false): Value {
    return { t, s, atom, settled };
  }
  private folded(t: Type, c: Const): Value {
    return { t, c, s: '', atom: true, settled: true };
  }

  /** A value's text; as an operand, in parentheses where it needs them. */
  private text(v: Value, operand = false): string {
    if (v.ref) this.use(v.ref);
    const s = v.s || this.constText(v.c!, v.t);
    return operand && (!v.atom || s[0] === '-') ? `(${s})` : s;
  }

  private constText(c: Const, t: Type): string {
    if (Array.isArray(c)) {
      if (t.k === 'array')
        return `${this.typeText(t)}(${c.map((x) => this.constText(x, t.of)).join(', ')})`;
      const { kind, n } = t as NumType;
      const same = c.every((x) => Object.is(x, c[0]));
      const list = (same ? [c[0]] : c).map((x) => this.constText(x, num(kind)));
      return `${num(kind, n).key}(${list.join(', ')})`;
    }
    const { kind } = t as NumType;
    if (typeof c === 'boolean') return String(c);
    if (isFloat(kind)) return floatText(c);
    return kind === 'u32' ? `${c}u` : String(c);
  }

  /** An abstract scalar as a concrete kind. */
  private toKind(v: Value, kind: Kind, line: number): Value {
    const from = (v.t as NumType).kind;
    if (from === 'afloat' && !isFloat(kind)) fail(line, `a float constant where ${kind} is needed`);
    if (kind === 'bool') fail(line, 'a number where bool is needed');
    return this.folded(num(kind), convertConst(v.c as number, from, kind, line));
  }

  private concrete(v: Value, line: number): Value {
    if (!isAbstract(v.t)) return v;
    return this.toKind(v, (v.t as NumType).kind === 'afloat' ? 'f32' : 'i32', line);
  }

  private coerce(v: Value, t: Type, line: number): Value {
    if (v.t.key === t.key) return v;
    if (isAbstract(v.t) && t.k === 'num' && t.n === 1) return this.toKind(v, t.kind, line);
    return fail(line, `${v.t.key} where ${t.key} is needed`);
  }

  /** Operands brought to one kind; abstract ones stay so only while all are. */
  private unify(list: Value[], line: number, concrete: boolean): Value[] {
    let kind: Kind | undefined;
    let float = false;
    for (const v of list) {
      if (v.t.k !== 'num') return fail(line, `an operand of type ${v.t.key}`);
      if (isAbstract(v.t)) float ||= v.t.kind === 'afloat';
      else if (kind === undefined) kind = v.t.kind;
      else if (kind !== v.t.kind)
        fail(line, `operands of types ${list.map((x) => x.t.key).join(', ')}`);
    }
    const all = kind ?? (concrete ? (float ? 'f32' : 'i32') : float ? 'afloat' : 'aint');
    return list.map((v) => (isAbstract(v.t) ? this.toKind(v, all, line) : v));
  }

  private splat(v: Value, n: number): Value {
    const t = v.t as NumType;
    if (t.n === n) return v;
    const wide = num(t.kind, n);
    const c = v.c === undefined ? undefined : (Array<Const>(n).fill(v.c) as Const);
    if (c !== undefined && !v.s) return this.folded(wide, c);
    return { ...v, t: wide, c, s: `${wide.key}(${v.s})`, atom: true };
  }

  private library(name: string, args: Value[], t: Type): Value {
    this.uses.add(name);
    const text = `${name}(${args.map((a) => this.text(a)).join(', ')})`;
    return this.value(t, text, true, !/^ex(Add|Sub)/.test(name));
  }

  /** The value with the bits of its zeros settled, for where they are read. */
  private settleBits(v: Value, line: number): Value {
    const { t } = v;
    if (t.k !== 'num') {
      if (this.holdsFloat(t)) fail(line, `${t.key} written whole into storage is not supported`);
      return v;
    }
    if (t.kind !== 'f32' || v.settled || v.c !== undefined) return v;
    return this.library(t.n === 1 ? 'exFlush' : `exFlush${t.n}`, [v], t);
  }
  private holdsFloat(t: Type): boolean {
    if (t.k === 'num') return t.kind === 'f32';
    if (t.k === 'struct') return [...t.members.values()].some((m) => this.holdsFloat(m));
    return this.holdsFloat(t.of);
  }

  // Expressions

  private expr(e: Expr): Value {
    switch (e.k) {
      case 'lit':
        return this.folded(num(e.kind), e.v);
      case 'id':
        return this.identifier(e.name, e.line);
      case 'unary':
        return this.unary(e.op, e.a, e.line);
      case 'binary':
        return this.binary(e.op, this.expr(e.a), this.expr(e.b), e.line);
      case 'call':
        return this.call(e.name, e.type, e.args, e.line);
      case 'index':
        return this.index(e.a, e.i, e.line);
      case 'member':
        return this.member(this.expr(e.a), e.name, e.line);
    }
  }

  private identifier(name: string, line: number): Value {
    const local = this.local(name);
    if (local) return { t: local.t, c: local.c, s: local.s ?? '', atom: true };
    const d = this.decls.get(name);
    if (d?.k === 'var') {
      this.use(d);
      return this.value(this.varType(d), name);
    }
    if (d?.k === 'const') {
      const { t, c } = this.constant(d);
      return isAbstract(t) ? this.folded(t, c) : { t, c, s: name, atom: true, ref: d };
    }
    return fail(line, `${name} is not a value`);
  }

  private unary(op: string, a: Expr, line: number): Value {
    const v = this.expr(a);
    if (op === '&') {
      if (v.c !== undefined || a.k === 'call') fail(line, 'the address of a value');
      const t: PtrType = { k: 'ptr', key: `ptr<function, ${v.t.key}>`, space: 'function', of: v.t };
      const root = this.root(a);
      if (!root) fail(line, 'only a pointer to a function variable is supported');
      return this.value(t, `&${this.text(v, true)}`, false);
    }
    if (op === '*') {
      if (v.t.k !== 'ptr') fail(line, `* on ${v.t.key}`);
      return this.value((v.t as PtrType).of, `*${this.text(v, true)}`, false);
    }
    const t = v.t;
    if (t.k !== 'num') return fail(line, `${op} on ${t.key}`);
    const { kind } = t;
    const ok = op === '!' ? kind === 'bool' : op === '~' ? !isFloat(kind) : kind !== 'u32';
    if (!ok || (op !== '!' && kind === 'bool')) fail(line, `${op} on ${t.key}`);
    if (v.c === undefined) return this.value(t, `${op}${this.text(v, true)}`, false);
    const fold = (c: Const): Const => {
      if (Array.isArray(c)) return c.map(fold);
      if (op === '!') return !c;
      const x = c as number;
      if (op === '~') return settle(kind, kind === 'aint' ? -x - 1 : ~x, line);
      return settle(kind, 0 - x, line);
    };
    return this.folded(t, fold(v.c));
  }

  /** Whether an address starts at a function's variable. */
  private root(e: Expr): boolean {
    if (e.k === 'index' || e.k === 'member') return this.root(e.a);
    return e.k === 'id' && this.local(e.name) !== undefined;
  }

  private binary(op: string, left: Value, right: Value, line: number): Value {
    const lt = left.t;
    const rt = right.t;
    if (lt.k !== 'num' || rt.k !== 'num') return fail(line, `${lt.key} ${op} ${rt.key}`);
    if (op === '<<' || op === '>>') return this.shift(op, left, right, line);
    const [a, b] = this.unify([left, right], line, left.c === undefined || right.c === undefined);
    const { kind } = a.t as NumType;
    const n = Math.max(lt.n, rt.n);
    const wrong = () => fail(line, `${lt.key} ${op} ${rt.key}`);
    if (lt.n !== rt.n && !(op in ARITHMETIC && (lt.n === 1 || rt.n === 1))) wrong();
    const both = a.c !== undefined && b.c !== undefined;
    if (op in ARITHMETIC) {
      if (kind === 'bool') wrong();
      const t = num(kind, n);
      if (both)
        return this.zip(t, a, b, (x, y) =>
          foldArithmetic(op, kind, x as number, y as number, line),
        );
      if (kind !== 'f32') return this.native(op, a, b, t);
      const x = this.splat(a, n);
      const y = this.splat(b, n);
      const suffix = n === 1 ? '' : String(n);
      const inverse = op === '/' ? this.reciprocal(y) : undefined;
      if (inverse) return this.library(`exMul${suffix}`, [x, inverse], t);
      if (op !== '%') return this.library(`${ARITHMETIC[op]}${suffix}`, [x, y], t);
      this.remainders.add(n);
      for (const f of ['exSub', 'exMul', 'exDiv']) this.uses.add(f + suffix);
      return this.value(t, `${ARITHMETIC[op]}${suffix}(${this.text(x)}, ${this.text(y)})`);
    }
    if (COMPARE.has(op)) {
      if (kind === 'bool' && op !== '==' && op !== '!=') wrong();
      const t = num('bool', n);
      if (both) return this.zip(t, a, b, (x, y) => foldCompare(op, x, y));
      return this.native(op, a, b, t);
    }
    if (op === '&&' || op === '||') {
      if (kind !== 'bool' || n !== 1) wrong();
      if (both) return this.zip(a.t, a, b, (x, y) => (op === '&&' ? x && y : x || y));
      return this.native(op, a, b, a.t);
    }
    if (isFloat(kind) || (kind === 'bool' && op === '^')) wrong();
    if (both && kind !== 'bool')
      return this.zip(a.t, a, b, (x, y) => foldBits(op, kind, x as number, y as number));
    return this.native(op, a, b, a.t);
  }

  private native(op: string, a: Value, b: Value, t: Type): Value {
    return this.value(t, `${this.text(a, true)} ${op} ${this.text(b, true)}`, false);
  }

  private zip(
    t: Type,
    a: Value,
    b: Value,
    f: (x: number | boolean, y: number | boolean) => number | boolean,
  ): Value {
    const n = (t as NumType).n;
    const at = (c: Const, i: number) => (Array.isArray(c) ? c[i] : c) as number | boolean;
    if (n === 1) return this.folded(t, f(at(a.c!, 0), at(b.c!, 0)));
    return this.folded(
      t,
      Array.from({ length: n }, (_, i) => f(at(a.c!, i), at(b.c!, i))),
    );
  }

  /** 1 / v for a constant whose every component is a power of two with a normal reciprocal. */
  private reciprocal(v: Value): Value | undefined {
    if (v.c === undefined) return undefined;
    const list = (Array.isArray(v.c) ? v.c : [v.c]) as number[];
    if (!list.every(isPowerOfTwo)) return undefined;
    const inverse = list.map((x) => 1 / x);
    return this.folded(v.t, Array.isArray(v.c) ? inverse : inverse[0]);
  }

  /** 1 / (hi − lo) for constant edges, each step rounded; not where they are equal or too far apart. */
  private inverseSpan(lo: Value, hi: Value): Value | undefined {
    if (lo.c === undefined || hi.c === undefined) return undefined;
    const at = (v: Value) => (Array.isArray(v.c) ? v.c : [v.c]) as number[];
    const inverse = at(hi).map((x, i) => Math.fround(1 / Math.fround(x - at(lo)[i])));
    if (!inverse.every((x) => Number.isFinite(x) && Math.abs(x) >= EX_LEAST)) return undefined;
    return this.folded(lo.t, Array.isArray(lo.c) ? inverse : inverse[0]);
  }

  private shift(op: string, a: Value, by: Value, line: number): Value {
    const both = a.c !== undefined && by.c !== undefined;
    const left = both ? a : this.concrete(a, line);
    const right = isAbstract(by.t) ? this.toKind(by, 'u32', line) : by;
    const lt = left.t as NumType;
    const rt = right.t as NumType;
    if (isFloat(lt.kind) || lt.kind === 'bool' || rt.kind !== 'u32' || lt.n !== rt.n)
      fail(line, `${a.t.key} ${op} ${by.t.key}`);
    if (both)
      return this.zip(lt, left, right, (x, y) => {
        if (lt.kind !== 'aint' && (y as number) > 31) fail(line, 'a shift past 31 bits');
        return settle(lt.kind, foldBits(op, lt.kind, x as number, y as number), line);
      });
    return this.native(op, left, right, lt);
  }

  private index(a: Expr, i: Expr, line: number): Value {
    const base = this.expr(a);
    const { once } = this;
    let at = this.concrete(this.expr(i), line);
    if (at.t !== num('i32') && at.t !== num('u32')) fail(line, `an index of type ${at.t.key}`);
    const t = base.t;
    if (t.k !== 'array' && (t.k !== 'num' || t.n === 1))
      return fail(line, `an index into ${t.key}`);
    const of = t.k === 'array' ? t.of : num(t.kind);
    if (base.c !== undefined && at.c !== undefined) {
      const c = (base.c as Const[])[at.c as number];
      if (c === undefined) fail(line, `the index ${String(at.c)} is out of range`);
      return this.folded(of, c);
    }
    if (once && this.callsFunction(i)) {
      const name = `exactAt${this.onceCount++}`;
      once.push(`let ${name} = ${this.text(at)};`);
      at = this.value(at.t, name);
    }
    return this.value(of, `${this.text(base, true)}[${this.text(at)}]`);
  }

  /** Whether an assignment's left side lies in a storage buffer. */
  private inStorage(e: Expr): boolean {
    if (e.k === 'index' || e.k === 'member') return this.inStorage(e.a);
    if (e.k !== 'id' || this.local(e.name)) return false;
    const d = this.decls.get(e.name);
    return d?.k === 'var' && d.template[0] === 'storage';
  }

  private callsFunction(e: Expr): boolean {
    switch (e.k) {
      case 'call':
        return this.decls.get(e.name)?.k === 'fn' || e.args.some((x) => this.callsFunction(x));
      case 'unary':
      case 'member':
        return this.callsFunction(e.a);
      case 'binary':
        return this.callsFunction(e.a) || this.callsFunction(e.b);
      case 'index':
        return this.callsFunction(e.a) || this.callsFunction(e.i);
      default:
        return false;
    }
  }

  private member(base: Value, name: string, line: number): Value {
    const t = base.t;
    if (t.k === 'struct') {
      const of = t.members.get(name);
      if (!of) fail(line, `${t.key} has no member ${name}`);
      return this.value(of!, `${this.text(base, true)}.${name}`);
    }
    if (t.k !== 'num' || t.n === 1 || !/^([xyzw]{1,4}|[rgba]{1,4})$/.test(name))
      return fail(line, `.${name} of ${t.key}`);
    const at = [...name].map((x) => SWIZZLE[x]);
    if (at.some((x) => x >= t.n)) fail(line, `.${name} of ${t.key}`);
    const of = num(t.kind, at.length);
    if (base.c !== undefined) {
      const list = at.map((x) => (base.c as Const[])[x]);
      return this.folded(of, at.length === 1 ? list[0] : list);
    }
    return this.value(of, `${this.text(base, true)}.${name}`);
  }

  // Calls

  private userCall(d: FnDecl, args: Expr[], line: number): string {
    const { params } = this.signature(d);
    if (args.length !== params.length) fail(line, `${d.name} takes ${params.length} arguments`);
    this.use(d);
    const list = args.map((x, i) => this.text(this.coerce(this.expr(x), params[i], line)));
    return `${d.name}(${list.join(', ')})`;
  }

  private call(name: string, type: TypeNode | undefined, args: Expr[], line: number): Value {
    if (type) {
      if (name === 'bitcast') return this.bitcast(this.type(type.of!), args, line);
      return this.construct(this.type(type), args, line);
    }
    if (this.local(name)) fail(line, `${name} is a variable here, not a function`);
    const d = this.decls.get(name);
    if (d?.k === 'fn') {
      const { result } = this.signature(d);
      if (!result) return fail(line, `${name} returns nothing`);
      return this.value(result, this.userCall(d, args, line));
    }
    if (d?.k === 'struct') return this.construct(this.structType(d), args, line);
    if (d) fail(line, `${name} is not a function`);
    const named = NAMED_TYPES.get(name);
    if (named) return this.construct(named, args, line);
    return this.builtin(
      name,
      args.map((x) => this.expr(x)),
      line,
    );
  }

  private bitcast(t: Type, args: Expr[], line: number): Value {
    const v = args.length === 1 && this.concrete(this.expr(args[0]), line);
    if (
      !v ||
      v.t.k !== 'num' ||
      t.k !== 'num' ||
      v.t.n !== t.n ||
      v.t.kind === 'bool' ||
      t.kind === 'bool'
    )
      return fail(line, 'this bitcast is not supported');
    const from = isFloat(t.kind) ? v : this.settleBits(v, line);
    return this.value(t, `bitcast<${t.key}>(${this.text(from)})`);
  }

  private zero(t: Type, line: number): Const {
    if (t.k === 'num') {
      const c = t.kind === 'bool' ? false : 0;
      return t.n === 1 ? c : Array<Const>(t.n).fill(c);
    }
    if (t.k !== 'array' || t.size === undefined) return fail(line, `a zero of type ${t.key}`);
    return Array<Const>(t.size).fill(this.zero(t.of, line));
  }

  private construct(t: Type, args: Expr[], line: number): Value {
    const name = this.typeText(t);
    if (t.k === 'ptr') return fail(line, `a constructor of ${name}`);
    if (t.k === 'struct') {
      const members = [...t.members.values()];
      if (args.length !== 0 && args.length !== members.length)
        fail(line, `${name} has ${members.length} members`);
      const list = args.map((x, i) => this.text(this.coerce(this.expr(x), members[i], line)));
      return this.value(t, `${name}(${list.join(', ')})`);
    }
    if (args.length === 0)
      return t.k === 'array' ? this.value(t, `${name}()`) : this.folded(t, this.zero(t, line));
    if (t.k === 'array') {
      if (args.length !== t.size) fail(line, `${name} takes ${t.size} elements`);
      const list = args.map((x) => this.coerce(this.expr(x), t.of, line));
      if (list.every((v) => v.c !== undefined))
        return this.folded(
          t,
          list.map((v) => v.c!),
        );
      return this.value(t, `${name}(${list.map((v) => this.text(v)).join(', ')})`);
    }
    let list = args.map((x) => this.expr(x));
    const first = list[0].t;
    if (first.k !== 'num') return fail(line, `${name} of ${first.key}`);
    if (list.length === 1 && (first.n === t.n || t.n === 1)) {
      // A conversion: exact for every value the kernels hold (integers under 2^24).
      if (first.n !== t.n) fail(line, `${name} of ${first.key}`);
      const v = list[0];
      if (v.c === undefined)
        return first.kind === t.kind ? v : this.value(t, `${name}(${this.text(v)})`);
      const convert = (c: Const): Const =>
        Array.isArray(c) ? c.map(convert) : convertConst(c, first.kind, t.kind, line);
      return first === t ? v : this.folded(t, convert(v.c));
    }
    list = list.map((v) => (isAbstract(v.t) ? this.toKind(v, t.kind, line) : v));
    let n = 0;
    for (const v of list) {
      if (v.t.k !== 'num' || v.t.kind !== t.kind) return fail(line, `${name} of ${v.t.key}`);
      n += v.t.n;
    }
    if (list.length === 1 && n === 1) return this.splat(list[0], t.n);
    if (n !== t.n) fail(line, `${name} of ${n} components`);
    if (list.every((v) => v.c !== undefined))
      return this.folded(
        t,
        list.flatMap((v) => v.c!),
      );
    const text = `${name}(${list.map((v) => this.text(v)).join(', ')})`;
    return this.value(
      t,
      text,
      true,
      list.every((v) => v.settled || v.c !== undefined),
    );
  }

  private builtin(name: string, args: Value[], line: number): Value {
    const count = (n: number) => {
      if (args.length !== n) fail(line, `${name} takes ${n} arguments`);
    };
    const runtime = args.some((v) => v.c === undefined);
    const widths = (list: Value[]) => {
      const { n } = list[0].t as NumType;
      if (list.some((v) => (v.t as NumType).n !== n))
        fail(line, `${name} of ${list.map((v) => v.t.key).join(', ')}`);
      return n;
    };
    // Abstract operands take part as floats, also when all of them are integers.
    const float = (list: Value[], abstract: Kind = 'f32') => {
      if (list.every((v) => isAbstract(v.t)))
        return list.map((v) => this.toKind(v, abstract, line));
      const out = this.unify(list, line, true);
      if ((out[0].t as NumType).kind !== 'f32') fail(line, `${name} of ${out[0].t.key}`);
      return out;
    };
    const suffix = (n: number) => (n === 1 ? '' : String(n));

    if (Object.hasOwn(NATIVE, name)) {
      const f = NATIVE[name];
      count(f.n);
      const list = f.float
        ? float(args, runtime ? 'f32' : 'afloat')
        : this.unify(args, line, runtime);
      const n = widths(list);
      const { kind } = list[0].t as NumType;
      if (kind === 'bool') fail(line, `${name} of ${list[0].t.key}`);
      if (runtime)
        return this.value(list[0].t, `${name}(${list.map((v) => this.text(v)).join(', ')})`);
      const at = (i: number) =>
        settle(
          kind,
          f.fold(...list.map((v) => (n === 1 ? v.c : (v.c as Const[])[i]) as number)),
          line,
        );
      return this.folded(list[0].t, n === 1 ? at(0) : Array.from({ length: n }, (_, i) => at(i)));
    }
    if (Object.hasOwn(LIBRARY, name)) {
      const f = LIBRARY[name];
      count(f.n);
      // The root of a constant is exact in doubles; every other function is called at run time,
      // even with constant arguments, so that its bits are the library's.
      const x = args[0].c;
      if (name === 'sqrt' && typeof x === 'number' && x >= 0) {
        const kind = (args[0].t as NumType).kind === 'f32' ? 'f32' : 'afloat';
        return this.folded(num(kind), settle(kind, Math.sqrt(x), line));
      }
      const list = float(args);
      const n = widths(list);
      if (name === 'smoothstep') {
        const inverse = this.inverseSpan(list[0], list[1]);
        if (inverse)
          return this.library(`exRamp${suffix(n)}`, [list[0], inverse, list[2]], list[2].t);
      }
      // exExp2, exLog2 and exAtan2 are exp2, log2 and atan2 of a scalar.
      const taken = n === 2 && (name === 'exp' || name === 'log' || name === 'atan');
      if (taken) return this.library(`${f.ex}V2`, list, num('f32', 2));
      return this.library(f.ex + suffix(n), list, num('f32', n));
    }
    if (Object.hasOwn(PACKING, name)) {
      const f = PACKING[name];
      count(1);
      return this.library(f.ex, [this.coerce(args[0], f.from, line)], f.to);
    }
    switch (name) {
      case 'mix': {
        count(3);
        const list = float(args);
        const n = widths(list.slice(0, 2));
        const nt = (list[2].t as NumType).n;
        if (nt !== n && nt !== 1) fail(line, `mix by ${list[2].t.key}`);
        return this.library(
          `exMix${suffix(n)}`,
          [list[0], list[1], this.splat(list[2], n)],
          num('f32', n),
        );
      }
      case 'select': {
        count(3);
        const cond = args[2];
        if (cond.t.k !== 'num' || cond.t.kind !== 'bool')
          return fail(line, `select by ${cond.t.key}`);
        if (typeof cond.c === 'boolean' && args[0].c !== undefined && args[1].c !== undefined) {
          const pair = this.unify(args.slice(0, 2), line, false);
          return pair[cond.c ? 1 : 0];
        }
        const pair = this.unify(args.slice(0, 2), line, true);
        const n = widths(pair);
        if (cond.t.n !== 1 && cond.t.n !== n) fail(line, `select by ${cond.t.key}`);
        const list = [...pair, cond].map((v) => this.text(v));
        return this.value(pair[0].t, `select(${list.join(', ')})`);
      }
      case 'any':
      case 'all': {
        count(1);
        const { t } = args[0];
        if (t.k !== 'num' || t.kind !== 'bool') return fail(line, `${name} of ${t.key}`);
        return this.value(num('bool'), `${name}(${this.text(args[0])})`);
      }
      case 'dot': {
        count(2);
        const list = this.unify(args, line, true);
        const n = widths(list);
        const { kind } = list[0].t as NumType;
        if (n === 1 || kind === 'bool') fail(line, `dot of ${list[0].t.key}`);
        if (kind === 'f32') return this.library(`exDot${n}`, list, num('f32'));
        return this.value(num(kind), `dot(${list.map((v) => this.text(v)).join(', ')})`);
      }
      case 'length':
      case 'normalize':
      case 'distance':
      case 'cross': {
        count(name === 'length' || name === 'normalize' ? 1 : 2);
        const list = float(args);
        const n = widths(list);
        if (name === 'cross' ? n !== 3 : name === 'normalize' && n === 1)
          fail(line, `${name} of ${list[0].t.key}`);
        const ex = `ex${name[0].toUpperCase()}${name.slice(1)}${name === 'cross' ? '' : suffix(n)}`;
        const scalar = name === 'length' || name === 'distance';
        return this.library(ex, list, scalar ? num('f32') : list[0].t);
      }
      default:
        return fail(line, `the function ${name} is not supported`);
    }
  }
}

/**
 * Rewrites a module for its entry point. What the entry point does not reach is left out, also
 * bindings: an automatic pipeline layout omits those of the original too, so a dispatcher passes
 * the same buffers as before, and a uniform of 16 zero bytes at `zeroBinding`.
 */
export function exactWgsl(source: string, options: { entry?: string } = {}): ExactKernel {
  return new Rewriter(new Parser(tokenize(source)).module()).run(options.entry ?? 'main');
}
