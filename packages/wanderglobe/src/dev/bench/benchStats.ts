/**
 * What the terrain benchmark (P-017, WP-1.11) measures in a frame of the world view, shared
 * by its two runners: headless (tools/terrainBench.preview.ts) and in the browser
 * (browserBench.ts). The sections of `WorldScene` it times, the counters it reads from the
 * scene after a frame, the draw calls it counts by pass and material with three's own path by
 * part, and the statistics it summarizes them with.
 */
import type { WorldScene } from '../../render/world/worldScene';
import type { LayerName } from '../../profiles/layers';
import { setSoftForms } from '../../render/common/models/softForms';
import { enableSagaStudy } from '../../render/world/sagaStudy';
import { FOREST_PAINT, setForestPaint } from '../../render/world/forest/forestPaint';
import { COVER_LOOK, coverPaintParts, setCoverPaint } from '../../render/world/ground/coverPaint';
import { setObjectPaint } from '../../render/common/models/materialPaint';
import { SNOW_LINE_ON } from '../../render/common/snowLineNode';

/** The scene's sections timed per frame: a label, the object and its method. */
export const SECTIONS: readonly [string, (s: WorldScene) => object, string][] = [
  ['terrain', (s) => s.terrain, 'update'],
  ['forest', (s) => s.forest, 'update'],
  ['cover', (s) => s.groundCover, 'update'],
  ['floor', (s) => s.forestFloor, 'update'],
  ['structures', (s) => s.structures, 'update'],
  ['cities', (s) => s.cities, 'update'],
  ['bridges', (s) => s.bridges, 'update'],
  ['sites', (s) => s.sites, 'update'],
  ['tunnels', (s) => s.tunnels, 'update'],
  ['shadows', (s) => s.shadows, 'update'],
  ['volumetrics', (s) => s.volumetrics, 'update'],
  ['draw', (s) => s, 'draw'],
];

/**
 * Wraps `obj[name]` so each call adds its wall time (ms) to `acc[label]`, and one to
 * `calls[label]` where that is given. With a `gate`, only while its `timing` is true: the call
 * goes through untimed otherwise.
 */
export function timeMethod(
  obj: object,
  name: string,
  label: string,
  acc: Record<string, number>,
  calls?: Record<string, number>,
  gate?: { timing: boolean },
): void {
  const o = obj as Record<string, (...args: unknown[]) => unknown>;
  const f = o[name]!.bind(obj);
  o[name] = (...args: unknown[]) => {
    if (gate && !gate.timing) return f(...args);
    if (calls) calls[label] = (calls[label] ?? 0) + 1;
    const t0 = performance.now();
    try {
      return f(...args);
    } finally {
      acc[label] = (acc[label] ?? 0) + performance.now() - t0;
    }
  };
}

/** Times every section of `SECTIONS` on `scene` into `acc` (ms per frame; reset it per frame). */
export function timeSections(scene: WorldScene, acc: Record<string, number>): void {
  for (const [label, of, method] of SECTIONS) timeMethod(of(scene), method, label, acc);
}

/**
 * The scene's other calls in a frame and the sections' own parts, timed beside the sections
 * (2027-01-01): a label, the object and its method. They are kept apart from `SECTIONS` and are
 * never summed with them, since some lie inside a section and `render` holds them all: a label
 * with a dot is a part of the section before the dot (`terrain.cut` of `terrain`), `render` is
 * the whole of `WorldScene.render`, and the rest are calls of `render` that no section times.
 * So `render` less the sections and less the labels without a dot is what is still unnamed.
 * An object or a method a scene does not have is left out.
 */
export const PARTS: readonly [string, (s: WorldScene) => unknown, string][] = [
  ['render', (s) => s, 'render'],
  ['camera', (s) => s.observer, 'update'],
  ['chase', (s) => s.chase, 'update'],
  ['clouds', (s) => s.clouds, 'update'],
  ['cloudBake', (s) => s.clouds, 'bake'],
  ['lighting', (s) => s.lighting, 'update'],
  ['sky', (s) => s.lighting.atmosphere, 'bakeSky'],
  ['weatherState', (s) => s.weatherState, 'update'],
  ['lightning', (s) => s.lightning, 'update'],
  ['precipitation', (s) => s.precipitation, 'update'],
  ['entities', (s) => s.entities, 'update'],
  ['effects', (s) => s.effects, 'update'],
  ['openings', (s) => s.openings, 'update'],
  ['grass', (s) => s.grass, 'update'],
  ['grown', (s) => s.grown, 'update'],
  ['obstacles', (s) => (s as unknown as { obstacleHost: object }).obstacleHost, 'update'],
  ['fields', (s) => s.fieldBoundaries, 'update'],
  ['objectShadows', (s) => s.objectShadows, 'update'],
  ['carriedLight', (s) => s.carriedLight, 'update'],
  // The terrain's own parts: the cut's step, the tiles asked of the GPU, the look-ahead, the
  // slots rebuilt and renewed, the instances written.
  ['terrain.cut', (s) => s.terrain.lodCut, 'update'],
  ['terrain.load', (s) => s.terrain, 'loadBatch'],
  ['terrain.prefetch', (s) => s.terrain, 'requestPrefetch'],
  ['terrain.refresh', (s) => s.terrain, 'refreshSlots'],
  ['terrain.renew', (s) => s.terrain, 'renew'],
  ['terrain.near', (s) => s.terrain, 'watchNear'],
  ['terrain.write', (s) => s.terrain, 'writeTerrain'],
  ['terrain.openings', (s) => s.terrain, 'updateOpenings'],
];

/** Times every part of `PARTS` the scene has into `acc` (ms per frame; reset it per frame). */
export function timeParts(scene: WorldScene, acc: Record<string, number>): void {
  for (const [label, of, method] of PARTS) {
    let obj: unknown;
    try {
      obj = of(scene);
    } catch {
      continue;
    }
    if (typeof obj !== 'object' || obj === null) continue;
    if (typeof (obj as Record<string, unknown>)[method] !== 'function') continue;
    timeMethod(obj, method, label, acc);
  }
}

/** What the page wrote to the GPU's queue since `reset`: the calls and their bytes. */
export interface QueueWrites {
  /** `writeBuffer` calls, and the bytes they carried. */
  buffers: number;
  bufferBytes: number;
  /** `writeTexture` calls. */
  textures: number;
  /** The buffer writes by their size in bytes: a table of uniforms shows as its own size. */
  sizes: Map<number, number>;
  reset(): void;
}

/** Adds a frame's buffer writes by size to a run's. */
export function addWriteSizes(run: Map<number, number>, frame: QueueWrites | null): void {
  if (frame) for (const [bytes, n] of frame.sizes) run.set(bytes, (run.get(bytes) ?? 0) + n);
}

