/**
 * Settlements with the ground they are planned on, for the grown generator's tools and tests
 * (P-065): the world as the app opens it (`siteWorld`), the ground patch of one settlement read
 * from it (`readSite`), and its record on disk (`writeSite`, `loadSite`), so that a plan can be
 * made in plain Node in milliseconds without a world or a GPU.
 *
 * A record is `<index>.json` (the settlement's input without its ground, the patch's lattice, the
 * world's seed) beside `<index>.bin` (the heights as float32, then the water as bytes). The
 * folder is `GROWN_SITES`, or `tools/out/grown-sites`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { gunzipSync } from 'node:zlib';
import type { WorldSeed } from '../src/core/rng';
import { tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { InfraScene } from '../src/render/world/infra/infraScene';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { terrainEditsFor } from '../src/world/edits/assemble';
import { globalMapSampler } from '../src/world/edits/samplers';
import type { TerraceFlight } from '../src/world/edits/terrace';
import type { TerrainEdits } from '../src/world/edits/terrainEdits';
import { WONDER_SITE_RADIUS } from '../src/world/edits/wonders';
import { planWorldTerraces, terraceAvoid } from '../src/world/farmland';
import { fineReliefOf } from '../src/world/fineRelief';
import type { FineRelief } from '../src/world/fineRelief';
import { finalReliefOf } from '../src/world/geography/finalRelief';
import type { GlobalWorld } from '../src/world/globalPipeline';
import type { GpuContext } from '../src/world/gpu/gpuContext';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { sitedWonders, tileWonders, wonderWet } from '../src/world/gpu/tileWonders';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { drawnTileOf } from '../src/world/networks/fineGround';
import { boreHolds, tunnelInteriors, tunnelRecords } from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import type { PlanetParams } from '../src/world/params';
import type { World } from '../src/world/pipeline';
import type { RiverIndex } from '../src/world/riverIndex';
import {
  PatchFiller,
  patchAreaOf,
  patchHeight,
  patchTiles,
  patchWater,
} from '../src/world/settlements/grown/groundPatch';
import { PACKS } from '../src/world/settlements/grown/packs';
import type { StylePack } from '../src/world/settlements/grown/stylePack';
import type { GroundPatch } from '../src/world/settlements/grown/types';
import { regionPacks } from '../src/world/settlements/regionPacks';
import { forestAt, withoutWood } from '../src/world/settlements/treeless';
import { settlementInput, settlementWorld } from '../src/world/settlements/fromGraph';
import type { SettlementWorld } from '../src/world/settlements/fromGraph';
import type { SettlementInput } from '../src/world/settlements/types';
import { damWalls } from '../src/world/water/damWalls';
import { WaterIndex } from '../src/world/water/waterIndex';
import { riverTerrain } from '../src/world/water/worldRivers';
import { waterOnGraph } from '../src/world/water/onGraph';
import { buildWorld } from '../src/world/worldBuild';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import type { BuiltWorld } from '../src/world/worldBuild';
import { keptGround } from './keptGround';
import { raiseForms } from './previewForms';
import { previewGiven, previewWorld } from './previewWorld';

/** The world of the review sites, opened as the app opens it. */
export interface SiteWorld {
  gpu: GpuContext;
  params: PlanetParams;
  built: BuiltWorld;
  world: World;
  global: GlobalWorld;
  index: RiverIndex;
  synth: TileSynthesizer;
  alignments: Alignments | null;
  infra: InfraScene;
  edits: TerrainEdits;
  fineRelief: FineRelief;
  /** What `settlementInput` reads, as the city layer has it. */
  settlements: SettlementWorld;
  /** The level-6 data tiles made so far, by `tileKeyString`. */
  tiles: Map<string, TileData>;
}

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

/**
 * Opens world `seed` with the roads of the record `alignments` (a file of alignment.preview.ts;
 * none: the coarse roads, and no corridors). `terraces` false leaves the terraced fields out,
 * whose plan takes a minute on a software GPU; it is kept beside the tools' worlds.
 */
