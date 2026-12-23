/**
 * What tools/browser.memory.mjs puts into the app's page (WP-2.153): a count of the WebGPU memory
 * the page asks for, made outside the app so that a build of any age can be measured, and the
 * stand-ins a software driver needs. Each function runs in the page before the app's scripts.
 */

/**
 * Counts what `createBuffer` and `createTexture` ask for until `destroy`, in `window.__gpu`:
 * now, the most so far, and by the function of the app's that asked (its stack; a build with
 * `--minify false` keeps the names) with the label and the format. What the browser frees
 * without a `destroy` (a buffer the page dropped) still counts: the numbers are upper bounds.
 */
export function countGpu() {
  const g = (window.__gpu = {
    buffers: 0,
    textures: 0,
    peak: 0,
    peakStep: '',
    parts: new Map(),
    step: '',
    /** When the device was lost (ms since the page began): the count stands still from then. */
    lost: 0,
  });
  const BYTES = {
    r8unorm: 1,
    r8uint: 1,
    r8snorm: 1,
    rg8unorm: 2,
    r16float: 2,
    r16uint: 2,
    depth16unorm: 2,
    rg16float: 4,
    r32float: 4,
    r32uint: 4,
    r32sint: 4,
    depth32float: 4,
    'depth24plus-stencil8': 4,
    'depth32float-stencil8': 8,
    rgba16float: 8,
    rgba16uint: 8,
    rg32float: 8,
    rgba32float: 16,
    rgba32uint: 16,
  };
  /** The first frames of the stack that are not three's or this file's. */
  const who = () => {
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 40;
    const lines = (new Error().stack ?? '').split('\n').slice(3);
    Error.stackTraceLimit = limit;
    const names = [];
    for (const l of lines) {
      const m = /at (?:async )?(?:new )?([\w$.<>]+) /.exec(l);
      if (!m || names.at(-1) === m[1]) continue;
      if (/webgpuSupport|three/.test(l) && !/\/(src|main)/.test(l)) continue;
      names.push(m[1]);
      if (names.length >= 6) break;
    }
    return names.join(' < ');
  };
  const add = (key, n) => {
    if (g.lost) return;
    const p = g.parts.get(key) ?? { bytes: 0, count: 0, made: 0 };
    p.bytes += n;
    p.count += Math.sign(n);
    if (n > 0) p.made += n;
    g.parts.set(key, p);
    const now = g.buffers + g.textures;
    if (now > g.peak) {
      g.peak = now;
      g.peakStep = g.step;
    }
  };
  const track = (o, kind, bytes, name) => {
    const key = `${kind} ${name.replace(/\d+/g, '#')} | ${who()}`;
    if (!g.lost) g[kind === 'buffer' ? 'buffers' : 'textures'] += bytes;
    add(key, bytes);
    const destroy = o.destroy;
    let live = true;
    o.destroy = function () {
      if (live) {
        live = false;
        if (!g.lost) g[kind === 'buffer' ? 'buffers' : 'textures'] -= bytes;
        add(key, -bytes);
      }
      return destroy.call(this);
    };
    return o;
  };
  const D = GPUDevice.prototype;
  const request = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (...a) {
    const device = await request.apply(this, a);
    void device.lost.then((i) => {
      if (i.reason !== 'destroyed') g.lost ||= performance.now();
    });
    return device;
  };
  const buffer = D.createBuffer;
  D.createBuffer = function (d) {
    return track(buffer.call(this, d), 'buffer', d.size, d.label ?? '');
  };
  const texture = D.createTexture;
  D.createTexture = function (d) {
    const s = d.size;
    const [w, h = 1, l = 1] = Array.isArray(s)
      ? s
      : [s.width, s.height ?? 1, s.depthOrArrayLayers ?? 1];
    let bytes = 0;
    for (let m = 0; m < (d.mipLevelCount ?? 1); m++)
      bytes +=
        Math.max(1, w >> m) *
        Math.max(1, h >> m) *
        (d.dimension === '3d' ? Math.max(1, l >> m) : l);
    bytes *= (BYTES[d.format] ?? 4) * (d.sampleCount ?? 1);
    const name = `${d.format}${d.sampleCount > 1 ? ` x${d.sampleCount}` : ''} ${d.label ?? ''}`;
    return track(texture.call(this, d), 'texture', bytes, name);
  };
  const Original = window.Worker;
  g.workers = [];
  window.Worker = class extends Original {
    constructor(url, o) {
      super(url, o);
      const w = { url: String(url).split('/').pop().replace(/-.*/, ''), live: true };
      g.workers.push(w);
      const end = this.terminate.bind(this);
      this.terminate = () => ((w.live = false), end());
    }
  };
}