/** A run's buffer writes by size, per frame: the `most` sizes that carried the most bytes. */
export function writeSizes(
  run: ReadonlyMap<number, number>,
  frames: number,
  most = 16,
): { bytes: number; perFrame: number }[] {
  return [...run.entries()]
    .sort((a, b) => b[0] * b[1] - a[0] * a[1])
    .slice(0, most)
    .map(([bytes, n]) => ({ bytes, perFrame: round(n / Math.max(1, frames), 1) }));
}

/**
 * Counts the writes to the device's queue of a three renderer (2027-01-01): three r187 writes a
 * uniform buffer per drawn object, and an array of uniforms whole with every draw, so the count
 * says how much of a frame's drawing is such writes. Null where the renderer has no WebGPU
 * device to count on.
 */
export function countQueueWrites(renderer: object): QueueWrites | null {
  const device = (renderer as { backend?: { device?: GPUDevice } }).backend?.device;
  const queue = device?.queue;
  if (!queue || typeof queue.writeBuffer !== 'function') return null;
  const out: QueueWrites = {
    buffers: 0,
    bufferBytes: 0,
    textures: 0,
    sizes: new Map(),
    reset() {
      this.buffers = this.bufferBytes = this.textures = 0;
      this.sizes.clear();
    },
  };
  const writeBuffer = queue.writeBuffer.bind(queue) as (...a: unknown[]) => undefined;
  const writeTexture = queue.writeTexture.bind(queue) as (...a: unknown[]) => undefined;
  const q = queue as unknown as Record<string, (...a: unknown[]) => undefined>;
  q.writeBuffer = (...a: unknown[]) => {
    const data = a[2] as ArrayBuffer | ArrayBufferView;
    // Offset and size count the view's elements, bytes for a plain buffer.
    const each = ArrayBuffer.isView(data)
      ? ((data as unknown as { BYTES_PER_ELEMENT?: number }).BYTES_PER_ELEMENT ?? 1)
      : 1;
    const size = a[4] as number | undefined;
    const from = (a[3] as number | undefined) ?? 0;
    const bytes = size !== undefined ? size * each : data.byteLength - from * each;
    out.buffers++;
    out.bufferBytes += bytes;
    out.sizes.set(bytes, (out.sizes.get(bytes) ?? 0) + 1);
    return writeBuffer(...a);
  };
  q.writeTexture = (...a: unknown[]) => {
    out.textures++;
    return writeTexture(...a);
  };
  return out;
}

/** What a render call of three draws and into what: the name the benchmark gives a pass. */
export function passLabel(renderer: object, scene: object, camera: object): string {
  const target = (
    renderer as {
      getRenderTarget(): { texture?: { name?: string }; width: number; height: number } | null;
    }
  ).getRenderTarget();
  const { name, type } = scene as { name?: string; type?: string };
  const into = target
    ? target.texture?.name || `target ${target.width}×${target.height}`
    : 'canvas';
  const by = (camera as { type?: string }).type === 'OrthographicCamera' ? ' (ortho)' : '';
  return `${name || type || 'scene'}${by} → ${into}`;
}

/**
 * three's path for each drawn object (r187, `Renderer._renderObjectDirect`), timed by part
 * (2027-01-01): a label, the object, its method, and whether the method is three's own, which
 * nothing but this watch wraps. `object` is the whole of the path for an object, from the render
 * list's hand-over to its draw; `geometries`, `nodes`, `bindings` and `pipelines` are its
 * `updateForRender` steps, `bindings.shared` the bindings' step for an object whose refresh is
 * of the shared uniforms alone (`updateSharedForRender`, which then stands in for `geometries`
 * and `bindings`), and `backend.draw` the draw's own WebGPU calls; what `object` has beyond them
 * is the render object's lookup, the refresh test and the nodes' updates before and after.
 * `queue.writeBuffer` and `device.createBindGroup` are the browser's own calls, which lie inside
 * the bindings' steps and `geometries` (the first outside the path too, for the layers' own
 * writes). `matrices`, which `watchDraws` adds, is the scene's `updateMatrixWorld` at the head of
 * a render call, before any object. They are inner parts of three: one that is missing is left
 * out.
 *
 * A call takes microseconds and a browser's clock steps by 0.1 ms, so only the means over a run
 * say anything, and each holds its share of the clock's own time: two readings a call. That is
 * a dozen readings and more a drawn object, which the frame's own times would show, so a runner
 * times the path in one frame of several (`DrawWatch.timing`). In the other frames three's own
 * methods are back in their places without a timer and the draw goes round its own; the
 * browser's calls and `matrices` keep theirs, which lets a call through on a test of the flag.
 */
export const RENDERER_PARTS: readonly [
  label: string,
  of: (r: RendererInner) => unknown,
  method: string,
  own?: true,
][] = [
  ['object', (r) => r, '_renderObjectDirect', true],
  ['geometries', (r) => r._geometries, 'updateForRender', true],
  ['nodes', (r) => r._nodes, 'updateForRender', true],
  ['bindings', (r) => r._bindings, 'updateForRender', true],
  ['bindings.shared', (r) => r._bindings, 'updateSharedForRender', true],
  ['pipelines', (r) => r._pipelines, 'updateForRender', true],
  ['backend.draw', (r) => r.backend, 'draw'],
  ['queue.writeBuffer', (r) => r.backend?.device?.queue, 'writeBuffer'],
  ['device.createBindGroup', (r) => r.backend?.device, 'createBindGroup'],
];

/**
 * three's path for each drawn object is timed by part in one frame of so many, unless a run
 * says otherwise: its timers would add to every frame's time, and seven has no share in the
 * periods of what the layers do every second or fourth frame. The timed frames are slower by
 * what the timers take, so a run's times over the others are given apart (`summarizeUntimed`).
 */
export const SPLIT_EVERY = 7;

/** The inner parts of three's renderer that the benchmark reads (r187); it types none of them. */
interface RendererInner {
  backend?: { device?: { queue?: object } };
  _geometries?: object;
  _nodes?: object;
  _bindings?: object;
  _pipelines?: object;
}

/** A render pass's draws since `reset`. */
export interface PassDraws {
  /** The render calls under this name. */
  renders: number;
  /** Draw calls, and the objects that came to the draw with nothing to draw. */
  draws: number;
  empty: number;
  /** The page's time in the render calls (ms), and of it in three's path for each object. */
  ms: number;
  objectMs: number;
  /** The draw calls by the drawn object's material. */
  materials: Map<string, number>;
}

/** What three drew since `reset`, by render pass and material, and its path's time by part. */
export interface DrawWatch {
  /** The passes by name (`passLabel`). */
  readonly passes: Map<string, PassDraws>;
  /** The time (ms) and the calls of `RENDERER_PARTS`; empty where the path is not split. */
  readonly ms: Record<string, number>;
  readonly calls: Record<string, number>;
  /** Whether three's path can be timed by part at all. */
  readonly split: boolean;
  /**
   * Whether it is timed now: a runner sets it before a frame is drawn and clears it after;
   * always false without `split`. Setting it puts the timers on three's own methods, clearing it
   * takes them off again.
   */
  timing: boolean;
  reset(): void;
}

