/**
 * A cached world with everything a walkability field reads of it (WP-2.123): the named peaks on
 * the final ground, the water plan, the roads and paths of the region alone (aligned here, on one
 * thread, and kept beside the tools' worlds), the terraces (kept too) and the edits as `openWorld`
 * makes them. The pairs of the peaks' trails are in its graph (WP-2.124).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { terrainEditsFor } from '../src/world/edits/assemble';
import { globalMapSampler } from '../src/world/edits/samplers';
import { WONDER_SITE_RADIUS } from '../src/world/edits/wonders';
import type { TerraceFlight } from '../src/world/edits/terrace';
import { planWorldTerraces, terraceAvoid } from '../src/world/farmland';
import { finalReliefOf, peaksOnTiles } from '../src/world/geography/finalRelief';
import type { GlobalWorld } from '../src/world/globalPipeline';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { pairGround, peakTrails } from '../src/world/graph/peakTrails';
import { sitedWonders, tileWonders, wonderWet } from '../src/world/gpu/tileWonders';
import {
  ALIGNMENT_VERSION,
  alignmentCorridors,
  matchBridges,
  mouthTerraform,
} from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { buildAlignments } from '../src/world/networks/build';
import {
  drawnGroundSampler,
  drawnLakeSampler,
  drawnRouterGround,
  drawnTileOf,
  PROFILE_GROUND_LEVEL,
  organicProfile,
  renderDetailNoise,
} from '../src/world/networks/fineGround';
import {
  groundField,
  NETWORK,
  pathLink,
  planLink,
  isCartWay,
  wantsDrawnGround,
} from '../src/world/networks/link';
import type { AlignedLink, LinkTask } from '../src/world/networks/link';
import { ORGANIC_SWITCHES } from '../src/world/networks/organicRoads';
import { taskRivers } from '../src/world/networks/riverCrossings';
import { linkSides, softHeight } from '../src/world/networks/sides';
import { linkTasks } from '../src/world/networks/tasks';
import { groundCover, taskTiles, tileHeightSampler } from '../src/world/networks/tileHeights';
import { boreHolds, tunnelInteriors, tunnelRecords } from '../src/world/networks/tunnels';
import { BUILD_STREAMS } from '../src/world/open/openWorld';
import type { WalkedWorld } from '../src/world/open/walkHost';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import type { PlanetParams } from '../src/world/params';
import type { RiverIndex } from '../src/world/riverIndex';
import { damWalls } from '../src/world/water/damWalls';
import { waterOnGraph } from '../src/world/water/onGraph';
import type { WaterIndex } from '../src/world/water/waterIndex';
import { riverTerrain } from '../src/world/water/worldRivers';
import { buildWorld } from '../src/world/worldBuild';
import type { BuiltWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { keptGround } from './keptGround';
import { keptWater } from './keptWater';
import { raiseForms } from './previewForms';
import { previewGiven, previewKey, previewWorld } from './previewWorld';

/** What a file kept, its vectors made vectors again. */
function revived(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(revived);
  if (v === null || typeof v !== 'object' || ArrayBuffer.isView(v)) return v;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length === 3 && 'x' in o && 'y' in o && 'z' in o)
    return new Vec3d(o.x as number, o.y as number, o.z as number);
  for (const k of keys) o[k] = revived(o[k]);
  return o;
}

export interface WalkabilityWorld {
  params: PlanetParams;
  key: string;
  built: BuiltWorld;
  global: GlobalWorld;
  index: RiverIndex;
  water: WaterIndex | null;
  /** The data tiles of some keys. */
  tiles(keys: TileKey[], streams?: boolean): Promise<TileData[]>;
  /** The world opened with the roads within `reach` m of `center`. */
  open(center: Readonly<Vec3d>, reach: number): Promise<WalkedWorld>;
  /** The world opened with a whole record of it, as the app has it: its roads' ground and its terraces. */
  whole(al: Alignments): Promise<WalkedWorld>;
  /** Lays footpaths, trails or tracks alone, on this thread, as the app's workers do. */
  lay(tasks: readonly LinkTask[], onLink?: (link: AlignedLink) => void): Promise<Alignments>;
  /** The world without roads, paths and terraces: its channels and dams alone. */
  bare(): WalkedWorld;
}