/** A frame begins only once the last one's GPU work is done: a software driver's queue fills the memory otherwise. */
export function paceFrames() {
  const queues = new Set();
  const submit = GPUQueue.prototype.submit;
  GPUQueue.prototype.submit = function (...a) {
    queues.add(this);
    return submit.apply(this, a);
  };
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (f) => {
    void Promise.all([...queues].map((q) => q.onSubmittedWorkDone().catch(() => {}))).then(() =>
      raf(f),
    );
    return 0;
  };
}

/**
 * A stand-in for the tile kernel: Chromium's lavapipe takes over 12 GB to compile the real one.
 * The tiles are then the global map's own smooth ground; their buffers, their number and the
 * caches they fill are the real ones, their relief is not.
 */
export function standInTiles() {
  const make = GPUDevice.prototype.createShaderModule;
  GPUDevice.prototype.createShaderModule = function (d) {
    const c = d.code;
    if (c.length > 60_000 && /outSample/.test(c) && /@compute/.test(c)) {
      const i = c.indexOf('@compute');
      const head = c.slice(0, i);
      const entry = c.slice(i);
      const cut = entry.indexOf(';', entry.indexOf('let slot')) + 1;
      const uses = [...head.matchAll(/@binding\(\d+\) var<[^>]*> (\w+)/g)]
        .map((m) => `_ = &${m[1]};`)
        .join(' ');
      d = {
        ...d,
        code: `${head}${entry.slice(0, cut)}
          ${uses}
          let h = heightAt(d); let lake = lakeLevelAt(d); let m = matWord(dirCell(d), 0);
          var b = m & 0xffu; if (h > 0.0 && b < 2u) { b = 7u; }
          outSample[slot] = vec4u(bitcast<u32>(h), bitcast<u32>(lake), b | (m & 0xff000000u), 0u);
        }`,
      };
      console.info('[memory] the stand-in for the tile kernel');
    }
    return make.call(this, d);
  };
}

/**
 * The typed arrays reachable from `window.wanderglobe` (?dev), each buffer counted once under the
 * path that reaches it first (breadth first), as `[path, bytes]` by the first two names.
 */
export function reachableArrays() {
  const root = window.wanderglobe;
  if (!root) return [];
  const seen = new Set();
  const parts = new Map();
  let queue = Object.entries(root).map(([k, v]) => [k, v, 1]);
  while (queue.length) {
    const next = [];
    for (const [path, v, depth] of queue) {
      if (v === null || typeof v !== 'object' || seen.has(v)) continue;
      seen.add(v);
      if (v instanceof Node || v === window || v instanceof EventTarget) continue;
      const b = ArrayBuffer.isView(v) ? v.buffer : v instanceof ArrayBuffer ? v : null;
      if (b) {
        if (b !== v && seen.has(b)) continue;
        seen.add(b);
        parts.set(path, (parts.get(path) ?? 0) + b.byteLength);
        continue;
      }
      const items =
        v instanceof Map
          ? [...v.values()].map((x) => ['', x])
          : v instanceof Set || Array.isArray(v)
            ? [...v].map((x) => ['', x])
            : Object.entries(v);
      for (const [k, x] of items)
        next.push([depth < 3 && k && !/^\d+$/.test(k) ? `${path}.${k}` : path, x, depth + 1]);
    }
    queue = next;
  }
  return [...parts].sort((a, b) => b[1] - a[1]);
}