/**
 * Counts the draw calls of a three renderer by render pass and by the drawn object's material
 * (2027-01-01), by wrapping the backend's draw as `countQueueWrites` wraps the queue: a draw
 * costs a map's increment more, and nothing where no benchmark runs. A material is known by its
 * name, by its type where it has none. It is the object's own material: a pass that draws with
 * materials of its own, as the objects' shadow pass does, still says whose draws they are.
 * Each render call is timed whole, and with `split` three's path for each object by part
 * (`RENDERER_PARTS`) while `timing` is set. While it is not, a drawn object costs what it did
 * before the watch but for the count: three's own methods (`own`) are back in their places, the
 * draw goes round its timer, and only the queue's writes, which the count of the writes wraps
 * after this, pass a timer that lets them through. One watch a renderer times by part: a second
 * counts as the first does, but may find its timers taken off with the first's. Null where the
 * renderer has no backend to wrap.
 */
export function watchDraws(renderer: object, split = true): DrawWatch | null {
  type Named = { name?: string; type?: string };
  type Drawn = { material: Named; object?: { material?: Named | Named[] } };
  type Info = { render: { drawCalls: number } };
  type Render = (scene: object, camera: object) => unknown;
  const r = renderer as RendererInner & { render?: Render };
  const backend = r.backend as { draw?: (object: Drawn, info: Info) => void } | undefined;
  if (typeof backend?.draw !== 'function' || typeof r.render !== 'function') return null;
  const passes = new Map<string, PassDraws>();
  const ms: Record<string, number> = {};
  const calls: Record<string, number> = {};
  /** The timers' own flag: they let a call through while it is false. */
  const gate = { timing: split };
  /** three's own methods as they were (`plain`) and with their timers (`timed`). */
  const swaps: { of: Record<string, unknown>; method: string; plain: unknown; timed: unknown }[] =
    [];
  const watch: DrawWatch = {
    passes,
    ms,
    calls,
    split,
    get timing() {
      return gate.timing;
    },
    set timing(on: boolean) {
      const timing = on && split;
      if (timing === gate.timing) return;
      gate.timing = timing;
      // One that something else has wrapped since stays as it is, behind its timer's flag.
      for (const m of swaps)
        if (m.of[m.method] === (timing ? m.plain : m.timed))
          m.of[m.method] = timing ? m.timed : m.plain;
    },
    reset() {
      for (const p of passes.values()) {
        p.renders = p.draws = p.empty = p.ms = p.objectMs = 0;
        p.materials.clear();
      }
      for (const k of Object.keys(ms)) ms[k] = calls[k] = 0;
    },
  };
  /** Times a part of three's path while the watch is timing; a part never called still shows. */
  const time = (obj: object, method: string, label: string) => {
    timeMethod(obj, method, label, ms, calls, gate);
    ms[label] ??= 0;
    calls[label] ??= 0;
  };
  // The draw as it is, for the frames that are not timed.
  const plainDraw = backend.draw.bind(backend);
  if (split)
    for (const [label, of, method, own] of RENDERER_PARTS) {
      const obj = maybe(() => of(r)) as Record<string, unknown> | null | undefined;
      if (typeof obj?.[method] !== 'function') continue;
      const plain = obj[method];
      time(obj, method, label);
      if (label === 'bindings') countBindings(obj, method, ms, calls);
      if (own) swaps.push({ of: obj, method, plain, timed: obj[method] });
    }
  const passOf = (label: string): PassDraws => {
    let p = passes.get(label);
    if (!p) {
      p = { renders: 0, draws: 0, empty: 0, ms: 0, objectMs: 0, materials: new Map() };
      passes.set(label, p);
    }
    return p;
  };
  /** The pass of the render call under way. */
  let current: PassDraws | null = null;
  // Over the timed draw, so that the count is not in `backend.draw`'s time.
  const timedDraw = backend.draw.bind(backend);
  backend.draw = (object, info) => {
    const before = info.render.drawCalls;
    if (gate.timing) timedDraw(object, info);
    else plainDraw(object, info);
    const n = info.render.drawCalls - before;
    const p = current ?? passOf('outside a render call');
    if (n <= 0) {
      p.empty++;
      return;
    }
    const own = object.object?.material;
    const m = own && !Array.isArray(own) ? own : object.material;
    const key = m.name || m.type || 'material';
    p.draws += n;
    p.materials.set(key, (p.materials.get(key) ?? 0) + n);
  };
  const render = r.render.bind(r);
  const timed = new WeakSet<object>();
  r.render = (scene, camera) => {
    const p = passOf(passLabel(r, scene, camera));
    if (split && !timed.has(scene)) {
      timed.add(scene);
      if (typeof (scene as Record<string, unknown>).updateMatrixWorld === 'function')
        time(scene, 'updateMatrixWorld', 'matrices');
    }
    // A render call made inside another is in the time of both.
    const outer = current;
    current = p;
    p.renders++;
    const before = ms.object ?? 0;
    const t0 = performance.now();
    try {
      return render(scene, camera);
    } finally {
      p.ms += performance.now() - t0;
      p.objectMs += (ms.object ?? 0) - before;
      current = outer;
    }
  };
  return watch;
}

/** What the bindings' step looks at for an object, by kind (`countBindings`). */
const BINDING_KINDS = [
  'bindings.groups',
  'bindings.buffers',
  'bindings.textures',
  'bindings.samplers',
  'bindings.storage',
] as const;

/**
 * Counts what three's bindings' step goes through for each object (WP-2.310): its bind groups,
 * and in them the uniform buffers, the textures, the samplers and the storage buffers, each of
 * which the step looks at for every drawn object in every frame. The counts stand among the
 * parts' calls under `BINDING_KINDS`, with no time of their own; the count is taken outside the
 * step's timer, in the timed frames alone, and lies in `object`'s time.
 */
function countBindings(
  obj: Record<string, unknown>,
  method: string,
  ms: Record<string, number>,
  calls: Record<string, number>,
) {
  type Binding = {
    isUniformBuffer?: boolean;
    isSampledTexture?: boolean;
    isSampler?: boolean;
    isStorageBuffer?: boolean;
  };
  const inner = obj[method] as (this: unknown, renderObject: object) => unknown;
  const groupsOf = obj.getForRender as
    ((this: unknown, renderObject: object) => { bindings: Binding[] }[]) | undefined;
  if (typeof groupsOf !== 'function') return;
  for (const k of BINDING_KINDS) {
    ms[k] ??= 0;
    calls[k] ??= 0;
  }
  obj[method] = function (this: unknown, renderObject: object) {
    const groups = maybe(() => groupsOf.call(this, renderObject)) ?? [];
    calls['bindings.groups']! += groups.length;
    for (const g of groups)
      for (const b of g.bindings) {
        // A sampled texture is a sampler too, by three's classes: it counts as a texture.
        if (b.isSampledTexture) calls['bindings.textures']!++;
        else if (b.isSampler) calls['bindings.samplers']!++;
        else if (b.isStorageBuffer) calls['bindings.storage']!++;
        else if (b.isUniformBuffer) calls['bindings.buffers']!++;
      }
    return inner.call(this, renderObject);
  };
}

