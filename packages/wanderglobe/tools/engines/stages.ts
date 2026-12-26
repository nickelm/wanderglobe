/**
 * The pipeline's CPU stages from a seed to the graph with its rivers, each run by the engine's own
 * code and told by fingerprints, one per map. The GPU's part comes from a dump: `playback.ts`
 * stands in for the device, notes what the CPU gives the kernels, and gives back the maps that a
 * real GPU read out when the dump was made.
 */
import { finalReliefOf } from '../../src/world/geography/finalRelief';
import { buildRockMap } from '../../src/world/geology/rockMap';
import { RockFunction } from '../../src/world/geology/rockAt';
import { globalMapSampler } from '../../src/world/edits/samplers';
import { finishWorld } from '../../src/world/finishWorld';
import type { FinishResult } from '../../src/world/finishWorld';
import { buildGlobalWorld, restoreGlobalWorld } from '../../src/world/globalPipeline';
import type { GlobalWorld } from '../../src/world/globalPipeline';
import { TileSynthesizer, tileSettlements } from '../../src/world/gpu/tileSynth';
import { sitedWonders, tileWonders, wonderWet } from '../../src/world/gpu/tileWonders';
import type { WorldGraph } from '../../src/world/graph/graph';
import { pairGround, peakTrails } from '../../src/world/graph/peakTrails';
import type { PlanetParams } from '../../src/world/params';
import type { World } from '../../src/world/pipeline';
import { RiverIndex } from '../../src/world/riverIndex';
import { drawnGround, DrawnGround } from '../../src/world/water/drawnGround';
import { fingerprintOf, riverFingerprint, riverParts } from '../../src/world/water/fingerprint';
import { waterOnGraph } from '../../src/world/water/onGraph';
import { WaterIndex, waterInputOf } from '../../src/world/water/waterIndex';
import { buildWorld } from '../../src/world/worldBuild';
import { zoneSettlements } from '../../src/world/zones';
import { prepareExact } from '../../src/world/gpu/exact/exactKernel';
import { EXACT_NAMES, exactLibrary } from '../../src/world/gpu/exact/exactLib';
import type { GpuContext } from '../../src/world/gpu/gpuContext';
import { needGpuConstants, playbackGpu } from './playback';
import type { Notes } from './playback';

/** What the GPU gives the CPU stages: the global maps `buildGlobalWorld` reads back. */
export const GPU_MAPS = [
  'height',
  'uplift',
  'runoff',
  'precipitation',
  'seaLevelTemperature',
  'temperatureRange',
  'valleyFloor',
  'spring',
] as const;

/** One world as `dump.preview.ts` made it, in Node and on a real GPU. */
export interface EngineDump {
  /** `GENERATOR_VERSION` of the code that made it. */
  version: number;
  params: PlanetParams;
  tectonicN: number;
  globalN: number;
  /** The GPU's maps, as read back after the erosion. */
  maps: Record<(typeof GPU_MAPS)[number], Float32Array>;
  /** The tiles of the drawn ground. */
  drawn: (Int16Array | null)[];
  /** Node's own results of the CPU stages, which `isolated` runs feed to the next one. */
  world: World;
  graph: WorldGraph;
  finish: FinishResult;
  /** The global heights with the silted lakes filled. */
  height: Float32Array;
}

export interface Row {
  stage: string;
  name: string;
  /** A fingerprint, or a count. */
  value: string;
  /** The stage's time, on its first row. */
  ms?: number;
}

