/**
 * What the terrain benchmark (P-017, WP-1.11) measures in a frame of the world view, shared
 * by its two runners: headless (tools/terrainBench.preview.ts) and in the browser
 * (browserBench.ts). The sections of `WorldScene` it times, the counters it reads from the
 * scene after a frame, and the statistics it summarizes them with.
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

/** Wraps `obj[name]` so each call adds its wall time (ms) to `acc[label]`. */
export function timeMethod(
  obj: object,
  name: string,
  label: string,
  acc: Record<string, number>,
): void {
  const o = obj as Record<string, (...args: unknown[]) => unknown>;
  const f = o[name]!.bind(obj);
  o[name] = (...args: unknown[]) => {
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