/** A run's draws: the frames' added up, and each frame's as a row of numbers. */
export class DrawRun {
  /**
   * The pass and the material of each column of a frame's row, in the order they first drew.
   * A row ends with the last column known when its frame was drawn: the columns past it are 0.
   */
  readonly keys: [pass: string, material: string][] = [];
  private readonly columns = new Map<string, Map<string, number>>();
  private readonly totals: number[] = [];
  /** A pass's sums; `timedMs` is its time in the frames whose objects were timed. */
  private readonly passes = new Map<string, Omit<PassDraws, 'materials'> & { timedMs: number }>();
  private readonly ms: Record<string, number> = {};
  private readonly calls: Record<string, number> = {};
  private frames = 0;
  /** The frames in which three's path was timed by part. */
  private timed = 0;

  /** Forgets the run: before a path's first frame. */
  clear(): void {
    this.keys.length = this.totals.length = this.frames = this.timed = 0;
    this.columns.clear();
    this.passes.clear();
    for (const k of Object.keys(this.ms)) delete this.ms[k];
    for (const k of Object.keys(this.calls)) delete this.calls[k];
  }

  /** Adds a frame's draws; returns them by column (`keys`), for the frame's record. */
  add(frame: DrawWatch | null): number[] | undefined {
    if (!frame) return undefined;
    this.frames++;
    const timed = frame.split && frame.timing;
    if (timed) this.timed++;
    const counts: [column: number, draws: number][] = [];
    for (const [pass, p] of frame.passes) {
      if (p.renders === 0 && p.draws === 0 && p.empty === 0) continue;
      let sum = this.passes.get(pass);
      if (!sum) {
        sum = { renders: 0, draws: 0, empty: 0, ms: 0, objectMs: 0, timedMs: 0 };
        this.passes.set(pass, sum);
      }
      sum.renders += p.renders;
      sum.draws += p.draws;
      sum.empty += p.empty;
      sum.ms += p.ms;
      sum.objectMs += p.objectMs;
      if (timed) sum.timedMs += p.ms;
      let columns = this.columns.get(pass);
      if (!columns) this.columns.set(pass, (columns = new Map()));
      for (const [material, n] of p.materials) {
        let column = columns.get(material);
        if (column === undefined) {
          column = this.keys.push([pass, material]) - 1;
          columns.set(material, column);
          this.totals.push(0);
        }
        this.totals[column]! += n;
        counts.push([column, n]);
      }
    }
    const row = new Array<number>(this.keys.length).fill(0);
    for (const [column, n] of counts) row[column] = n;
    for (const [k, v] of Object.entries(frame.ms)) this.ms[k] = (this.ms[k] ?? 0) + v;
    for (const [k, v] of Object.entries(frame.calls)) this.calls[k] = (this.calls[k] ?? 0) + v;
    return row;
  }

  /**
   * The run's means a frame: the draw calls by material over all passes, the `most` that drew
   * the most, and what the materials past them drew; each pass with its render calls, its draws,
   * the objects that came with nothing to draw, the page's time in it (ms) and its own
   * materials; and, over the `timedFrames` alone, three's path by part (ms and calls a frame),
   * null where no frame was timed, and for each pass its time in those frames and of that
   * three's path for each object (`timed`). Null for a run without a frame.
   */
  summary(most = 30) {
    if (this.frames === 0) return null;
    const per = (x: number, d = 2) => round(x / this.frames, d);
    const perTimed = (x: number, d = 4) => round(x / Math.max(1, this.timed), d);
    const parts = ['matrices', ...RENDERER_PARTS.map((p) => p[0]), ...BINDING_KINDS].filter(
      (k) => k in this.ms,
    );
    const top = (rows: [material: string, draws: number][]) =>
      rows
        .sort((a, b) => b[1] - a[1])
        .slice(0, most)
        .map(([material, n]) => ({ material, perFrame: per(n) }));
    const all = new Map<string, number>();
    this.keys.forEach(([, material], column) =>
      all.set(material, (all.get(material) ?? 0) + this.totals[column]!),
    );
    const ranked = [...all.entries()].sort((a, b) => b[1] - a[1]);
    return {
      materials: top(ranked),
      rest: {
        materials: Math.max(0, ranked.length - most),
        perFrame: per(ranked.slice(most).reduce((a, x) => a + x[1], 0)),
      },
      passes: [...this.passes.entries()]
        .sort((a, b) => b[1].draws - a[1].draws || b[1].ms - a[1].ms)
        .map(([pass, p]) => ({
          pass,
          renders: per(p.renders),
          draws: per(p.draws),
          empty: per(p.empty),
          ms: per(p.ms, 4),
          ...(this.timed
            ? { timed: { ms: perTimed(p.timedMs), objectMs: perTimed(p.objectMs) } }
            : {}),
          materials: top(
            this.keys.flatMap(([of, material], column) =>
              of === pass ? [[material, this.totals[column]!] as [string, number]] : [],
            ),
          ),
        })),
      timedFrames: this.timed,
      three: this.timed
        ? Object.fromEntries(
            parts.map((k) => [
              k,
              { ms: perTimed(this.ms[k]!), calls: perTimed(this.calls[k] ?? 0, 1) },
            ]),
          )
        : null,
    };
  }
}

/** The observer's heading and pitch as drawn (rad, to 0.0001), where the scene's camera has them. */
export function cameraLook(s: WorldScene): { heading?: number; pitch?: number } {
  const o = maybe(() => s.observer as unknown as { heading?: unknown; pitch?: unknown });
  return typeof o?.heading === 'number' && typeof o.pitch === 'number'
    ? { heading: round(o.heading, 4), pitch: round(o.pitch, 4) }
    : {};
}

/** The terrain's tile counters after a frame. */
export interface TerrainCounters {
  drawn: number;
  visited: number;
  meshes: number;
  dataTiles: number;
  pending: number;
  waiting: number;
  deepest: number;
  /** Tiles synthesized during this frame (between the previous frame and this one). */
  generated: number;
  /** Pages resident, and tiles so far synthesized into pages only and read back (WP-2.12c). */
  pages: number;
  pagedOnly: number;
  readBack: number;
  /** The CDLOD cut's leaves in view still morphing or waiting to split or merge (WP-2.13b). */
  settling: number;
  /**
   * Slots and meshes built so far by the detail kernel and on the CPU (WP-2.14b), the tiles'
   * samples resident on the GPU, and the leaves drawn with the tunnel mouths' material (WP-2.14a).
   */
  detailMeshes?: number;
  cpuMeshes?: number;
  samples?: number;
  mouthLeaves?: number;
  /** Tiles the look-ahead of a moving camera asks data for (2027-01-01). */
  ahead?: number;
  /**
   * The segment lists the drawn leaves' fragments loop over (WP-2.48): the longest list of
   * rivers, roads and lights among the leaves, and their mean length per leaf.
   */
  lists?: {
    riverMax: number;
    roadMax: number;
    lightMax: number;
    riverMean: number;
    roadMean: number;
    lightMean: number;
  };
  /**
   * The drawn triangles' size on screen (WP-2.48): the shares of the terrain's triangles in
   * leaves whose mean triangle covers under 1 and under 4 pixels, and the triangles drawn.
   */
  triangleSize?: { under1: number; under4: number; inView: number };
}