/** The tile synthesizer as `openWorld` makes it before the plan, over a restored world. */
export function bareSynthesizer(
  { world, graph, params }: Pick<EngineDump, 'world' | 'graph' | 'params'>,
  global: GlobalWorld,
): TileSynthesizer {
  const f = global.finish;
  const { rivers } = f;
  const wonders = sitedWonders(
    graph,
    params.radius,
    globalMapSampler(global.height, global.n),
    wonderWet(global),
  );
  return new TileSynthesizer(global.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: params.radius,
    biome: f.biome,
    lakeDepth: f.drainage.lakeDepth,
    height: global.height,
    forest: f.forest,
    treeline: f.treeline,
    windEast: world.maps.windEast,
    windNorth: world.maps.windNorth,
    valleyFloor: f.display.valleyFloor,
    lithology: f.lithology,
    geology: global.geology,
    province: f.province,
    basinCell: f.drainage.basinCell,
    basinLevel: f.drainage.basinLevel,
    index: new RiverIndex(rivers, {
      height: global.height,
      radius: params.radius,
      assembled: {
        segments: { count: 0, data: new Float64Array(0) },
        lines: new Uint32Array(rivers.count + 1),
        oxbows: new Uint32Array(1),
        deltas: new Float64Array(0),
      },
    }),
    water: 'planned',
    wonders: tileWonders(wonders),
    settlements: tileSettlements(graph.settlements),
  });
}

/** The fields of the fields named in `open`, by their paths, and the other ones whole. */
function flat(record: object, open: readonly string[] = []): [string, unknown][] {
  return Object.entries(record)
    .filter(([name, v]) => name !== 'timings' && name !== 'ms' && v !== undefined)
    .flatMap(([name, v]): [string, unknown][] =>
      open.includes(name)
        ? flat(v as object).map(([inner, x]) => [`${name}.${inner}`, x])
        : [[name, v]],
    );
}

/** Bytes of all typed arrays in plain data. */
function bytesIn(v: unknown): number {
  if (ArrayBuffer.isView(v)) return v.byteLength;
  if (v === null || typeof v !== 'object') return 0;
  return Object.values(v).reduce((sum: number, x) => sum + bytesIn(x), 0);
}

const noted = ({ shaders, writes }: Notes): [string, unknown][] => [
  ...shaders.map((code, i): [string, unknown] => [`shader ${String(i).padStart(2, '0')}`, code]),
  ...[...writes].map(([label, print]): [string, unknown] => [`buffer ${label}`, print.hex]),
];

/**
 * Runs every stage and tells of each. A stage takes what this engine made before it, but for the
 * GPU's maps; `isolated`, it takes what Node made, so that a stage differs by its own doing only.
 */
