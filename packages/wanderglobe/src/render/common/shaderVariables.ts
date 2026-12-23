/**
 * Keeps generated shaders inside WGSL's limit on private variables (WP-2.153, D-958).
 *
 * WGSL lets a shader stage hold 8,192 bytes of private variables, and three's node builder
 * declares one for every value it names: the ground's fragment stage asked for 10,940 bytes.
 * Chromium does not check; Safari refuses the shader, so an iPhone drew the walk without its ground
 * ("setPipeline: invalid RenderPipeline"). Most of these variables are written once and only
 * read after that, in the block that wrote them. Such a variable is a `let`, which counts
 * for nothing and computes the same. What is left is shared between the private variables and
 * the entry point's own, which have a limit of the same size each.
 */

/** The bytes WGSL guarantees a stage's private variables, and a function's own: Safari's most. */
export const PRIVATE_BYTES_MOST = 8192;

const DECLARED = /^[ \t]*var<private>\s+(nodeVar\d+)\s*:\s*([^;=]+);[ \t]*$/gm;
const ENTRY = /@(?:vertex|fragment|compute)\b/;

interface NodeVariable {
  type: string;
  writes: number;
  /** Where the one write's statement begins, and the blocks open there. */
  at: number;
  blocks: number[];
  keep: boolean;
  /** Another function reads or writes it. */
  shared: boolean;
}

/**
 * The shader with every `nodeVar` that is written once, and read only after that and inside the
 * same block, as a `let`. Everything else stays as it is, and so does code three did not
 * generate.
 */
export function leanPrivateVariables(code: string): string {
  const entry = code.search(ENTRY);
  if (entry < 0) return code;
  const vars = new Map<string, NodeVariable>();
  for (const m of code.matchAll(DECLARED))
    vars.set(m[1]!, {
      type: m[2]!.trim(),
      writes: 0,
      at: -1,
      blocks: [],
      keep: false,
      shared: false,
    });
  if (vars.size === 0) return code;

  // Another function that reads a private variable needs it private; one that declares its own
  // variable of the name does not.
  for (const body of code
    .slice(0, entry)
    .split(/^(?=fn )/m)
    .slice(1)) {
    const own = new Set([...body.matchAll(/\bvar\s+(nodeVar\d+)\b/g)].map((m) => m[1]!));
    for (const m of body.matchAll(/\bnodeVar\d+\b/g)) {
      const v = own.has(m[0]) ? undefined : vars.get(m[0]);
      if (v) v.keep = v.shared = true;
    }
  }

  const main = code.slice(entry);
  const open: number[] = [];
  let block = 0;
  for (const m of main.matchAll(/[{}]|\bnodeVar\d+\b/g)) {
    if (m[0] === '{') open.push(++block);
    else if (m[0] === '}') open.pop();
    else {
      const v = vars.get(m[0]);
      if (!v || v.keep) continue;
      const line = main.lastIndexOf('\n', m.index) + 1;
      const after = main.slice(m.index + m[0].length, m.index + m[0].length + 3);
      if (/^\s*$/.test(main.slice(line, m.index)) && /^ = /.test(after)) {
        const end = main.indexOf('\n', m.index);
        const whole = main.slice(m.index, end < 0 ? main.length : end).trimEnd();
        const again = new RegExp(`\\b${m[0]}\\b`).test(whole.slice(m[0].length));
        if (++v.writes > 1 || again || !/^[^;{}]*;$/.test(whole)) v.keep = true;
        v.at = m.index;
        v.blocks = [...open];
      } else if (v.writes === 0 || !v.blocks.every((b, i) => open[i] === b)) {
        // Read before it is written, or outside the block that wrote it.
        v.keep = true;
      } else if (/^\s*(?:[-+*/%&|^]|<<|>>)?=(?!=)|^\s*(?:\+\+|--)|^[.[]/.test(after)) {
        // Written in part or in place; a read of a component is no write.
        const rest = main.slice(m.index, main.indexOf('\n', m.index) + 1);
        const starts = /^\s*$/.test(main.slice(line, m.index));
        if (starts || !/^nodeVar\d+[.[]/.test(rest)) v.keep = true;
      }
      if (main[m.index - 1] === '&' && main[m.index - 2] !== '&') v.keep = true;
    }
  }

  const lets = [...vars].filter(([, v]) => !v.keep && v.writes === 1);
  const gone = new Set(lets.map(([name]) => name));
  // What is left goes half into the entry point, whose own variables WGSL counts apart.
  const left = [...vars].filter(([name]) => !gone.has(name));
  let bytes = left.reduce((sum, [, v]) => sum + typeBytes(v.type), 0);
  let locals = '';
  let moved = 0;
  if (bytes > PRIVATE_BYTES_MOST / 4)
    for (const [name, v] of left) {
      if (v.shared || moved >= bytes) continue;
      locals += `\tvar ${name} : ${v.type};\n`;
      moved += typeBytes(v.type);
      bytes -= typeBytes(v.type);
      gone.add(name);
    }
  if (gone.size === 0) return code;
  const head = code
    .slice(0, entry)
    .replace(DECLARED, (line, name: string) => (gone.has(name) ? '' : line));
  // The entry point's body begins at the first brace that ends a line after its name.
  const begins = main.indexOf('{\n', main.search(/\bfn\s/)) + 2;
  let out = main.slice(0, begins) + locals;
  let from = begins;
  for (const [name, v] of lets.sort((a, b) => a[1].at - b[1].at)) {
    out += `${main.slice(from, v.at)}let ${name} : ${v.type}`;
    from = v.at + name.length;
  }
  return head + out + main.slice(from);
}

/** A variable's bytes, a vector of three counted as four. */
function typeBytes(type: string): number {
  const array = /^array<\s*(.+?)\s*,\s*(\d+)u?\s*>$/.exec(type);
  if (array) return typeBytes(array[1]!) * Number(array[2]);
  const mat = /^mat(\d)x(\d)/.exec(type);
  if (mat) return Number(mat[1]) * (mat[2] === '2' ? 8 : 16);
  const vec = /^vec(\d)/.exec(type);
  if (vec) return vec[1] === '2' ? 8 : 16;
  return /^(?:f32|i32|u32|bool)$/.test(type) ? 4 : 0;
}

/**
 * The bytes of variables a shader declares, private and in its largest function: what a test holds
 * against `PRIVATE_BYTES_MOST`. The varyings and outputs three keeps in structs are left out, at
 * most some 300 bytes.
 */
export function variableBytes(code: string): { private: number; function: number } {
  const sum = (text: string, of: RegExp) =>
    [...text.matchAll(of)].reduce((n, m) => n + typeBytes(m[1]!.trim()), 0);
  return {
    private: sum(code, /^[ \t]*var<private>\s+\w+\s*:\s*([^;=]+)/gm),
    function: Math.max(
      ...code.split(/^(?=\s*fn )/m).map((f) => sum(f, /\bvar\s+\w+\s*:\s*([^;=]+)/g)),
    ),
  };
}

/**
 * Whether this browser holds shaders to the limit: every one on WebKit, Chrome on an iPhone
 * among them. Elsewhere the shaders stay as three writes them.
 */
export function limitsShaderVariables(vendor = globalThis.navigator?.vendor): boolean {
  return vendor?.startsWith('Apple') === true;
}

/** Every shader the device compiles goes through `leanPrivateVariables`. */
export function leanShaders<T extends Pick<GPUDevice, 'createShaderModule'>>(device: T): T {
  const create = device.createShaderModule.bind(device);
  device.createShaderModule = (d) =>
    create({ label: d.label ?? '', code: leanPrivateVariables(d.code) });
  return device;
}