/** The scene's counters after a frame; `generatedBefore` is `terrain.stats.generated` before it. */
export function sceneCounters(s: WorldScene, generatedBefore: number) {
  const ts = s.terrain.stats;
  return {
    terrain: {
      drawn: ts.drawn,
      visited: ts.visited,
      meshes: ts.meshes,
      dataTiles: ts.dataTiles,
      pending: ts.pending,
      waiting: ts.waiting,
      deepest: ts.deepest,
      generated: ts.generated - generatedBefore,
      pages: ts.pages,
      pagedOnly: ts.pagedOnly,
      readBack: ts.readBack,
      settling: ts.settling,
      detailMeshes: ts.detailMeshes,
      cpuMeshes: ts.cpuMeshes,
      samples: ts.samples,
      mouthLeaves: ts.mouthLeaves,
      ahead: ts.ahead,
      lists: { ...ts.lists },
      triangleSize: { ...ts.triangleSize },
    } satisfies TerrainCounters,
    trees: s.forest.stats.instances,
    /** The trees' triangles drawn in the frame (instances times their model's, WP-2.46). */
    treeTriangles: s.forest.stats.triangles,
    /** Main-thread time the layers' builds took in the frame, under the shared budget (ms). */
    builds: s.builds.spentMs,
    coverPending: s.groundCover.stats.pending + s.forestFloor.stats.pending,
    cityPending: s.cities.stats.pending,
    /** What else was still to build (2027-01-01): tree parts, building tiles, grass nodes. */
    forestPending: s.forest.stats.pending,
    structuresPending: s.structures.stats.pending,
    grassPending: maybe(() => s.grass.stats.pending),
    /** The grass field's own time in the frame (ms), its part of `grass`. */
    grassFieldMs: maybe(() => round(s.grass.stats.fieldMs, 3)),
    /** The draws of the objects' shadow pass, which `calls` holds beside the scene's. */
    shadowDraws: maybe(() => s.objectShadows.stats.draws),
    /**
     * The layers' own counts of their draws (2027-01-01): the grown trees' meshes (a shape's
     * band each, for the whole layer), the grown settlements' in view, by level (the merged
     * cells' levels, then the parts', the plants' and the far trees') and in the shadow pass's
     * reach, the ground cover's, the forest floor's, the planned settlements' and the fields'.
     */
    grownTreeDraws: maybe(() => s.forest.grown!.stats.draws),
    grownDraws: maybe(() => s.grown.stats.draws),
    grownDrawsBy: maybe(() => [...s.grown.stats.drawsBy]),
    grownShadowDraws: maybe(() => s.grown.stats.shadowDraws),
    coverDraws: maybe(() => s.groundCover.stats.draws),
    floorDraws: maybe(() => s.forestFloor.stats.draws),
    cityDraws: maybe(() => s.cities.stats.draws),
    fieldDraws: maybe(() => s.fieldBoundaries.stats.draws),
    /** The shared budget's time by layer in the frame (ms), for the layers that spent any. */
    buildsBy: maybe(() =>
      Object.fromEntries(
        s.builds
          .stats()
          .filter((b) => b.stats.spent > 0)
          .map((b) => [b.layer, round(b.stats.spent, 2)]),
      ),
    ),
  };
}

/** A counter a stand-in scene of the tests may lack: undefined there. */
function maybe<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/** The terms of `sceneIdle` that are still busy, by name: what a warm-up waits for. */
export function sceneBusy(s: WorldScene): string[] {
  const terms: [string, number][] = [
    ['terrain pending', s.terrain.stats.pending],
    ['terrain waiting', s.terrain.stats.waiting],
    ['terrain settling', s.terrain.stats.settling],
    ['forest', s.forest.stats.pending],
    ['cover', s.groundCover.stats.pending],
    ['floor', s.forestFloor.stats.pending],
    ['cities', s.cities.stats.pending],
    ['structures', s.structures.stats.pending],
  ];
  return terms.filter((t) => t[1] > 0).map((t) => `${t[0]} ${t[1]}`);
}

/** Whether nothing is loading: no tile, tree chunk, cover, settlement plan or building tile. */
export function sceneIdle(s: WorldScene): boolean {
  return (
    s.terrain.stats.pending === 0 &&
    s.terrain.stats.waiting === 0 &&
    s.terrain.stats.settling === 0 &&
    s.forest.stats.pending === 0 &&
    s.groundCover.stats.pending === 0 &&
    s.forestFloor.stats.pending === 0 &&
    s.cities.stats.pending === 0 &&
    s.structures.stats.pending === 0
  );
}

export const quantile = (xs: readonly number[], q: number): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
};
export const mean = (xs: readonly number[]): number =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
export const round = (x: number, d = 2): number => Math.round(x * 10 ** d) / 10 ** d;
export const stat = (xs: readonly number[]) => ({
  mean: round(mean(xs)),
  p50: round(quantile(xs, 0.5)),
  p95: round(quantile(xs, 0.95)),
  p99: round(quantile(xs, 0.99)),
  max: round(Math.max(0, ...xs)),
});

/** The draw counts a frame carries: three's for all passes, and the layers' own. */
export interface DrawCounters {
  calls: number;
  /** The draws of the objects' shadow pass, which `calls` holds beside the scene's. */
  shadowDraws?: number;
  /** The layers' own counts of their draws (`sceneCounters`). */
  grownTreeDraws?: number;
  grownDraws?: number;
  grownDrawsBy?: number[];
  grownShadowDraws?: number;
  coverDraws?: number;
  floorDraws?: number;
  cityDraws?: number;
  fieldDraws?: number;
}

/**
 * The draws over a run's frames by who counted them. `notShadow` is three's count of the frame's
 * draw calls less the objects' shadow pass's count, which is drawn outside the `draw` section:
 * what is left is every other render call's, the scene's with the post pipeline's quads, the
 * bakes and the map's inset, and the shadow pass counts the objects it was handed, not its draw
 * calls, so it is near the scene pass's draws and not equal to them (`DrawRun` has those). The
 * rest are the layers' own counts, each left out where no frame has it. `grownBy` is the grown
 * settlements' mean by level.
 */