export async function runStages(
  dump: EngineDump,
  isolated: boolean,
  tell: (row: Row) => void,
  remark: (text: string) => void,
): Promise<void> {
  needGpuConstants();
  const { params, globalN: n } = dump;
  const say = (stage: string, ms: number, values: readonly [string, unknown][]) =>
    values.forEach(([name, v], i) =>
      tell({ stage, name, value: fingerprintOf(v), ...(i === 0 ? { ms } : {}) }),
    );
  let t0 = performance.now();
  /** Milliseconds since the last lap. */
  const lap = (): number => {
    const now = performance.now();
    const ms = now - t0;
    t0 = now;
    return ms;
  };

  const inputs: [string, unknown][] = [
    ...flat(dump.maps).map(([name, v]): [string, unknown] => [`gpu ${name}`, v]),
    ['drawn ground', dump.drawn],
    ['node world', dump.world],
    ['node graph', dump.graph],
    ['node finish', dump.finish],
  ];
  say('inputs', 0, inputs);
  // The exact kernels' arithmetic in both its modes; the kernels below are written in the first.
  say(
    'exact library',
    0,
    (['guarded', 'integer'] as const).map((mode) => [mode, exactLibrary(EXACT_NAMES, mode)]),
  );

  lap();
  const built = buildWorld(params, { resolution: dump.tectonicN });
  let ms = lap();
  say('coarse pass', ms, flat(built.world.maps));
  say('coarse pass', 0, flat(built.world.info, ['geology']));
  say('world graph', 0, flat(built.graph));
  const { world, graph } = isolated ? dump : built;

  // The global pass as it runs in the app, over the played-back GPU.
  const rockMaps: [string, unknown][] = [];
  const first = playbackGpu(dump.maps);
  // Nothing here computes, so nothing can be probed: the mode is said.
  await prepareExact(first.gpu, 'guarded');
  let rockMs = 0;
  let finishMs = 0;
  lap();
  const made = await buildGlobalWorld(first.gpu, params, world, {
    n,
    rockMap: (geology, cells) => {
      const t = performance.now();
      const rock = buildRockMap(new RockFunction(geology), cells);
      rockMs = performance.now() - t;
      rockMaps.push(...flat(rock));
      return Promise.resolve(rock);
    },
    finish: (input) => {
      const t = performance.now();
      const done = finishWorld({ ...input, settlements: zoneSettlements(graph) });
      finishMs = performance.now() - t;
      return Promise.resolve(done);
    },
  });
  ms = lap() - rockMs - finishMs;
  say('rock map', rockMs, rockMaps);
  say('to the global kernels', ms, noted(first.notes));
  say(
    'finish',
    finishMs,
    flat(made.finish, ['drainage', 'rivers', 'channels', 'zones', 'display']),
  );
  say('finish', 0, [['height, lakes filled', made.height]]);

  // The tile kernel's bare ground, tile by tile.
  const { height, finish } = isolated ? dump : made;
  const second = playbackGpu({});
  await prepareExact(second.gpu, 'guarded');
  lap();
  const global = await restoreGlobalWorld(
    second.gpu as GpuContext,
    { n, height, uplift: dump.maps.uplift, finish },
    world.info.geology,
  );
  await drawnGround(bareSynthesizer({ world, graph, params }, global), height, n);
  ms = lap();
  say('to the tile kernel', ms, noted(second.notes));

  const options = {
    drawn: new DrawnGround(dump.drawn),
    settlements: tileSettlements(graph.settlements),
  };
  lap();
  const water = new WaterIndex(waterInputOf(global, params, options), options);
  ms = lap();
  const handed = water.finished();
  const print = riverFingerprint(handed);
  const hashing = lap();
  tell({ stage: 'water plan', name: 'rivers', value: print, ms });
  remark(
    `the plan's ${(bytesIn(riverParts(handed)) / 1e6).toFixed(0)} MB hashed in ${hashing.toFixed(0)} ms`,
  );
  say('water plan', 0, flat(riverParts(handed), ['fields', 'reaches', 'bins', 'streams']));

  lap();
  waterOnGraph(graph, water, world.maps.discharge);
  ms = lap();
  say('rivers on the graph', ms, [
    ['water', graph.water],
    ['bridges', graph.bridges],
    ['crossings', graph.crossings],
  ]);

  const other = Object.entries({
    'coarse maps': [built.world, dump.world],
    graph: [
      { ...built.graph, water: [], bridges: 0, crossings: 0 },
      { ...dump.graph, water: [], bridges: 0, crossings: 0 },
    ],
    finish: [made.finish, dump.finish],
  }).filter(([, [mine, dumped]]) => fingerprintOf(mine) !== fingerprintOf(dumped));
  if (other.length > 0) remark(`not as in the dump: ${other.map(([name]) => name).join(', ')}`);

  const count = (name: string, value: number) =>
    tell({ stage: 'counts', name, value: String(value) });
  count('land nodes', built.graph.nodes.length);
  count('settlements', built.graph.settlements.cells.length);
  count('named features', built.graph.features.names.length);
  count('river lines', made.finish.rivers.count);
  count('river segments', handed.count);
  count('water places', handed.places.length);

  // Last, for they write into the graph. In the app the peaks' tops on the tiles follow, a step of
  // the GPU's; here the pairs of villages and peaks read the tops of the global grid.
  lap();
  const relief = finalReliefOf(graph, global, params);
  ms = lap();
  say('named relief', ms, [...flat(relief), ...flat({ features: graph.features }, ['features'])]);
  const pairs = peakTrails(graph, pairGround(options.drawn, global), params.radius);
  ms = lap();
  say('trails to the peaks', ms, [...flat(pairs), ['paths', graph.paths]]);
}