export async function siteWorld(
  gpu: GpuContext,
  o: { seed?: WorldSeed; alignments?: string; terraces?: boolean } = {},
): Promise<SiteWorld> {
  const built = buildWorld(
    { ...DEFAULT_PLANET_PARAMS, seed: o.seed ?? 1983 },
    { given: previewGiven },
  );
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    DEFAULT_GLOBAL_RESOLUTION,
    built.graph,
  );
  finalReliefOf(built.graph, global, params, previewGiven);
  const f = global.finish;
  const height = globalMapSampler(global.height, global.n);
  const wonders = sitedWonders(built.graph, R, height, wonderWet(global));
  const folds = tileSettlements(built.graph.settlements);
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
        settlements: folds,
      }),
    { settlements: folds, ...keptGround(params.seed, global.n) },
  );
  const { index, water, synth } = rivers;
  await raiseForms({ params, global, graph: built.graph, ...rivers });
  // The water's places and the bridges' widths, as the app has them.
  if (water) waterOnGraph(built.graph, water, world.maps.discharge);
  const alignments = o.alignments ? (deserialize(readFileSync(o.alignments)) as Alignments) : null;
  const mouths = alignments ? mouthTerraform(alignments) : [];
  const tunnels = alignments ? tunnelRecords(alignments) : [];
  const flights = async (): Promise<TerraceFlight[]> => {
    const file = join(
      tmpdir(),
      'wanderglobe-tools-worlds',
      `terraces-${String(params.seed)}-${GENERATOR_VERSION}-${synth.settlements.length}-${mouths.length}.v8`,
    );
    if (existsSync(file)) return revived(deserialize(readFileSync(file))) as TerraceFlight[];
    const plan = await planWorldTerraces({
      graph: built.graph,
      maps: { ...built.world.maps, resolution: built.world.info.resolution },
      radius: R,
      seed: params.seed,
      synthesize: async (keys) => (await synth.generate(keys)).map(drawnTileOf),
      rivers: index.segments,
      avoid: terraceAvoid(
        mouths,
        wonders.map((w) => ({ dir: w.dir, radius: WONDER_SITE_RADIUS[w.kind] ?? 0 })),
      ),
    });
    writeFileSync(file, serialize(plan.flights));
    return plan.flights;
  };
  const infra = new InfraScene(built.graph, R, alignments);
  const edits = terrainEditsFor({
    radius: R,
    channels: index,
    corridors: alignments
      ? alignmentCorridors(alignments, params.seed, global.geology ?? null)
      : [],
    terraces: o.terraces === false ? [] : await flights(),
    mouths,
    bores: alignments ? boreHolds(tunnels) : undefined,
    interiors: alignments ? tunnelInteriors(tunnels, R) : undefined,
    operators: damWalls(water?.places ?? [], R),
  });
  const lake = globalMapSampler(f.drainage.lakeDepth, global.n);
  const settlements = settlementWorld(
    built.graph,
    R,
    { height: (d) => height(d), water: (d) => height(d) <= 0 || lake(d) > 0.5 },
    (i) => built.world.maps.biome[built.graph.settlements.cells[i]!] ?? 0,
    index.segments,
    infra.roadLines,
  );
  if (index instanceof WaterIndex)
    settlements.brooks = (c, reach) => index.source.brooks(c, reach, R);
  return {
    gpu,
    params,
    built,
    world,
    global,
    index,
    synth,
    alignments,
    infra,
    edits,
    fineRelief: fineReliefOf({
      seed: params.seed,
      radius: R,
      geology: synth.geology,
      maps: built.world.maps,
      mapsN: built.world.info.resolution,
      settlements: built.graph.settlements,
      tunnels,
    }),
    settlements,
    tiles: new Map(),
  };
}

/** Makes the data tiles `keys` that the world does not hold yet. */
export async function loadTiles(w: SiteWorld, keys: readonly TileKey[]): Promise<void> {
  const want = keys.filter((k) => !w.tiles.has(tileKeyString(k)));
  for (let i = 0; i < want.length; i += 8) {
    const part = want.slice(i, i + 8);
    const got = await w.synth.generate(part);
    got.forEach((t, j) => w.tiles.set(tileKeyString(part[j]!), t));
  }
}

/** A settlement and the ground it is planned on. */
export interface GrownSite {
  /** Its index in the graph's settlements. */
  index: number;
  /** The world's seed and radius (m), and the biome at its center. */
  seed: WorldSeed;
  radius: number;
  biome: number;
  input: SettlementInput;
  patch: GroundPatch;
}

/**
 * Settlement `i` of a world with its ground patch; with `regions` in the kit of its region and with
 * the houses its neighbors build in it (WP-2.211).
 */