export function summarizeLayerDraws(frames: readonly DrawCounters[]) {
  const of = (k: Exclude<keyof DrawCounters, 'grownDrawsBy'>) =>
    frames.some((f) => f[k] !== undefined) ? stat(frames.map((f) => f[k] ?? 0)) : undefined;
  const by = frames.flatMap((f) => (f.grownDrawsBy ? [f.grownDrawsBy] : []));
  return {
    notShadow: stat(frames.map((f) => f.calls - (f.shadowDraws ?? 0))),
    shadow: of('shadowDraws'),
    grownTrees: of('grownTreeDraws'),
    grown: of('grownDraws'),
    grownBy: by.length ? by[0]!.map((_, k) => round(mean(by.map((b) => b[k] ?? 0)))) : undefined,
    grownShadow: of('grownShadowDraws'),
    cover: of('coverDraws'),
    floor: of('floorDraws'),
    cities: of('cityDraws'),
    fields: of('fieldDraws'),
  };
}

/** What a frame's timers say, as both runners record them. */
export interface FrameTimes {
  /** True in a frame whose draws went through the timers of three's path (`DrawWatch.timing`). */
  timed?: boolean;
  cpu: number;
  sections: Record<string, number>;
  parts?: Record<string, number>;
}

/**
 * A run's times over the frames in which three's path was not timed by part (2027-01-01): the
 * page's time, the sections and the parts, as the run's summary has them over all frames. The
 * timers cost a timed frame microseconds a drawn object, which is in the summary's own figures
 * for a run that times one frame of several; these are without it, and are the ones to set
 * beside a run from before the watch or one that timed no frame. Null where no frame was timed
 * or every frame was: the summary's own figures are of one kind then.
 */
export function summarizeUntimed(frames: readonly FrameTimes[]) {
  const rest = frames.filter((f) => !f.timed);
  if (rest.length === 0 || rest.length === frames.length) return null;
  const sections: Record<string, ReturnType<typeof stat>> = {};
  for (const [label] of SECTIONS) sections[label] = stat(rest.map((f) => f.sections[label] ?? 0));
  const parts: Record<string, ReturnType<typeof stat>> = {};
  for (const [label] of PARTS)
    if (rest.some((f) => f.parts && label in f.parts))
      parts[label] = stat(rest.map((f) => f.parts?.[label] ?? 0));
  return { frames: rest.length, cpu: stat(rest.map((f) => f.cpu)), sections, parts };
}

/** The terrain counters over a run's frames. */
export function summarizeTerrain(frames: readonly { terrain: TerrainCounters }[]) {
  const max = (k: Exclude<keyof TerrainCounters, 'lists' | 'triangleSize'>) =>
    Math.max(0, ...frames.map((f) => f.terrain[k] ?? 0));
  const lists = frames.flatMap((f) => (f.terrain.lists ? [f.terrain.lists] : []));
  const sizes = frames.flatMap((f) => (f.terrain.triangleSize ? [f.terrain.triangleSize] : []));
  const along = (k: 'detailMeshes' | 'cpuMeshes') =>
    frames.length ? (frames.at(-1)!.terrain[k] ?? 0) - (frames[0]!.terrain[k] ?? 0) : 0;
  return {
    drawnMax: max('drawn'),
    visitedMax: max('visited'),
    meshesMax: max('meshes'),
    dataTilesMax: max('dataTiles'),
    pendingMax: max('pending'),
    deepestMax: max('deepest'),
    generated: frames.reduce((a, f) => a + f.terrain.generated, 0),
    /** Frames in which the view wanted tiles it had no data for: detail arriving late. */
    waitingFrames: frames.filter((f) => f.terrain.waiting > 0).length,
    waitingMax: max('waiting'),
    pagesMax: max('pages'),
    /** Tiles read back to the CPU, and paged without coming back, along the path. */
    readBack: frames.length ? frames.at(-1)!.terrain.readBack - frames[0]!.terrain.readBack : 0,
    pagedOnly: frames.length ? frames.at(-1)!.terrain.pagedOnly - frames[0]!.terrain.pagedOnly : 0,
    /** Slots written by the detail kernel and built on the CPU along the path (WP-2.14b). */
    detailBuilt: along('detailMeshes'),
    cpuBuilt: along('cpuMeshes'),
    samplesMax: max('samples'),
    mouthLeavesMax: max('mouthLeaves'),
    // The longest river, road and light lists a drawn leaf loops over, and the per-frame mean
    // per leaf at its median over the path (WP-2.48).
    lists: lists.length
      ? {
          riverMax: Math.max(...lists.map((l) => l.riverMax)),
          roadMax: Math.max(...lists.map((l) => l.roadMax)),
          lightMax: Math.max(...lists.map((l) => l.lightMax)),
          riverMean: round(
            quantile(
              lists.map((l) => l.riverMean),
              0.5,
            ),
          ),
          roadMean: round(
            quantile(
              lists.map((l) => l.roadMean),
              0.5,
            ),
          ),
          lightMean: round(
            quantile(
              lists.map((l) => l.lightMean),
              0.5,
            ),
          ),
        }
      : null,
    // The shares of the terrain's triangles under 1 and 4 pixels each, over the path (WP-2.48).
    triangleSize: sizes.length
      ? {
          under1: stat(sizes.map((x) => x.under1)),
          under4: stat(sizes.map((x) => x.under4)),
        }
      : null,
  };
}