/** `kept` takes the water plan and the peaks' tops from an earlier run (`keptWater.ts`). */
export async function walkabilityWorld(
  seed: string,
  { kept: keep = false }: { kept?: boolean } = {},
): Promise<WalkabilityWorld> {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed }, { given: previewGiven });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const gres = Number(process.env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const { world, global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
  finalReliefOf(built.graph, global, params, previewGiven);
  const f = global.finish;
  const wonders = sitedWonders(
    built.graph,
    R,
    globalMapSampler(global.height, global.n),
    wonderWet(global),
  );
  const settlements = tileSettlements(built.graph.settlements);
  const key = previewKey(params, COARSE_RESOLUTION, gres);
  const early = keep ? keptWater(key) : null;
  const finished = early?.water() ?? null;
  const rivers = await riverTerrain(
    global,
    params,
    (along, planned) =>
      new TileSynthesizer(global.grid, {
        seed: params.seed,
        reliefScale: params.reliefScale,
        radius: R,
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
        index: along,
        water: planned,
        wonders: tileWonders(wonders),
        settlements,
      }),
    {
      settlements,
      ...keptGround(params.seed, global.n),
      elsewhere: () => Promise.resolve(finished),
    },
  );
  const { index, water, version, synth, drawn } = rivers;
  await raiseForms({ params, global, graph: built.graph, ...rivers });
  if (water && !finished) early?.keepWater(water.finished());
  waterOnGraph(built.graph, water, world.maps.discharge);
  if (!early?.peaks(built.graph.features)) {
    await peaksOnTiles(built.graph, synth, R);
    early?.keepPeaks(built.graph.features);
  }
  peakTrails(built.graph, drawn && pairGround(drawn, global), R);
  const tiles = (keys: TileKey[], streams = true) => {
    water?.trimStreams(BUILD_STREAMS);
    return synth.generate(keys, streams);
  };
  const kept = (what: string, center: Readonly<Vec3d>, reach: number) => {
    const at = [center.x, center.y, center.z].map((v) => v.toFixed(5)).join(',');
    return join(
      tmpdir(),
      'wanderglobe-tools-worlds',
      `${key}-${what}-${ALIGNMENT_VERSION}-${at}-${Math.round(reach)}.v8`,
    );
  };

  const alignments = async (center: Readonly<Vec3d>, reach: number): Promise<Alignments> => {
    const file = kept('roads', center, reach);
    if (existsSync(file)) return deserialize(readFileSync(file)) as Alignments;
    const cos = Math.cos(reach / R);
    const tasks = linkTasks(built.graph, R, { paths: true }).filter((t) => {
      for (let i = 0; i < t.anchors.length; i += 3)
        if (
          t.anchors[i]! * center.x + t.anchors[i + 1]! * center.y + t.anchors[i + 2]! * center.z >=
          cos
        )
          return true;
      return false;
    });
    const field = groundField(params.seed, R);
    const noise = renderDetailNoise(params.seed);
    const al = await buildAlignments({
      tasks,
      radius: R,
      workers: 1,
      synthesize: async (keys) =>
        (await tiles(keys)).map((t) => ({ height: t.height, cover: groundCover(t.material) })),
      synthesizeGround: async (keys) => (await tiles(keys)).map(drawnTileOf),
      rivers: (keys) => taskRivers(index, keys, R),
      plan: (task, got, rivers) => {
        const ground =
          task.network === NETWORK.Road
            ? drawnRouterGround(new Map(got), R, noise)
            : tileHeightSampler(new Map(got));
        return Promise.resolve(
          planLink(
            task,
            {
              height: ground.height,
              cover: ground.cover,
              rivers: rivers ?? undefined,
              field,
              seed: params.seed,
            },
            R,
          ),
        );
      },
      profile: (plan, got) => {
        const heights = new Map(got.map(([k, t]) => [k, t.height]));
        const ground = drawnGroundSampler(heights, R, noise);
        const { link } = organicProfile(
          plan,
          ground.height,
          drawnLakeSampler(new Map(got)),
          R,
          params.seed,
          ORGANIC_SWITCHES,
        );
        const sides = linkSides(link, softHeight(drawnGroundSampler(heights, R, noise)), R);
        return Promise.resolve({ ...link, sides });
      },
      onProgress: (_, done, total) => {
        if (done === total || done % 50 === 0) console.log(`  roads: ${done} of ${total} links`);
      },
    });
    matchBridges(al, { road: built.graph.bridges });
    writeFileSync(file, serialize(al));
    return al;
  };
  const terracesOf = async (al: Alignments, file: string): Promise<TerraceFlight[]> => {
    if (existsSync(file)) return revived(deserialize(readFileSync(file))) as TerraceFlight[];
    const { flights } = await planWorldTerraces({
      graph: built.graph,
      maps: { ...world.maps, resolution: world.info.resolution },
      radius: R,
      seed: params.seed,
      synthesize: async (keys) => (await tiles([...keys])).map(drawnTileOf),
      rivers: index.segments,
      avoid: terraceAvoid(
        mouthTerraform(al),
        wonders.map((w) => ({ dir: w.dir, radius: WONDER_SITE_RADIUS[w.kind] ?? 0 })),
      ),
    });
    writeFileSync(file, serialize(flights));
    return flights;
  };
  const world0 = {
    params,
    tectonic: world,
    graphWorld: built,
    global,
    riverIndex: index,
    water,
    synth,
  };
  const dams = damWalls(water?.places ?? [], R);
  const bare = (): WalkedWorld => ({
    ...world0,
    alignments: null,
    edits: terrainEditsFor({ radius: R, channels: index, operators: dams }),
  });
  const lay = (
    tasks: readonly LinkTask[],
    onLink?: (link: AlignedLink) => void,
  ): Promise<Alignments> => {
    const field = groundField(params.seed, R);
    return buildAlignments({
      tasks: tasks.map((t, id) => ({ ...t, id })),
      radius: R,
      workers: 1,
      synthesize: async (keys) =>
        (await tiles(keys)).map((t) => ({ height: t.height, cover: groundCover(t.material) })),
      rivers: (keys) => taskRivers(index, keys, R),
      onLink,
      run: async (task, got, rivers) => {
        const { height, cover } = tileHeightSampler(new Map(got));
        const rest = { rivers: rivers ?? undefined, field, seed: params.seed };
        const plan = planLink(task, { height, cover, ...rest }, R);
        // As `PathLayer` does.
        if (isCartWay(task.network) && wantsDrawnGround(plan)) {
          const keys = taskTiles(task, R, PROFILE_GROUND_LEVEL);
          const fine = new Map(
            (await tiles(keys, false)).map((t) => [tileKeyString(t.key), drawnTileOf(t)]),
          );
          const noise = renderDetailNoise(params.seed);
          const ground = drawnRouterGround(fine, R, noise, true);
          return pathLink(planLink(task, { ...ground, ...rest }, R), R);
        }
        return pathLink(plan, R);
      },
    });
  };
  const open = async (center: Readonly<Vec3d>, reach: number): Promise<WalkedWorld> =>
    using(await alignments(center, reach), kept('terraces', center, reach));
  const whole = (al: Alignments): Promise<WalkedWorld> =>
    using(al, kept('terraces', new Vec3d(0, 1, 0), 0));
  const using = async (record: Alignments, file: string): Promise<WalkedWorld> => {
    const al = { ...record, water: version };
    const terraces = await terracesOf(al, file);
    water?.trimStreams(0, BUILD_STREAMS);
    const tunnels = tunnelRecords(al);
    return {
      ...world0,
      alignments: al,
      edits: terrainEditsFor({
        radius: R,
        channels: index,
        terraces,
        corridors: alignmentCorridors(al, params.seed, global.geology ?? null),
        mouths: mouthTerraform(al),
        bores: boreHolds(tunnels),
        interiors: tunnelInteriors(tunnels, R),
        operators: dams,
      }),
    };
  };
  return { params, key, built, global, index, water, tiles, open, whole, lay, bare };
}