export async function readSite(w: SiteWorld, i: number, regions = false): Promise<GrownSite> {
  const input = settlementInput(w.settlements, i);
  if (regions) {
    const { cells } = w.built.graph.settlements;
    const { biome, moisture } = w.built.world.maps;
    const at = (map: ArrayLike<number>) => (k: number) => map[cells[k]!]!;
    Object.assign(input, regionPacks(w.built.graph, at(biome), at(moisture)).of(i));
    const forest = forestAt(w.global, w.built.graph, i);
    Object.assign(input, withoutWood(input, forest, at(biome)(i), at(moisture)(i)));
  }
  const area = patchAreaOf(input);
  await loadTiles(w, patchTiles(input.center, area, w.params.radius));
  const filler = new PatchFiller(
    {
      radius: w.params.radius,
      seed: w.params.seed,
      tile: (k) => w.tiles.get(tileKeyString(k)),
      edits: w.edits,
      fineRelief: w.fineRelief,
      highWater: w.synth.highWater(i),
    },
    input.center,
    area,
  );
  filler.fill();
  if (filler.missing > 0) throw new Error(`site ${i}: ${filler.missing} nodes without a data tile`);
  return {
    index: i,
    seed: w.params.seed,
    radius: w.params.radius,
    biome: w.settlements.biomes[i]!,
    input: onPatch(input, filler.patch),
    patch: filler.patch,
  };
}

/** The input with the patch as its ground, in place of the global grid's. */
function onPatch(input: Omit<SettlementInput, 'ground'>, patch: GroundPatch): SettlementInput {
  return {
    ...input,
    ground: {
      height: (x, y) => patchHeight(patch, x, y),
      water: (x, y) => patchWater(patch, x, y),
    },
  };
}

/** The folder the records lie in. */
export const sitesDir = (): string =>
  process.env.GROWN_SITES ?? join('tools', 'out', 'grown-sites');

export function writeSite(s: GrownSite, dir = sitesDir()): void {
  mkdirSync(dir, { recursive: true });
  const { ground, ...input } = s.input;
  void ground;
  const { height, water, ...area } = s.patch;
  const head = { ...s, input: { ...input, outline: Array.from(input.outline) }, patch: area };
  writeFileSync(join(dir, `${s.index}.json`), JSON.stringify(head));
  const bin = new Uint8Array(height.byteLength + water.byteLength);
  bin.set(new Uint8Array(height.buffer, height.byteOffset, height.byteLength));
  bin.set(water, height.byteLength);
  writeFileSync(join(dir, `${s.index}.bin`), bin);
}

/** The site of a settlement as `writeSite` kept it; its input's ground reads the patch. */
export function loadSite(index: number, dir = sitesDir()): GrownSite {
  const head = JSON.parse(readFileSync(join(dir, `${index}.json`), 'utf8')) as GrownSite;
  const file = readFileSync(join(dir, `${index}.bin`));
  // The tests' records are gzipped.
  const raw = file[0] === 0x1f && file[1] === 0x8b ? gunzipSync(file) : file;
  const n = head.patch.nx * head.patch.ny;
  if (raw.length !== n * 5) throw new Error(`site ${index}: ${raw.length} bytes for ${n} nodes`);
  const bytes = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length) as ArrayBuffer;
  const patch: GroundPatch = {
    ...head.patch,
    height: new Float32Array(bytes, 0, n),
    water: new Uint8Array(bytes, n * 4, n),
  };
  return { ...head, input: { ...onPatch(head.input, patch), ...guestsAsked() }, patch };
}

/**
 * `GUESTS=earthen-courts:0.5[:0.8,-0.6]`: a border settlement's houses of a neighbor's pack
 * (WP-2.211), their share, and the direction (east, north) its people live in.
 */
function guestsAsked(): Pick<SettlementInput, 'guests'> {
  const [pack, share, toward = '1,0'] = (process.env.GUESTS ?? '').split(':');
  if (!pack) return {};
  const [x, y] = toward.split(',').map(Number) as [number, number];
  const l = Math.hypot(x, y) || 1;
  return { guests: { pack, share: Number(share ?? 0.5), toward: [x / l, y / l] } };
}

/** The pack a site is built with: `PACK`, or its record's. */
export const sitePack = (input: Pick<SettlementInput, 'pack'>): StylePack =>
  PACKS[process.env.PACK ?? input.pack ?? 'medieval-north']!;

/** Whether a site's record exists (tests skip where it does not). */
export const hasSite = (index: number, dir = sitesDir()): boolean =>
  existsSync(join(dir, `${index}.bin`)) && existsSync(join(dir, `${index}.json`));