/**
 * Layers a benchmark run can switch off (`OFF=cover,trees` headless, `?benchOff=` in the
 * browser), to split the frame's cost by layer (WP-2.11a). `terrain` hides the ground's own
 * surface (the scene sets the terrain group's visibility each frame, so its material is hidden)
 * and leaves the canopy shell; `shell` hides only the shell. WP-2.42c's split the ground's and
 * the shell's per-pixel terms and the later packages' layers: `drifts` (the snow's drifts and
 * hollows), `edges` (the covers' rings, rag and tone), `canopyShading` (the shell's stand per
 * pixel, lumps and snow on crowns), `levels` (the selection's deepest level 10, without
 * WP-2.14's levels 11 and 12), `sparkle` (the snow's glints) and `volumetrics` (the post
 * pipeline's clouds and air, the rest of the pipeline kept). WP-2.45's: `snowDepth` (the snow's
 * depth in the vertex stage, its lip and blue shadow) and `snowPatches` (its finer patches).
 * WP-2.48's: `lightReach` (the ground's light loop without its reach test, as before it).
 * WP-2.50's: `impostors` (the impostor tier; the mesh trees end at their band's edge) and
 * `canopyPaint` (the shell's painted clumps, shaded as before). WP-2.51's: `ramp` (the
 * painted light: every lit material by pure Lambert, without the shadow tint, as before it;
 * P-037's switch name). D-332's: `grass` (the grass carpet, on by default since then; its
 * treatments are trials). WP-2.54a's: `vegetation` (all four of its parts, the trees and the
 * forest floor as before it), and each part alone: `bark`, `leaves` (the leaf clusters on the
 * crowns and impostors), `forestLight` (the forest's ramp rows, shadow tint and transmitted
 * rim) and `floor` (the forest floor and its tufts in the grass carpet). WP-2.54b's: `paintCover`
 * (all seven of its parts, the ground cover, bushes and rocks as before it), and each part alone:
 * `coverRoots`, `coverUp`, `bushes` (the bushes and shrubs as clumps), `understory` (more bushes
 * and the understory, placed again), `rocks` (rock on the cover's stones),
 * `wood` (wood and mushrooms) and `coverWater` (the carpet and the cover in rivers and on beach
 * sand as before, placed again). WP-2.79's: `bushLook` (the cover's bushes at their size and
 * green before it) and `tuftSway` (the tufts' sway before it). WP-2.78's: `shadows` (the objects' shadow map, its pass and its
 * lookups), and each kind of caster alone: `treeShadows`, `buildingShadows` (houses, walls and
 * bridges), `coverShadows` (stones, logs and bushes) and `walkerShadows`.
 * WP-2.80's: `shadowSync` (the pass draws the casters where they stood the frame before) and
 * `snowline` (the snow line by altitude and steepness alone, and in the tools the tree line at
 * its level contour, as before). WP-2.55a's: `objectPaint` (the objects' painted kit: houses,
 * walls, the settlement kit and bridges flat, as before it). WP-2.55b's:
 * `softForms` (the objects' flat facets and per-face colors, as before it). WP-2.62's:
 * `microRelief` (the tiles without the relief at 50 to 500 m, generator 20's ground: the tile
 * kernel's switch, taken where the kernel is built, by `tileTuningFromEnv` in the tools and by
 * `?benchOff=microRelief` in the app; nothing changes in the scene). WP-2.63's: `stamps` (the
 * tiles without the landform stamps, generator 21's ground, switched the same way).
 *
 * The profile's layers (WP-2.138, D-814) are switched through `settings.layers`, the one object
 * the app's URL switches and the debug panel write too: `trees`, `impostors`, `cover`, `grass`,
 * `buildings`, `bridges`, `roads`, and under their older names `shell` (the layer `canopy`),
 * `boundaries` (`fieldBoundaries`), `tunnels` (`tunnelInteriors`: the openings' throats with the
 * bores since WP-2.138) and `paint` (`fineBands`); each profile layer's own name switches it
 * too (`footpaths`, `terraceFaces`, `settlementDetail` and the rest). A layer switched off lets
 * go of what it built.
 */
const layerOff =
  (name: LayerName) =>
  (s: WorldScene): void => {
    s.settings.layers[name].enabled = false;
  };

export const BENCH_LAYERS: Record<string, (s: WorldScene) => void> = {
  terrain: (s) => (s.terrain.landMaterial.visible = false),
  shell: layerOff('canopy'),
  trees: layerOff('trees'),
  // The impostor tier alone (WP-2.50): the mesh trees end at their band's edge.
  impostors: layerOff('impostors'),
  canopyPaint: (s) => (s.terrain.canopy.paint.value = 0),
  // WP-2.51's painted light: today's Lambert and no shadow tint (a uniform, no new shaders).
  ramp: (s) => (s.lighting.painted.value = 0),
  // WP-2.54a's vegetation in the paint (forestPaint.ts), all uniforms: no new shaders.
  vegetation: (s) => setForestPaint(s.terrain.land.forestFloor, false),
  bark: () => (FOREST_PAINT.bark.value = 0),
  leaves: () => (FOREST_PAINT.leaves.value = 0),
  forestLight: () => (FOREST_PAINT.light.value = 0),
  floor: (s) => (s.terrain.land.forestFloor.value = 0),
  // WP-2.54b's ground cover, bushes and rocks in the paint (coverPaint.ts): uniforms, but for
  // `understory`, which places the cover again.
  paintCover: () => setCoverPaint(false),
  coverRoots: () => setCoverPaint(coverPaintParts().filter((p) => p !== 'roots')),
  coverUp: () => setCoverPaint(coverPaintParts().filter((p) => p !== 'up')),
  bushes: () => setCoverPaint(coverPaintParts().filter((p) => p !== 'bushes')),
  understory: () => setCoverPaint(coverPaintParts().filter((p) => p !== 'more')),
  rocks: () => setCoverPaint(coverPaintParts().filter((p) => p !== 'rocks')),
  wood: () => setCoverPaint(coverPaintParts().filter((p) => p !== 'wood')),
  coverWater: () => setCoverPaint(coverPaintParts().filter((p) => p !== 'water')),
  // WP-2.79's review fixes, each a uniform: the bushes at their size and green before it, the
  // tufts' sway before it.
  bushLook: () => (COVER_LOOK.bushes.value = 0),
  tuftSway: () => (COVER_LOOK.sway.value = 0),
  // WP-2.78's objects' shadow map: all of it, or one kind of caster (the pass still runs).
  shadows: (s) => (s.objectShadows.enabled = false),
  treeShadows: (s) => (s.objectShadows.casters.trees = false),
  buildingShadows: (s) => (s.objectShadows.casters.buildings = false),
  coverShadows: (s) => (s.objectShadows.casters.cover = false),
  walkerShadows: (s) => (s.objectShadows.casters.walker = false),
  // WP-2.258: the occlusion near the eye (both passes and what the final pass makes of them).
  occlusion: (s) => {
    if (s.pipeline) s.pipeline.occlusion.range = 0;
  },
  // WP-2.80 (D-369): the pass draws the casters at their matrices of the frame before.
  shadowSync: (s) => (s.objectShadows.sync = false),
  // WP-2.80 (D-370, D-371): the snow line level as before (a uniform). The tree line's shape is
  // the tile kernel's: the tools' OFF=snowline builds the kernel without it (tileTuning.ts); in
  // the browser the tree line keeps its shape.
  snowline: () => (SNOW_LINE_ON.value = 0),
  // WP-2.55a (D-374, D-375): the objects' painted kit (a uniform): houses, walls, the settlement
  // kit, bridges and the site buildings without their material textures.
  objectPaint: () => setObjectPaint(false),
  // WP-2.55b (D-379, D-380): the objects' soft forms (a uniform): flat facets and per-face colors.
  softForms: () => setSoftForms(false),
  // WP-2.62 (D-310): the tile kernel's relief at 50 to 500 m, switched where the kernel is built
  // (tools/tileTuning.ts, the app's terrainOf); nothing to do in the scene.
  microRelief: () => {},
  // WP-2.63 (D-311): the tile kernel's landform stamps, switched where the kernel is built
  // (tools/tileTuning.ts, the app's terrainOf); nothing to do in the scene.
  stamps: () => {},
  cover: layerOff('cover'),
  // What lies under the forests' trees (WP-2.231a); `floor` above is the ground's own paint.
  forestFloor: layerOff('forestFloor'),
  // The grass carpet (WP-2.49, on by default since D-332).
  grass: layerOff('grass'),
  flowers: layerOff('flowers'),
  buildings: layerOff('buildings'),
  bridges: layerOff('bridges'),
  sites: layerOff('sites'),
  // WP-2.64c: the fields' walls, hedges, gates, stiles, cairns and the terraces' stone faces.
  boundaries: layerOff('fieldBoundaries'),
  // The bores and, since WP-2.138, the openings' throats with them (`tunnelInteriors`).
  tunnels: layerOff('tunnelInteriors'),
  // The cells and portals inside a bore (WP-2.36b): everything drawn from inside, as before.
  portals: (s) => (s.portalCulling = false),
  roads: layerOff('roads'),
  // The road profile near the camera (WP-2.30): roads drawn plain, as before it.
  profile: (s) => (s.terrain.roadStyle.profile.value = 0),
  clouds: (s) => (s.clouds.enabled.value = 0),
  post: (s) => (s.postEnabled = false),
  // Parts of the terrain shader (WP-2.11b), each skipped by a uniform branch.
  rivers: (s) => (s.terrain.parts.rivers.value = 0),
  lights: (s) => (s.terrain.parts.lights.value = 0),
  surface: (s) => (s.terrain.parts.surface.value = 0),
  shine: (s) => (s.terrain.parts.shine.value = 0),
  // WP-2.64a's ridge-and-furrow: the open field's furlongs lifted and shaded (a uniform).
  furlongs: (s) => (s.terrain.parts.furlongs.value = 0),
  // The terrain's depth pre-pass (off by default since D-099) and single-sided drawing.
  prepass: (s) => (s.terrain.prepass = false),
  singleSided: (s) => (s.terrain.singleSided = false),
  // The ground's and the shell's per-pixel terms of WP-2.42b and c, each a uniform.
  drifts: (s) => (s.terrain.land.drifts.value = 0),
  edges: (s) => (s.terrain.land.softCover.value = 0),
  canopyShading: (s) => (s.terrain.canopy.shading.value = 0),
  sparkle: (s) => (s.terrain.land.sparkle.value = 0),
  // WP-2.43b's painted ground: the kit's albedo and normal maps near the camera.
  paint: layerOff('fineBands'),
  // WP-2.74's rock in the paint (P-040's switches): every rock the plain gray, no unit lookup
  // (`rockPaint`); or the units' colors without their packages and beds (`banding`).
  rockPaint: (s) => (s.terrain.land.rockPaint.enabled.value = 0),
  banding: (s) => (s.terrain.land.rockPaint.banding.value = 0),
  // WP-2.45's snow: its depth (the drawn surface raised in the vertex stage, the lip's light and
  // blue shadow) and its finer patches near the camera.
  snowDepth: (s) => (s.terrain.land.snowDepthScale.value = 0),
  snowPatches: (s) => (s.terrain.land.fineSnow.value = 0),
  // WP-2.48's reach test in the ground's light loop: every light in a leaf's list evaluated at
  // every dry pixel, as before it.
  lightReach: (s) => (s.terrain.parts.lightReach.value = 0),
  // WP-2.14's levels 11 and 12: the selection stops at level 10.
  levels: (s) => (s.terrain.lod.maxLevel = 10),
  volumetrics: (s) => {
    if (s.pipeline) s.pipeline.volumetricsEnabled = false;
  },
  // The profile's layers by their own names, where the bench had none (WP-2.138).
  canopy: layerOff('canopy'),
  fieldBoundaries: layerOff('fieldBoundaries'),
  terraceFaces: layerOff('terraceFaces'),
  footpaths: layerOff('footpaths'),
  tunnelInteriors: layerOff('tunnelInteriors'),
  settlementDetail: layerOff('settlementDetail'),
  fineBands: layerOff('fineBands'),
  fineRelief: layerOff('fineRelief'),
};

/**
 * Trials a benchmark run can switch on (`TRY=order` headless and in `npm run bench`,
 * `?benchTry=` in the browser; WP-2.11b): `order` draws the terrain after the other opaque
 * layers without the pre-pass (with `OFF=prepass`). The pre-pass and single-sided terrain
 * were trials here and are the default now (`OFF` switches them off). `micro` turns the
 * micro-facets on at strength 1 (WP-2.29: their cost, P-022). `lambert` is today's light
 * before the painted ramp (WP-2.51), the same as `OFF=ramp`.
 */
export const BENCH_TRIALS: Record<string, (s: WorldScene) => void> = {
  order: (s) => (s.terrain.terrainLast = true),
  // Today's light before WP-2.51's painted ramp (as OFF=ramp).
  lambert: (s) => (s.lighting.painted.value = 0),
  // The depth pre-pass, a trial while it was off (D-099); the default again since D-236.
  prepass: (s) => (s.terrain.prepass = true),
  // The terrain's micro-facets, off by default (strength 0), at strength 1 (P-022, WP-2.29).
  micro: (s) => (s.terrain.micro.strength.value = 1),
  // The painterly style study (WP-2.49): the grass carpet's treatments (G1 at two densities,
  // shells, clumps near with shells beyond: the default since D-332), and its tips at the
  // study's contrast (0). Its objects' treatments went with the ink hull (WP-2.55b, D-381).
  grassG1: (s) => (s.grass.mode = 'g1'),
  grassG1d: (s) => (s.grass.mode = 'g1d'),
  grassShells: (s) => (s.grass.mode = 'g2'),
  grassMix: (s) => (s.grass.mode = 'mix'),
  grassTips0: (s) => (s.grass.contrast.value = 0),
  // The painted saga's prototypes (WP-2.49, src/render/world/sagaStudy.ts): the deep air (its
  // shaders built with the scene: `prepareTrials` before it is made) and the soft glow.
  sagaAir: (s) => (s.lighting.atmosphere.deepAir.value = 1),
  sagaGlow: (s) => {
    if (s.pipeline) s.pipeline.glow = true;
  },
};

/** What the named trials need before the scene is made: the painted saga's shaders for `sagaAir`. */
export function prepareTrials(list: string | null | undefined): void {
  const names = (list ?? '').split(',').map((x) => x.trim());
  enableSagaStudy(names.join(','));
}

/** Switches off the named layers (a comma-separated list); throws on a name it does not know. */
export function switchOff(s: WorldScene, list: string | null | undefined): string[] {
  return apply(BENCH_LAYERS, 'layer', s, list);
}

/** Switches on the named trials (a comma-separated list); throws on a name it does not know. */
export function switchOn(s: WorldScene, list: string | null | undefined): string[] {
  return apply(BENCH_TRIALS, 'trial', s, list);
}

function apply(
  table: Record<string, (s: WorldScene) => void>,
  what: string,
  s: WorldScene,
  list: string | null | undefined,
): string[] {
  const names = (list ?? '')
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean);
  for (const n of names) {
    const f = table[n];
    if (!f) throw new Error(`Unknown ${what} "${n}"; known: ${Object.keys(table).join(', ')}`);
    f(s);
  }
  return names;
}
