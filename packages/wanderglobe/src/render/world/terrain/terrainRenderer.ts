/**
 * The tiled LOD terrain. Each frame:
 *
 *  1. Select tiles by screen-space error (quadtree.ts). A tile only splits
 *     once its children's meshes exist, so the view never has holes.
 *  2. Build missing meshes from cached tile data, highest priority first
 *     (tileMesh.ts), within the frame's build budget, which the world view's
 *     layers share (buildScheduler.ts).
 *  3. Request missing tile data from the GPU synthesizer in batches, one
 *     batch in flight: a page on the GPU for a mesh the GPU can build
 *     (WP-2.12c: levels ≤ 6 without edits, in the biome view), the data on
 *     the CPU for the rest and for what the CPU reads (the CPU twin's patches).
 *  4. Place drawn meshes camera-relative: mesh.position = origin − eye in
 *     float64, and set each mesh's morph factor.
 *  5. Evict least-recently-used data and meshes over budget.
 *
 * Three caches: TileData (CPU heights and materials, levels ≤ 6, also used for
 * ground-height queries and by the layers on the terrain), pages (GPU, levels
 * ≤ 6, meshKernel.ts) and meshes (GPU buffers, any level). A mesh built from
 * pages has its data written by the mesh kernel; one built on the CPU uploads
 * the same layout (`packTileVertices`).
 */
import type { ZoneShift } from '../../common/zoneLook';
import {
  BufferAttribute,
  BufferGeometry,
  InstancedBufferGeometry,
  StorageBufferAttribute,
  DoubleSide,
  FrontSide,
  Group,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  MeshBasicNodeMaterial,
  Vector3,
  Vector4,
} from 'three/webgpu';
import type { Node as TslNode } from 'three/webgpu';
import {
  abs,
  clamp,
  cross,
  dFdx,
  dFdy,
  Discard,
  dot,
  float,
  Fn,
  fwidth,
  If,
  int,
  length,
  max,
  min,
  mix,
  modelWorldMatrix,
  normalize,
  positionWorld,
  pow,
  select,
  smoothstep,
  sqrt,
  step,
  time,
  uniform,
  varyingProperty,
  vec3,
  vec4,
  frontFacing,
} from 'three/tsl';
import { placeCameraRelative } from '../../common/cameraRelative';
import { BuildScheduler, layerLease } from '../../common/buildScheduler';
import type { BuildLease } from '../../common/buildScheduler';
import { directionToCubeFace } from '../../../core/coords';
import type { CubeFace, CubeFaceUv } from '../../../core/coords';
import { Noise3 } from '../../../core/noise';
import { rng } from '../../../core/rng';
import type { WorldSeed } from '../../../core/rng';
import {
  MAX_TILE_LEVEL,
  parentTile,
  tileForDirection,
  tileKey,
  tileKeyString,
  tileSampleDirection,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { tileNumber } from '../../../core/tileNumber';
import { Vec3d } from '../../../core/vec3d';
import { GROUND_PROFILE } from '../../../profiles/ground';
import type { MemoryBudget } from '../../../profiles/profile';
import { MAX_BAKED_LEVEL } from '../../../world/gpu/tileSynth';
import type { TileData, TileRequest, TileSynthesizer } from '../../../world/gpu/tileSynth';
import {
  dataTileError,
  PAGE_BYTES,
  SAMPLE_TILE_BYTES,
  pageKernelsAhead,
  TilePagePool,
  TileSamplePool,
} from '../../../world/gpu/tilePages';
import type { PageSummary } from '../../../world/gpu/tilePages';
import type { AdoptBuffer } from '../../common/adoptBuffer';
import { meshKernelAhead, TileMeshKernel } from '../../common/terrain/meshKernel';
import {
  canopyLanes,
  detailKernelsAhead,
  TileDetailKernel,
} from '../../common/terrain/detailKernel';
import type { DetailOptions, DetailProbe, DetailWgsl } from '../../common/terrain/detailKernel';
import { ClimateTexture } from '../../common/climateTexture';
import { PlanetLighting, RAMP } from '../lighting/planetLighting';
import { RiverShading, RiverStyle } from '../../common/water/riverShading';
import { RiverTables, SEGMENT_CODE_STRIDE } from '../../common/water/riverTables';
import { FACE, PlannedShading, SEDIMENT } from '../../common/water/plannedShading';
import { WATER_WORDS, WaterTables } from '../../common/water/waterTables';
import { TableNodes } from '../../common/tableNodes';
import type { FarmlandContext } from '../../../world/farmland/furlongs';
import type { WaterTableStats } from '../../common/water/waterTables';
import { boundStep, LOW_SEA } from '../water/seaLevel';
import { WAVE_PERIOD, WaterShading } from '../water/waterShading';
import type { RiverIndex } from '../../../world/riverIndex';
import { CHANNEL_SECTION } from '../../../world/water/channelSection';
import { WaterIndex } from '../../../world/water/waterIndex';
import type { InfraScene } from '../infra/infraScene';
import { FINE_STAMPS } from '../../../world/fineStamps';
import { FINE_SCALE_ONE, fineHeights } from '../../../world/fineRelief';
import type { FineRelief, FineScaleKind, FineScales } from '../../../world/fineRelief';
import type { GpuContext } from '../../../world/gpu/gpuContext';
import type { TerrainEdits } from '../../../world/edits';
import { habitabilityAt, HabitabilityTexture } from '../../common/habitabilityTexture';
import { srgbToLinear } from '../../common/palette';
import { localFrame } from '../../../world/edits/frame';
import { EDIT_MIN_LEVEL, STACK_INDEX_LEVEL, tileCap } from '../../../world/edits/stack';
import { CityGround, NO_STREET } from '../city/cityGround';
import { TRODDEN, troddenEarth } from '../city/troddenEarth';
import {
  LightShading,
  LightTables,
  masonry,
  nightFactor,
  PATH_FADE,
  RoadEye,
  roadProfile,
  RoadShading,
  RoadStyle,
  ruralSpeckle,
} from '../infra/roadShading';
import { cartTrack, oldRoad, pathTread, TREAD_REACH } from '../infra/pathTread';
import type { TreadOutput } from '../infra/pathTread';
import { PROFILE_RANGE, PROFILE_REACH } from '../infra/roadProfile';
import { shareTables, takeOpenings, TunnelTables } from '../infra/tunnelTables';
import { ExposedRoads } from '../infra/exposureTables';
import { PathTables, WALK_ROOM } from '../infra/pathTables';
import { listAttribute, segmentAttribute, uploadSpan } from '../infra/roadShading';
import type { WalkTiles } from '../infra/walkTiles';
import { OPENING, OPENING_KIND } from '../../../world/edits/openings';
import { bumpNormal, exaggeratedNormal } from './facets';
import { FURLONG_TABLE, FURLONG_TABLE_VEC4S, FurlongTable } from './furlongTable';
import type { FarmlandWorld } from '../../../world/farmland';
import { dataHeight } from '../../../world/tileSurface';
import { LandShading, periodicValueNoise, SNOW_DEPTH } from './landShading';
import { snowDepthAt, snowParamsOf, TOWN_STEP, townsNear, wrapWave } from './snowDepth';
import type { SnowParams } from './snowDepth';
import { CANOPY_THRESHOLD, canopySeed } from '../../../world/canopy';
import { CanopyStyle, canopyShellMaterial } from '../forest/canopyShell';
import {
  DEFAULT_LOD,
  selectTiles,
  TILE_SEGMENTS,
  vertexSpacing,
} from '../../common/terrain/quadtree';
import {
  aheadView,
  bubblePriority,
  BUBBLE_LEVEL,
  lookAheadPriority,
  LOOK_AHEAD_SECONDS,
  PROMOTION_BUBBLE,
  tilesWithin,
} from '../../common/terrain/prefetch';
import type { NearTile } from '../../common/terrain/prefetch';
import {
  DATA_SHARE,
  DATA_TILE_BYTES,
  DEFAULT_TILE_MEMORY_MIB,
  fitSelection,
  MESH_TILE_BYTES,
} from '../../common/terrain/terrainBudget';
import type { LodOptions, LodView } from '../../common/terrain/quadtree';
import { TileCache, TileRequestQueue } from '../../common/terrain/tileCache';
import {
  buildTileGeometry,
  buildTileIndex,
  buildTileMesh,
  colorFor,
  dataNumberFor,
  dataTileFor,
  lakeSampler,
  mapSample,
  facetSampler,
  packTileVertices,
  renderDetailOctaves,
  surfaceSampler,
  VERTEX_FLOATS,
  VERTEX_LAYOUT,
} from '../../common/terrain/tileMesh';
import type { TileGeometry } from '../../common/terrain/tileMesh';
import type {
  BedSlopes,
  MeshOptions,
  SurfaceSampler,
  TileViewMode,
} from '../../common/terrain/tileMesh';
import { bedSlopeTable } from '../../../world/geology/layeredRock';
import { MicroFacets } from './microFacets';
import { PaintedGround } from './paintedGround';
import { sagaStudy } from '../sagaStudy';
import type { TownSurface } from '../city/cityGround';
import { LodCut, MORPH_RATE } from '../../common/terrain/lodCut';
import type { CutLeaf, CutResult } from '../../common/terrain/lodCut';
import {
  CUT_VERTEX_WORDS,
  CUT_VERTICES,
  cutIndex,
  faceFrames,
  packCutVertices,
  SLOT_BYTES,
} from '../../common/terrain/cutGrid';
import { cutInputs, FRAME_VEC4S, INSTANCE_VEC4S, meshInputs } from './terrainInputs';
import type { CutBuffers, SurfaceLift, TerrainInputs } from './terrainInputs';
import { dropMesh, forgetMesh } from '../../common/dropMesh';
import { sceneUniform } from '../../common/sceneUniforms';

/** 32-bit words per slot of the shared grid's pool. */
const SLOT_WORDS = CUT_VERTICES * CUT_VERTEX_WORDS;

/**
 * A path's paint: the factors on the soil under a footpath and a goat path and on the ground of the
 * bank over a tread; on rock the share of `PATH_PAINT_DUST` (linear) and the factor on both; in snow
 * the factor on it. Tuning values.
 */
const PATH_PAINT = {
  footpath: 1,
  goat: 1.05,
  bank: 0.9,
  dust: 0.6,
  rock: 1.3,
  /** How near the ground's color (linear) lies to its soil's where the soil is bare. */
  bare: [0.03, 0.09] as const,
  /** Under how much color, as a share of the brightness, pale ground is stone and not sand or soil. */
  gray: [0.28, 0.42] as const,
  /** From this green on a rock is pale and its paths are darker than it, by `paleRock`. */
  pale: [0.24, 0.29] as const,
  paleRock: 0.42,
  /** How many times as bright as its rock a path is at most: on basalt dust alone is chalk. */
  most: 2.4,
  /** What a river's sand and gravel keep of their color where they are trodden, and other pale stones. */
  gravel: 0.66,
  snow: 0.7,
};
/**
 * The light on a path as shares of the light on the ground beside it, from the least to the most. A
 * level tread takes more sun than its slope, or less, which can cancel the difference its paint makes:
 * so on pale rock, whose paths are darker, the tread is never lit brighter than the rock, and elsewhere
 * never much darker. The bank, which turns from the sun, keeps most of the light.
 */
const PATH_LIGHT = {
  tread: [0.92, 1.7] as const,
  pale: [0.7, 1] as const,
  bank: [0.78, 1.1] as const,
};
const PATH_PAINT_DUST = vec3(0.36, 0.3, 0.22);
/** An old road's paving (linear): weathered stone, as the bridges' masonry. */
const PATH_PAINT_PAVING = vec3(0.27, 0.26, 0.225);

/** GGX roughness of puddles on roads: still water, nearly a mirror. */
const PUDDLE_ROUGHNESS = 0.06;
/** A planet coordinate modulo the wave period, in float64. */
const wrapCoordinate = (x: number) => ((x % WAVE_PERIOD) + WAVE_PERIOD) % WAVE_PERIOD;

export interface TerrainStats {
  drawn: number;
  dataTiles: number;
  meshes: number;
  generated: number;
  pending: number;
  deepest: number;
  /** Quadtree nodes visited by the last selection. */
  visited: number;
  /** Level-6 data tiles in the promotion bubble, and how many are loaded. */
  bubble: number;
  bubbleReady: number;
  /** Data tiles the look-ahead asked for this frame. */
  ahead: number;
  /** Tiles the view wants but cannot build for lack of data: detail arriving late. */
  waiting: number;
  /** Canopy shells drawn. */
  shells: number;
  /**
   * The CDLOD cut's leaves in view still morphing toward their targets or waiting to split or
   * merge (WP-2.13b); 0 when meshes draw the terrain.
   */
  settling: number;
  /** Pages resident on the GPU (WP-2.12c). */
  pages: number;
  /** Tiles synthesized so far into pages only, and read back to the CPU (with or without a page). */
  pagedOnly: number;
  readBack: number;
  /** Meshes built so far from pages, by the detail kernel (WP-2.14b), and on the CPU. */
  gpuMeshes: number;
  detailMeshes: number;
  cpuMeshes: number;
  /** Tiles' full-resolution samples resident on the GPU for the detail kernel. */
  samples: number;
  /**
   * The CDLOD cut's leaves drawn with the openings' material, last frame (WP-2.14a): since
   * WP-2.35a only those whose list holds an open opening.
   */
  mouthLeaves: number;
  /**
   * The openings' plugs last frame (WP-2.35a, D-110): plugged (their interior drawn), open
   * (and the drawn surface within the collar), and closed by the collar's rule.
   */
  openings: { plugged: number; open: number; collar: number };
  /**
   * The segment lists the drawn leaves' fragments loop over, last frame (WP-2.48): the longest
   * list of rivers, roads and lights among the leaves, and the lists' mean length per leaf.
   */
  lists: {
    riverMax: number;
    roadMax: number;
    lightMax: number;
    riverMean: number;
    roadMean: number;
    lightMean: number;
  };
  /**
   * The drawn triangles' size on screen, last frame (WP-2.48): each leaf's corners projected,
   * its area shared among its triangles; the shares of the terrain's triangles in leaves whose
   * mean triangle covers under 1 and under 4 pixels, and the triangles in view.
   */
  triangleSize: { under1: number; under4: number; inView: number };
}

/** A tile's page in the pool and its summary. */
interface PageEntry {
  page: number;
  summary: PageSummary;
}

/** Tiles per synthesis batch. */
const BATCH = 8;
/** The ground the sea leaves at low tide, by its height over the mean sea (m). */
const FLAT = {
  /** Where the wet ground begins, and from where it is wet all over. */
  dry: [0.12, -0.3] as const,
  /** Where its mud begins, and from where mud is most of it. */
  muddy: [-0.3, -2.5] as const,
  /** Wet sand over dry; the mud (linear albedo). */
  wetSand: 0.52,
  mud: [0.125, 0.103, 0.075] as const,
};
/** The painted sea over the ground at high tide (`LowSea.flood`). */
const FLOOD = {
  /** Water that stands over the mean sea is sea where the flood is this much higher (m). */
  over: 0.4,
  /**
   * The slope its surf is drawn for: the way to its shore is its depth over this, which ends the
   * surf (`WaterShading.foamWidth`) where the water is about 60 cm deep, as on the drawn sheet.
   */
  slope: 0.007,
  /** The surf's lines go over to that way as the sea rises to this (m). */
  surf: 0.3,
  /** The share of wet sand in the color of the ground it covers, and from which height (m) up. */
  wet: 0.7,
  ground: [-0.4, 0.2] as const,
} as const;
/**
 * The terrain's pools on the GPU, from the profile (`MemoryBudget`, WP-2.153): the shared grid's
 * slots, the baked tiles' pages and the tiles' full samples for the detail kernel.
 */
export type TerrainPools = Pick<
  MemoryBudget,
  'terrainSlots' | 'terrainYields' | 'terrainPages' | 'terrainSamples'
>;

/** A frame's view for the terrain, with the camera's velocity for the look-ahead. */
export type TerrainView = Omit<LodView, 'exaggeration'> & {
  velocity?: Readonly<Vec3d>;
  /** Seconds since the last frame: the cut's morph moves by it; 0 or none is a still view. */
  dt?: number;
};

/** A tile's slot in the shared grid's pool (WP-2.13c), and what its instance carries. */
interface SlotEntry {
  slot: number;
  /** The tile's center on the sphere (m), for the canopy shell's range. */
  origin: Vec3d;
  minHeight: number;
  maxHeight: number;
  forestMax: number;
  /**
   * River, road, tunnel, light and path list ranges, start and count each, then the vertices'
   * spacing for planned rivers (`riverSpacing`).
   */
  ranges: number[];
  /** The edit stack's operators when it was built, or when none of those since reached it. */
  operators: number;
  /** Whether an operator reached it since: drawn only until its new slot is built. */
  stale: boolean;
}

/** Where a slot's `ranges` hold the paths'. */
const PATH_RANGE = 8;

/** The shared grid's state for a world (WP-2.13c). */
interface CutState {
  device: GPUDevice;
  /** The slot pool: SLOT_BYTES per tile. */
  pool: GPUBuffer;
  capacity: number;
  free: number[];
  /**
   * The terrain's instances without a tunnel mouth; those with one, in their own buffer and
   * draw (WP-2.14a); the shell's, a subset of both, in a third.
   */
  buffers: CutBuffers;
  mouthBuffers: CutBuffers;
  shellBuffers: CutBuffers;
}

/** Instances one draw of the shared grid holds. */
const MAX_INSTANCES = 1024;

/** Prefetch settings. */
export interface TerrainPrefetch {
  enabled: boolean;
  /** Radius of the level-6 bubble around the camera's nadir (m). */
  bubble: number;
  /** How far ahead the look-ahead places a moving camera (s). */
  aheadSeconds: number;
}

export interface TerrainWorld {
  synth: TileSynthesizer;
  seed: WorldSeed;
  radius: number;
  reliefScale: number;
  /** River segments to draw; none when absent. */
  rivers?: RiverIndex;
  /** Roads and settlement lights; none when absent. */
  infra?: InfraScene;
  /** Terrain edits: road corridors graded in; none when absent. */
  edits?: TerrainEdits;
  /**
   * The fine relief by kind of ground (`fineReliefOf`, WP-2.145): the world's ground holds it
   * (`displaySurfaceAt`), and `drawFineRelief` says whether it is drawn; none when absent.
   */
  fineRelief?: FineRelief;
  /**
   * The ground at an anchor (m), the global height field's bilinear (`globalMapSampler`): the
   * zero the detail kernel packs the edits' elevations at, so its walk stays small at any
   * altitude (D-675). Required whenever `edits` is set.
   */
  anchorGround?: (d: Readonly<Vec3d>) => number;
  /** The zones' palette shift; none when absent. */
  zoneShift?: ZoneShift;
  /** The settlements' field systems and the open field's furlongs (WP-2.64a); none when absent. */
  farmland?: FarmlandWorld;
}

/** The terrain's shadow factor from which glints come in (1 is full sun). */
const GLINT_FULL_SUN = 0.9;
/**
 * The furlongs' shading (WP-2.64a): the ridges' normal fades out as a pixel's footprint (m)
 * grows from `fade[1]` to `fade[0]`, where they would alias; each strip's albedo is off its
 * field's by up to ±`tone`.
 */
const FURLONG_SHADE = { fade: [9, 3] as const, tone: 0.05 };
/** Soft snow's drifts tilt its normal within this distance (m), fading over its far half. */
const DRIFT_RANGE = 8000;
/** Distances (m) over which a settlement's light points on the ground fade in. */
const LIGHTS_NEAR: [number, number] = [2_000, 6_000];
/** The pre-pass's push of the depth twin away from the camera, as a share of its distance. */
export const PREPASS_PUSH = 1e-5;
/**
 * The albedo (linear) a mouth tile's back faces take (WP-2.97a, D-637): the dark earth of a cut,
 * lit by the sky and a third of the sun.
 */
export const MOUTH_BACK: [number, number, number] = [0.14, 0.11, 0.08];
/** And as a share of the vertex's distance from its tile's origin: float32 rounding there. */
export const PREPASS_ROUNDING = 1e-5;
/** The ground round the walker that must stand still (m). */
export const NEAR = 300;
/** Frames without a change after which it does. */
const STILL = 3;
/** How many times its budgets a frame may spend while nothing of it is seen (`hurried`). */
export const HURRY = 6;
/** The data under the eye: asked for below this height (m), before anything the view wants. */
const UNDER = { height: 20_000, priority: 1e5 } as const;

/**
 * The pre-pass's depth bias by the triangle's depth slope (WebGPU's `depthBiasSlopeScale`, in
 * pixels' worth of the slope), and its constant bias in the depth format's steps. The push
 * above is a share of the distance and the same at every angle, but where a triangle is seen
 * nearly edge-on its depth changes by a large share of the distance from one pixel to the next,
 * and the two passes' rasterizers place its pushed and unpushed edges a fraction of a pixel
 * apart: the shaded pass then fails the depth test along those edges and the sky shows through
 * (the holes of D-099, Niklas, 2026-12-03). A bias by the slope grows exactly there (D-236).
 */
export const PREPASS_SLOPE = 2;
export const PREPASS_UNITS = 1;

export class TerrainRenderer {
  readonly group = new Group();
  readonly stats: TerrainStats = {
    drawn: 0,
    dataTiles: 0,
    meshes: 0,
    generated: 0,
    pending: 0,
    deepest: 0,
    visited: 0,
    bubble: 0,
    bubbleReady: 0,
    ahead: 0,
    waiting: 0,
    shells: 0,
    settling: 0,
    pages: 0,
    pagedOnly: 0,
    readBack: 0,
    gpuMeshes: 0,
    detailMeshes: 0,
    cpuMeshes: 0,
    samples: 0,
    mouthLeaves: 0,
    openings: { plugged: 0, open: 0, collar: 0 },
    lists: { riverMax: 0, roadMax: 0, lightMax: 0, riverMean: 0, roadMean: 0, lightMean: 0 },
    triangleSize: { under1: 0, under4: 0, inView: 0 },
  };
  readonly prefetch: TerrainPrefetch = {
    enabled: true,
    bubble: PROMOTION_BUBBLE,
    aheadSeconds: LOOK_AHEAD_SECONDS,
  };
  lod: LodOptions = { ...DEFAULT_LOD };
  /**
   * The selection's options: `lod`, with a mesh per tile (`?cdlod=0`) no deeper than level 9, as
   * before WP-2.14c, since those meshes are built on the CPU.
   */
  private get selectionLod(): LodOptions {
    return this.cut ? this.lod : { ...this.lod, maxLevel: Math.min(this.lod.maxLevel, 9) };
  }
  geomorph = true;
  /** The world view's shared build budget (WP-2.12a); null: one of its own, `buildBudgetMs`. */
  builds: BuildScheduler | null = null;
  private readonly ownBuilds = new BuildScheduler();
  /** Milliseconds per frame spent building meshes when the terrain has a budget of its own. */
  buildBudgetMs = 8;
  /**
   * Hands the mesh kernel's buffers to three (set by the world view, `bufferAdopter`); without
   * it every mesh is built on the CPU from read-back data, as before WP-2.12c.
   */
  adoptBuffer: AdoptBuffer | null = null;
  /** Meshes from GPU pages where the GPU can build them (`?pages=0` turns it off; applies at setWorld). */
  usePages = true;
  private pool: TilePagePool | null = null;
  private kernel: TileMeshKernel | null = null;
  /** The pages' and the mesh kernels being compiled: no tile is made before; null once they are. */
  private kernelsSoon: Promise<unknown> | null = null;
  /** The finest tiles and those with edits on the GPU (WP-2.14b; `?detail=0` builds them on the CPU). */
  useDetailKernel = true;
  /** The detail kernel's most edit visits per submission (WP-2.92a; null: DISPATCH_WORK). */
  detailWork: number | null = null;
  /** False: the detail kernel walks every spline segment (WP-2.92a's check). */
  detailCull = true;
  /** The detail kernel's edit WGSL (D-565): the flat walk; `?detailWgsl=current` the other. */
  detailWgsl: DetailWgsl = 'flat';
  /** The detail kernel's probes (`?detailProbe=`, D-565); none by default. */
  detailProbes: DetailProbe[] = [];
  /**
   * Where the detail kernel logs (D-565): with it the pipelines are created asynchronously and
   * the tiles stay on the CPU until they are ready; null: created at once, silently.
   */
  detailLog: ((line: string) => void) | null = null;
  /**
   * Whether the tiles the detail kernel draws wait for it while it compiles, their coarser parents
   * drawn meanwhile. On Direct3D the kernel took 450.9 s to compile (the G14, 2026-12-30), and
   * the CPU built every fine tile for that long, at one to three frames a second. Off: the CPU
   * builds them until the kernel is ready, as since D-565 and as the tools and tests have it. A
   * kernel that fails falls to the CPU either way, as do the levels over the edits' first, which
   * have no parent to draw, and a kernel made again for a world already shown (`rebuildMeshes`).
   */
  detailWaits = false;
  /** Whether the detail kernel is asked for and not yet compiled. */
  private detailPending = false;
  /** Counts the worlds the detail kernel was asked for, so a late pipeline is dropped. */
  private detailGeneration = 0;
  private samplePool: TileSamplePool | null = null;
  private detailKernel: TileDetailKernel | null = null;

  private world: TerrainWorld | null = null;
  private exaggeration = 1;
  /** Height exaggeration, shared with layers drawn on the terrain (trees). */
  readonly exaggerationUniform = sceneUniform(1);
  /** 1 while the ground is drawn with the fine relief (`drawFineRelief`), else 0. */
  private readonly bandShade = uniform(0);
  /** Planned towns' built masks for the canopy shell's mesh; set by the scene. */
  cityBuilt: ((d: Readonly<Vec3d>) => boolean | null) | null = null;
  /** The planned towns' urban ground, written by the city layer. */
  cityGround: CityGround | null = null;
  private mode: TileViewMode = 'biome';
  private detail: Noise3 = new Noise3(rng(0, 'render-detail'));
  /** The record's bed slopes for the CPU's strata (`strataAt`, WP-2.74). */
  private bedSlopes: BedSlopes | null = null;
  private readonly index = new BufferAttribute(buildTileIndex(), 1);
  private material: MeshBasicNodeMaterial;
  /** The ground's own material (not the shell's), for the benchmark's layer switch. */
  get landMaterial(): MeshBasicNodeMaterial {
    return this.material;
  }
  /** The forest's canopy shell over forested tiles; built with the material. */
  private shellMaterial!: MeshBasicNodeMaterial;
  /** Depth only, pushed a little away from the camera: the pre-pass's material. */
  private depthMaterial!: MeshBasicNodeMaterial;
  /**
   * The ground and its pre-pass for tiles with a tunnel mouth (WP-2.14a, D-099): the same
   * materials with the discard that opens the mouths, which turns off the early depth test for
   * the fragments of its draw only. Built with the material.
   */
  private mouthMaterial!: MeshBasicNodeMaterial;
  private mouthDepthMaterial!: MeshBasicNodeMaterial;
  /**
   * Parts of the terrain shader, each skipped by a uniform branch while its value is 0: the
   * benchmark's switches for taking the shader's cost apart (WP-2.11b). All on in the app.
   */
  readonly parts = {
    rivers: uniform(1),
    lights: uniform(1),
    surface: uniform(1),
    shine: uniform(1),
    /** The light loop's reach test (WP-2.48): 0 evaluates every light in a leaf's list. */
    lightReach: uniform(1),
    /** The open field's ridge-and-furrow (WP-2.64a): 0 draws none (`OFF=furlongs`). */
    furlongs: uniform(1),
  };
  /** The open field's furlongs round the eye (WP-2.64a), while the world has farmland. */
  private furlongs: FurlongTable | null = null;
  /** Trial (WP-2.11b): draw the terrain after the other opaque layers, which then hide ground. */
  terrainLast = false;
  /**
   * A depth-only pre-pass of the terrain before everything, the terrain itself drawn after the
   * other opaque layers (WP-2.11b: 26 to 28% less GPU time on the G14). Its depth copy runs
   * the shaded pass's own vertex code and is pushed back by the rounding of large coordinates
   * (the gaps of 2026-11-29 came from a smaller push on separate code). Off from 2026-11-30
   * (D-099) for holes where ground is seen edge-on at sunset, and on by default again since
   * 2026-12-03 with a depth bias by the triangle's slope that closes them (D-236);
   * `?prepass=0` turns it off.
   */
  prepass = true;
  /**
   * The terrain drawn single-sided (WP-2.11b): the default, since the gaps of 2026-11-29 came
   * from the pre-pass alone (`?singleSided=0` turns it off).
   */
  get singleSided(): boolean {
    return this.oneSided;
  }

  set singleSided(on: boolean) {
    this.oneSided = on;
    for (const [m, holes] of [
      [this.material, false],
      [this.depthMaterial, false],
      [this.mouthMaterial, true],
      [this.mouthDepthMaterial, true],
    ] as const) {
      if (!m) continue;
      m.side = this.sideFor(holes);
      m.needsUpdate = true;
    }
  }

  /**
   * Whether the tiles with openings draw their back faces (WP-2.97a, D-637): a discard's edge in a
   * bank standing over the paving, or a coarser level's ground cut by a cutting's box, opens a slot
   * onto the hill's inside; drawn, its back faces read as the dark earth of a cut instead of the
   * sky beyond (`?mouthBacks=0` leaves them out). Read when the material is built.
   */
  mouthBacks = true;

  /** The side a terrain material draws: both on the tiles with openings while `mouthBacks`. */
  private sideFor(holes: boolean): typeof FrontSide | typeof DoubleSide {
    return this.oneSided && !(holes && this.mouthBacks) ? FrontSide : DoubleSide;
  }

  private oneSided = true;
  /**
   * Whether the terrain's shaders open the ground at tunnel mouths (WP-2.2e). A discard in a
   * shader turns off the GPU's early depth test for every fragment of the material, so the
   * benchmark builds without it (`?holes=0`) to measure that cost. Read when the material is
   * built (with each world).
   */
  mouthHoles = true;
  /**
   * Whether every cutting box opens with its plug, as before WP-2.97a (`?cutBoxes=1`), instead of
   * only the face's and those over a coarser level's hump (D-637).
   */
  cuttingBoxesAlways = false;
  /** The plugs whose interiors are drawn, by the layer that draws them (`setPlugged`). */
  private readonly plugged = new Map<string, ReadonlySet<number>>();
  /**
   * The plugs of the bores the camera stands in (`setInside`): their openings open
   * whatever the drawn ground's error, for from inside a mouth is the frame of the view
   * and the collar's coarse sheet would stand in the passage (D-424; the collar's rule is
   * for looks from outside).
   */
  private insidePlugs: ReadonlySet<number> = new Set();
  /** The plugs whose openings into the hill are open, last frame. */
  private readonly openPlugs = new Set<number>();
  /**
   * Per plug, the updates its open openings have stayed beyond the collar's stay margin
   * (`OPENING.collarFrames` closes one, WP-2.83).
   */
  private readonly collarStreak = new Map<number, number>();
  /** Scales the pre-pass's push (`?prepassPush=`), for finding the least that works. */
  readonly prepassPush = uniform(1);
  /**
   * The pre-pass's slope-scaled and constant depth bias (`?prepassSlope=`, `?prepassUnits=`;
   * PREPASS_SLOPE, PREPASS_UNITS). Pipeline state: read when the materials are built.
   */
  prepassSlope = PREPASS_SLOPE;
  prepassUnits = PREPASS_UNITS;
  private readonly twins = new Map<Mesh, Mesh>();
  private twinsShown = new Set<Mesh>();
  /** Each forested tile mesh's shell, sharing its geometry and userData. */
  private readonly shells = new WeakMap<Mesh, Mesh>();
  private shellsShown = new Set<Mesh>();
  /** Canopy shell settings. */
  readonly canopy = new CanopyStyle();
  private rivers: RiverTables | null = null;
  /** The planned rivers' and streams' lists, in place of `rivers` where the world has a water plan. */
  private planned: WaterTables | null = null;
  private roads: RiverTables | null = null;
  /** The roads' segments with the banks' exposure after them (WP-2.95b), where the world has it. */
  private exposed: ExposedRoads | null = null;
  /**
   * The paths' paint tables (WP-2.6): the marks ride the roads' machinery but their own
   * lists, so the roads' paint is untouched by them and a ford's streak can show
   * through the water, which the roads' `isDry` gate would close.
   */
  private paths: RiverTables | null = null;
  /**
   * The paths' marks merged after the roads' and the openings' segments in the same two
   * buffers (WP-2.6): the fragment stage has no storage-buffer pair to spare, so one
   * shading reads the roads' range and the paths' own range of the same lists.
   */
  private pathAll: PathTables | null = null;
  /** The road tables with the tunnels' mouths after them, when the world has tunnels. */
  private tunnels: TunnelTables | null = null;
  private lights: LightTables | null = null;
  /** What the materials read of the world, by name: a next world of the same shape brings its own. */
  private readonly tables = new TableNodes();
  /** The shape (`shape`) the materials were built for; they stay for a world like it once `foresee`n. */
  private builtFor: string | null = null;
  private lasting = false;
  private readonly habitability = new HabitabilityTexture(null, 1);
  /** Road, pavement and night-light settings. */
  readonly roadStyle = new RoadStyle();
  /** The eye for the road profile's frame, split for precision (set by `update`). */
  readonly roadEye = new RoadEye();
  /** Sea and lake shading inside the terrain material. */
  readonly water: WaterShading;
  /** River drawing settings. */
  readonly riverStyle = new RiverStyle();
  /** Land albedo: moisture, rock, snow, season and detail. */
  readonly land = new LandShading();
  /** Stepped relief finer than the mesh near a low camera. */
  readonly micro = new MicroFacets();
  /** The painted kit on the ground near the camera (WP-2.43b). */
  readonly paint = new PaintedGround();
  /**
   * A view of the covers for tools (WP-2.44): 0 off; 1 rock red, snow green, the ice sheet's
   * bare ice blue over a third of the ground's own color; 2 the ground's own (vertex) color.
   * Unlit, under the aerial perspective.
   */
  readonly debugCover = uniform(0);
  private readonly data = new TileCache<TileData>(DATA_SHARE * DEFAULT_TILE_MEMORY_MIB * 2 ** 20);
  /** Pages on the GPU; evicting one frees its slot. Two batches' worth stay free. */
  private readonly pages = new TileCache<PageEntry>(0, (e) => this.freePages.push(e.value.page));
  private freePages: number[] = [];
  private readonly pageQueue = new TileRequestQueue();
  /** Tiles' full-resolution samples on the GPU, by their entry in the sample pool (WP-2.14b). */
  private readonly sampleTiles = new TileCache<number>(0, (e) => this.freeSamples.push(e.value));
  private freeSamples: number[] = [];
  private readonly sampleQueue = new TileRequestQueue();
  /** Whether a tile's mesh comes from pages, by tile (edits are looked up once). */
  private readonly pagedCache = new Map<string, boolean>();
  /**
   * Tiles' geometric errors from their data (page summaries, or the CPU's for its meshes), by
   * the tile's number: the cut asks for every node's each frame.
   */
  private readonly errors = new Map<number, number>();
  /**
   * How long a frame may build the water plan's streams for the tiles it asks for (ms, a tuning
   * value); a headless render, which waits for every tile anyway, sets Infinity.
   */
  streamBudget = 5;
  /**
   * Nothing drawn is seen (`WorldScene.hurry`): the tiles change at once instead of morphing, and a
   * frame builds streams for longer.
   */
  hurried = false;
  /** Whether a tile round the eye is missing, or drawn on ground that is no more (as of the last frame). */
  nearMissing = false;
  /** The frames since the tiles drawn round the eye last changed, and where the eye stood (unit). */
  private nearStill = 0;
  private nearDrawn = '';
  private readonly nearAt = new Vec3d();
  /** The synthesis batch in flight. */
  private readonly inFlight = new Set<string>();
  private busy = false;
  private generated = 0;
  private readonly meshes = new TileCache<Mesh>(
    (1 - DATA_SHARE) * DEFAULT_TILE_MEMORY_MIB * 2 ** 20,
    (e) => {
      this.planned?.release(e.tile);
      const shell = this.shells.get(e.value);
      if (shell) {
        this.group.remove(shell);
        forgetMesh(shell);
        this.shellsShown.delete(shell);
      }
      const twin = this.twins.get(e.value);
      if (twin) {
        this.group.remove(twin);
        forgetMesh(twin);
        this.twins.delete(e.value);
        this.twinsShown.delete(twin);
      }
      // The index buffer is shared by every tile: detach it, or dispose() would free it for all.
      e.value.geometry.setIndex(null);
      dropMesh(e.value);
      // The mesh kernel's buffer, if three never drew the mesh (it destroys those it has).
      (e.value.userData.gpuData as GPUBuffer | undefined)?.destroy();
    },
  );
  private readonly queue = new TileRequestQueue();
  /** The bubble's tiles, recomputed when the nadir moves. */
  private bubbleTiles: NearTile[] = [];
  private readonly bubbleKeys = new Set<string>();
  private readonly bubbleCenter = new Vec3d();
  private bubbleRadius = -1;
  /** The look-ahead's wanted tiles, re-requested each frame and recomputed every few. */
  private aheadWanted: { tile: TileKey; priority: number }[] = [];
  private aheadFrame = 0;
  private visible = new Set<Mesh>();
  /**
   * The CDLOD terrain (WP-2.13c): the cut of lodCut.ts drawn as one shared grid, instanced,
   * from a pool of slots on the GPU; false draws a mesh per tile as before (`?cdlod=0`,
   * `CDLOD=0`). Applies at setWorld.
   */
  useCut = true;
  /** The shared grid's state for the current world, or null while meshes draw the terrain. */
  private cut: CutState | null = null;
  /** The cut through the quadtree (lodCut.ts), kept from frame to frame. */
  readonly lodCut = new LodCut();
  /** The height range the cut is answered with (`HeightRange`), written anew for each tile. */
  private readonly cutRange: [number, number] = [0, 0];
  /** The factor on the selection's error under a small pool (`fitSelection`); 1 in a large one. */
  private fit = 1;
  /** The pools' sizes; apply at setWorld. */
  pools: TerrainPools = GROUND_PROFILE.budgets.memory;
  private readonly slots = new TileCache<SlotEntry>(0, (e) => {
    this.planned?.release(e.tile);
    this.cut?.free.push(e.value.slot);
  });
  /**
   * New ground under the drawn tiles (`refreshGround`): the operators the stack held before it,
   * null while none is on its way. The tiles in view keep their old slots until each has its
   * new one in `fresh`, then all change places in one frame, so no seam opens between an old
   * tile and a new one.
   */
  private refreshFrom: number | null = null;
  private readonly fresh = new Map<string, { tile: TileKey; entry: SlotEntry }>();
  /** The shared grid's draws: the terrain, the canopy shell and the depth pre-pass. */
  private readonly cutIndexAttr = new BufferAttribute(cutIndex(), 1);
  private readonly cutPositionAttr = new BufferAttribute(new Float32Array(CUT_VERTICES * 3), 3);
  private readonly cutTerrain: Mesh;
  private readonly cutShell: Mesh;
  private readonly cutDepth: Mesh;
  /** The leaves with a tunnel mouth, and their pre-pass (WP-2.14a). */
  private readonly cutMouth: Mesh;
  private readonly cutMouthDepth: Mesh;
  /** The leaves drawn last frame, now and with the previous frame's morphs (the pop check). */
  private cutDrawn: CutLeaf[] = [];
  private cutDrawnPrevious: CutLeaf[] = [];

  constructor(
    readonly lighting = new PlanetLighting(),
    readonly climate = new ClimateTexture(),
  ) {
    this.water = new WaterShading(lighting);
    this.material = this.buildMaterial();
    this.mouthMaterial = this.buildMaterial(true);
    const grid = () => {
      const g = new InstancedBufferGeometry();
      g.setIndex(this.cutIndexAttr);
      g.setAttribute('position', this.cutPositionAttr);
      g.instanceCount = 0;
      return g;
    };
    const terrainGrid = grid();
    const mesh = (g: InstancedBufferGeometry, m: MeshBasicNodeMaterial) => {
      const x = new Mesh(g, m);
      x.frustumCulled = false;
      x.matrixAutoUpdate = false;
      x.visible = false;
      return x;
    };
    this.cutTerrain = mesh(terrainGrid, this.material);
    this.cutShell = mesh(grid(), this.shellMaterial);
    this.cutDepth = mesh(terrainGrid, this.depthMaterial);
    this.cutDepth.renderOrder = -1;
    const mouthGrid = grid();
    this.cutMouth = mesh(mouthGrid, this.mouthMaterial);
    this.cutMouthDepth = mesh(mouthGrid, this.mouthDepthMaterial);
    this.cutMouthDepth.renderOrder = -1;
  }

  /** Loads the tiles asked for while the world view stands still (the map's cities, P-065). */
  serveRequests(): void {
    this.loadBatch();
  }

  /**
   * Starts the next synthesis batch if none is running: the highest-priority requests for
   * pages and for CPU data together, one synthesis per tile whichever it is asked for.
   */
  private loadBatch(): void {
    const w = this.world;
    if (this.busy || !w) return;
    const flying = (t: TileKey) => this.inFlight.has(tileKeyString(t));
    const cpu = this.queue.takeRequests(BATCH, (t) => this.data.has(t) || flying(t));
    const paged = this.pool
      ? this.pageQueue.takeRequests(BATCH, (t) => this.pages.has(t) || flying(t))
      : [];
    const sampled = this.samplePool
      ? this.sampleQueue.takeRequests(BATCH, (t) => this.sampleTiles.has(t) || flying(t))
      : [];
    const wanted = new Map<
      string,
      { key: TileKey; priority: number; cpu: boolean; page: boolean; samples: boolean }
    >();
    for (const [list, kind] of [
      [cpu, 'cpu'],
      [paged, 'page'],
      [sampled, 'samples'],
    ] as const) {
      for (const r of list) {
        const k = tileKeyString(r.tile);
        const e = wanted.get(k) ?? {
          key: r.tile,
          priority: r.priority,
          cpu: false,
          page: false,
          samples: false,
        };
        e.priority = Math.max(e.priority, r.priority);
        e[kind] = true;
        wanted.set(k, e);
      }
    }
    // A tile wanted on the CPU that also lacks a page gets one in the same synthesis.
    for (const e of wanted.values())
      if (e.cpu && this.pool && !this.pages.has(e.key) && this.paged(e.key)) e.page = true;
    const batch = [...wanted.values()]
      .sort(
        (a, b) =>
          b.priority - a.priority ||
          a.key.level - b.key.level ||
          (tileKeyString(a.key) < tileKeyString(b.key) ? -1 : 1),
      )
      .slice(0, BATCH);
    // Over new land the plan's streams come first, a few milliseconds a frame: a tile that lacks
    // some waits and is asked for again.
    const until = performance.now() + this.streamBudget * (this.hurried ? HURRY : 1);
    const ready = batch.filter((e) => w.synth.prepare(e.key, until));
    const pool = this.pool;
    const samplePool = this.samplePool;
    const requests: TileRequest[] = [];
    for (const e of ready) {
      const page = e.page && pool ? (this.freePages.pop() ?? null) : null;
      const samples = e.samples && samplePool ? (this.freeSamples.pop() ?? null) : null;
      if (page === null && samples === null && !e.cpu) continue;
      requests.push({ key: e.key, page, cpu: e.cpu, samples });
    }
    if (requests.length === 0) return;
    this.busy = true;
    for (const r of requests) this.inFlight.add(tileKeyString(r.key));
    const release = () => {
      if (this.pool === pool)
        for (const r of requests) if (r.page !== null) this.freePages.push(r.page);
      if (this.samplePool === samplePool)
        for (const r of requests)
          if (r.samples !== null && r.samples !== undefined) this.freeSamples.push(r.samples);
    };
    const make = () => w.synth.synthesize(requests, pool, samplePool);
    // Until they are there the view keeps the coarser ground it has.
    (this.kernelsSoon?.then(() => (this.pool === pool ? make() : [])) ?? make())
      .then((results) => {
        // A world switched while generating: drop the stale batch.
        if (this.world !== w || this.pool !== pool || this.samplePool !== samplePool) return;
        results.forEach((r, i) => {
          const entry = requests[i]!.samples;
          if (entry !== null && entry !== undefined)
            this.sampleTiles.set(r.key, entry, SAMPLE_TILE_BYTES);
          const page = requests[i]!.page;
          if (r.data) {
            this.data.set(r.key, r.data, DATA_TILE_BYTES);
            this.stats.readBack++;
          } else {
            this.stats.pagedOnly++;
          }
          if (page !== null && r.summary) {
            this.pages.set(r.key, { page, summary: r.summary }, PAGE_BYTES);
            this.noteError(r.key, r.summary.error);
          }
          this.generated++;
        });
      }, release)
      .finally(() => {
        for (const r of requests) this.inFlight.delete(tileKeyString(r.key));
        this.busy = false;
      });
  }

  /** Records a tile's geometric error from its data (WP-2.13a), kept after its page or mesh goes. */
  private noteError(t: TileKey, error: number): void {
    if (this.errors.size > 50_000) this.errors.clear();
    this.errors.set(tileNumber(t), error);
  }

  /** A tile's geometric error from its data (m), if known: the selection's `NodeError`. */
  private nodeError(t: TileKey): number | null {
    const e = this.errors.get(tileNumber(t)) ?? null;
    // Under the terraces' flights, their rise (WP-2.64b): the steps drawn finely near the eye.
    const terraces = this.world?.edits?.terraceError(t) ?? 0;
    // Where a gully or a fan reaches it, what its vertices miss of them (WP-2.15a).
    const w = this.bandDrawn && t.level >= FINE_STAMPS.minLevel ? this.world : null;
    const data = w?.fineRelief?.stamps ? this.data.peekNumbered(dataNumberFor(t)) : undefined;
    const stamps = data ? w!.fineRelief!.stampError(data, t, vertexSpacing(t.level, w!.radius)) : 0;
    // Where a big form's wall stands, what its vertices miss of it (WP-2.155).
    const forms = this.world?.synth.bigForms?.error(t) ?? 0;
    const most = Math.max(terraces, stamps, forms);
    return most > 0 ? Math.max(e ?? 0, most) : e;
  }

  /**
   * New ground from the edits (`TerrainEdits.adoptSettlement`), under the level-6 tiles it
   * returned. Readers of the finest ground (`displaySurfaceAt`, the drawn ground) take it at
   * once; the tiles it reaches are built anew within the frames' build budget, each drawn as it
   * was until then. Tiles out of use are let go, and every other tile stays as it is.
   */
  refreshGround(tiles: readonly TileKey[]): void {
    const stack = this.world?.edits?.stack;
    if (!stack || tiles.length === 0) return;
    // Which tiles the edits reach is looked up again: a tile of the baked levels may have gone
    // from its page to the detail kernel.
    this.pagedCache.clear();
    const touched = new Set(tiles.map(tileKeyString));
    const under = (t: TileKey): boolean => {
      if (t.level < EDIT_MIN_LEVEL) return false;
      const up = t.level - STACK_INDEX_LEVEL;
      if (up < 0)
        return tiles.some((k) => k.face === t.face && k.x >> 1 === t.x && k.y >> 1 === t.y);
      return touched.has(tileKeyString(tileKey(t.face, STACK_INDEX_LEVEL, t.x >> up, t.y >> up)));
    };
    const count = stack.operatorCount;
    // The cut's slots: those of its tiles stay until their new ones are built, the others go.
    for (const [key, f] of this.fresh)
      if (under(f.tile) && stack.reachedSince(f.tile, f.entry.operators)) this.dropFresh(key);
    for (const { tile, value: slot } of [...this.slots.values()]) {
      if (!under(tile)) continue;
      if (!stack.reachedSince(tile, slot.operators)) slot.operators = count;
      else if (this.lodCut.node(tile)) {
        slot.stale = true;
        this.nearStill = 0;
        this.refreshFrom = Math.min(this.refreshFrom ?? Infinity, slot.operators);
      } else this.slots.delete(tile);
    }
    // The meshes of the view without the cut.
    for (const { tile, value: mesh } of [...this.meshes.values()]) {
      if (!under(tile) || !stack.reachedSince(tile, mesh.userData.operators as number)) continue;
      if (this.visible.has(mesh)) mesh.userData.stale = true;
      else this.meshes.delete(tile);
    }
  }

  /** Whether tiles are still drawn on the ground before the last `refreshGround`. */
  get refreshing(): boolean {
    return this.refreshFrom !== null;
  }

  private dropFresh(key: string): void {
    const f = this.fresh.get(key);
    if (!f) return;
    this.fresh.delete(key);
    this.planned?.release(f.tile);
    this.cut?.free.push(f.entry.slot);
  }

  private dropAllFresh(): void {
    for (const key of [...this.fresh.keys()]) this.dropFresh(key);
    this.refreshFrom = null;
  }

  /**
   * Builds the new slots of the cut's tiles that `refreshGround` left behind, and puts them in
   * place once every one of them has its own.
   */
  private refreshSlots(lease: BuildLease, c: CutState): void {
    if (this.refreshFrom === null) return;
    let left = 0;
    for (const { key, tile, value: slot } of [...this.slots.values()]) {
      if (!slot.stale) continue;
      if (!this.lodCut.node(tile)) {
        this.slots.delete(tile);
        continue;
      }
      if (this.fresh.has(key)) continue;
      left++;
      if (!this.canBuild(tile)) this.requestData(tile, 2 * this.lod.sseThreshold);
      else if (lease.next() && this.buildSlot(tile, c, true)) left--;
    }
    // A pool without room for both: what is ready goes in now, seams and all.
    if (left > 0 && c.free.length > 0) return;
    for (const { tile, entry } of this.fresh.values()) this.slots.set(tile, entry, SLOT_BYTES);
    this.fresh.clear();
    if (left === 0) this.refreshFrom = null;
  }

  /** Whether a tile not built yet waits for the drawn ones behind it (`refreshGround`). */
  private waitsForFresh(t: TileKey): boolean {
    const stack = this.world?.edits?.stack;
    return this.refreshFrom !== null && !!stack && stack.reachedSince(t, this.refreshFrom);
  }

  /** Whether tile t's mesh is built on the GPU from pages: levels ≤ 6 without edits, in the biome view. */
  private paged(t: TileKey): boolean {
    if (!this.kernel || this.mode !== 'biome' || t.level > MAX_BAKED_LEVEL) return false;
    return !this.edited(t);
  }

  /**
   * Whether any terrain edit reaches tile t (looked up once), or at the finest bake a big form,
   * whose walls the detail kernel draws (WP-2.155).
   */
  private edited(t: TileKey): boolean {
    if (t.level === MAX_BAKED_LEVEL && this.world?.synth.bigForms?.forTile(t)) return true;
    const edits = this.world?.edits;
    if (!edits) return false;
    const k = tileKeyString(t);
    let p = this.pagedCache.get(k);
    if (p === undefined) {
      if (this.pagedCache.size > 50_000) this.pagedCache.clear();
      p = edits.forTile(t) === null;
      this.pagedCache.set(k, p);
    }
    return !p;
  }

  /**
   * Whether tile t's slot is written by the detail kernel (WP-2.14b): the levels below the
   * finest bake and the tiles with edits, in the biome view, on the shared grid.
   */
  private detailed(t: TileKey): boolean {
    const waits = this.detailPending && this.detailWaits && t.level >= EDIT_MIN_LEVEL;
    if (!(this.detailKernel || waits) || !this.cut || this.mode !== 'biome') return false;
    // The probe `deep` (D-565): only the levels below the bake, as with ?align=0.
    if (this.detailProbes.includes('deep')) return t.level > MAX_BAKED_LEVEL;
    return t.level > MAX_BAKED_LEVEL || this.edited(t);
  }

  /**
   * What the detail kernel reads for tile t, if resident (marks it used): the data tile's
   * samples, its parent's page at levels 1 to 6, and the CPU's data where `readsData` says.
   */
  private detailSources(t: TileKey): {
    dataSlot: number;
    parentPage: number | null;
    data: TileData | null;
  } | null {
    const d = dataTileFor(t);
    const dataSlot = this.sampleTiles.get(d);
    if (dataSlot === undefined) return null;
    let parentPage: number | null = null;
    if (t.level > 0 && t.level <= MAX_BAKED_LEVEL) {
      const p = this.pages.get(parentTile(t)!);
      if (!p) return null;
      parentPage = p.page;
    }
    let data: TileData | null = null;
    if (this.readsData(t)) {
      data = this.data.get(d) ?? null;
      if (!data) return null;
    }
    return { dataSlot, parentPage, data };
  }

  /** Whether tile t's canopy shell is lowered at clearings (buildTileMesh's `lanes`). */
  private lanesFor(t: TileKey): boolean {
    const w = this.world;
    return !!w?.infra && vertexSpacing(t.level, w.radius) <= 50;
  }

  /**
   * Whether tile t's slot takes the CPU's data: for the clearings, and for the fine relief's
   * stamps, which are drawn from it (WP-2.15a).
   */
  private readsData(t: TileKey): boolean {
    const stamps = this.bandDrawn && t.level >= FINE_STAMPS.minLevel;
    return this.lanesFor(t) || (stamps && !!this.world?.fineRelief?.stamps);
  }

  /** The pages tile t's mesh is built from (its own, and its parent's), if resident (marks them used). */
  private pageSources(t: TileKey): { own: PageEntry; parent: PageEntry } | null {
    const own = this.pages.get(t);
    if (!own) return null;
    if (t.level === 0) return { own, parent: own };
    const parent = this.pages.get(parentTile(t)!);
    return parent ? { own, parent } : null;
  }

  /** Whether tile t's mesh can be built now (marks what it reads used). */
  private canBuild(t: TileKey): boolean {
    // A kernel still compiling builds nothing yet: the tile waits for it (`detailWaits`).
    if (this.detailed(t)) return this.detailKernel !== null && this.detailSources(t) !== null;
    return this.paged(t) ? this.pageSources(t) !== null : this.sources(t) !== null;
  }

  /**
   * The terrain material for the current world (its river tables are baked into storage
   * buffers), with its pre-pass; with `holes`, the ground of the tiles with a tunnel mouth,
   * whose fragments are discarded in the mouths (WP-2.14a), else the rest, and the canopy shell.
   */
  /**
   * The world's rivers, roads and lights as the materials read them. Under the same `tables` the
   * nodes stay from world to world, so calling this for the next one is all its materials need.
   */
  private shadings(radius: number) {
    const { tables, planned } = this;
    return {
      planned: planned
        ? new PlannedShading(planned, radius, this.riverStyle, this.roadEye, tables)
        : null,
      // One shading over the road tables with the paths' marks appended (WP-2.6): the
      // terrain's fragment stage has no storage-buffer pair to spare (eight is WebGPU's
      // limit and the terrain sits on it), so the marks ride the roads' two buffers —
      // the roads' and the openings' loops never reach them.
      roads: new RoadShading(
        this.pathAll ?? this.tunnels ?? this.exposed ?? this.roads,
        radius,
        this.roadStyle,
        this.exposed?.layout ?? null,
        tables,
      ),
      lights: new LightShading(this.lights, radius, tables),
    };
  }

  private buildMaterial(holes = false): MeshBasicNodeMaterial {
    const radius = this.world?.radius ?? 1e6;
    // What the shaders are written from, taken now: they are written later, when the world may be
    // another or, ahead of the first (`foresee`), none.
    const { planned: waterTables, cityGround } = this;
    const forms = !!this.world?.synth.bigForms;
    // What the materials read of a tile: per-mesh attributes, or the shared grid (WP-2.13c).
    // The snow's depth (WP-2.45, D-249): the drawn surface rises where snow lies near the
    // camera, in the position every pass shares (the ground, its pre-pass, the mouths and the
    // canopy shell over it); the ground under it, and all that stands on it, keeps its height.
    const furlongs = this.furlongs;
    const fieldSeed = this.land.fieldSeed as unknown as TslNode<'uint'>;
    const lift: SurfaceLift = (q) => {
      const snow = this.land.snowDepth({
        at: q.at,
        dir: q.dir,
        height: q.height,
        normal: q.normal,
        albedo: q.color,
        wrapped: q.wrapped,
        hollow: q.hollow,
        climate: this.climate.sample(q.dir),
        settled: this.habitability.sample(q.dir),
        roadGap: () => roads.gap(q.dir, q.roadStart, q.roadCount),
      });
      if (!furlongs) return snow;
      // The open field's ridges (WP-2.64a) as geometry on the finest level's dry vertices, which
      // the walker stands on (`finestLift`, facetSampler); the coarser levels morph them in.
      const ridge = float(0).toVar();
      If(
        q.level
          .equal(MAX_TILE_LEVEL)
          .and(q.raw.greaterThan(0.5))
          .and(q.height.lessThan(q.raw.add(0.01))),
        () => {
          ridge.assign(
            furlongs.node(q.dir.mul(radius) as typeof q.dir, q.wrapped, q.dir, fieldSeed, false)
              .height,
          );
        },
      );
      return snow.add(ridge) as typeof snow;
    };
    const inputsFor = (prefix: string, shell = false): TerrainInputs =>
      this.cut
        ? cutInputs(
            prefix,
            shell ? this.cut.shellBuffers : holes ? this.cut.mouthBuffers : this.cut.buffers,
            radius,
            lift,
            this.water.low,
            shell
              ? undefined
              : (code, unit, aridity) =>
                  this.land.rockPaint.rubble(
                    code,
                    unit,
                    aridity,
                    this.land.rockColor as unknown as TslNode<'vec3'>,
                  ),
            forms,
            this.tables,
            shell ? 'shell' : holes ? 'mouth' : 'ground',
          )
        : meshInputs(prefix, this.water.low);
    const inputs = inputsFor('vTerrain');
    // Unlit material: the color node computes radiance itself.
    // Every tile triangle and skirt faces out (buildTileIndex), so it can draw single-sided.
    const material = new MeshBasicNodeMaterial({ side: this.sideFor(holes) });
    material.name = 'ground';
    // Exaggeration and geomorphing in the vertex shader (see TileMeshData):
    // changing the exaggeration is a uniform update, not a rebuild.
    const exaggeration = this.exaggerationUniform;
    const up = inputs.up;
    // Packed per-vertex scalars: raw height, signed lake depth, coast distance, forest density.
    // The sea is drawn flat at 0 m and lakes flat at their level; the raw height and
    // lake depth still reach the fragment stage.
    const surfaceAttr = inputs.surface;
    const rawHeight = surfaceAttr.x;
    // Dry ground counts as 2 cm over the water at most. Where the level beside a river is no longer
    // known the attribute drops by tens of meters within a triangle, and banks stand 10 cm over the
    // water there: a shoreline as wide as that change drew specks of water along it.
    const lakeDepth = waterTables
      ? (max(surfaceAttr.y, float(-0.02)) as typeof surfaceAttr.y)
      : surfaceAttr.y;
    // Aerial perspective per vertex, handed to the fragment stage.
    const apInscatter = varyingProperty('vec3', 'vApInscatter');
    const apTransmittance = varyingProperty('vec3', 'vApTransmittance');
    // Each mesh's origin modulo the wave period (float64 on the CPU): fragments
    // evaluate periodic surface detail on small, precise coordinates.
    // Rivers from vector data: each mesh's range in the segment lists.
    const { planned: plannedRivers, roads, lights } = this.shadings(radius);
    const rivers = plannedRivers ?? new RiverShading(this.rivers, radius, this.riverStyle);
    const riverStart = inputs.riverStart;
    const riverCount = inputs.riverCount;
    if (!holes)
      this.shellMaterial = canopyShellMaterial({
        style: this.canopy,
        exaggeration,
        radius,
        reliefScale: this.land.reliefScale,
        lighting: this.lighting,
        climate: this.climate,
        land: this.land,
        roads,
        lights,
        city: cityGround,
        // The shell draws its own instances, the forested leaves in its range.
        inputs: inputsFor('vShell', true),
      });
    const roadStart = inputs.roadStart;
    const roadCount = inputs.roadCount;
    const pathStart = inputs.pathStart;
    // The paths' marks off (`footpaths`, WP-2.138): a tile's paths read as none.
    const pathCount = inputs.pathCount.mul(this.roadStyle.paths);
    const tunnelStart = inputs.tunnelStart;
    const tunnelCount = inputs.tunnelCount;
    const lightStart = inputs.lightStart;
    const lightCount = inputs.lightCount;
    material.positionNode = Fn(() => {
      const p = inputs.position(exaggeration);
      const relative = modelWorldMatrix.mul(vec4(p, 1)).xyz;
      const ap = this.lighting.atmosphere.aerialPerspective(relative, 10, true);
      apInscatter.assign(ap.inscatter);
      apTransmittance.assign(ap.transmittance);
      return p;
    })();
    // The pre-pass: the same surface, depth only, pushed PREPASS_PUSH of its distance
    // away from the camera so the shaded pass passes the depth test on it and nowhere behind.
    const depth = new MeshBasicNodeMaterial({ side: this.sideFor(holes) });
    depth.name = 'ground depth';
    depth.colorWrite = false;
    // Pushed back further where the triangle is seen edge-on (PREPASS_SLOPE): positive is away
    // from the camera, and three flips the sign for the reversed depth buffer.
    depth.polygonOffset = this.prepassSlope !== 0 || this.prepassUnits !== 0;
    depth.polygonOffsetFactor = this.prepassSlope;
    depth.polygonOffsetUnits = this.prepassUnits;
    // The same vertex code as the shaded pass (its position node, varyings and all), so a GPU's
    // compiler rounds both alike; then pushed away from the eye by a share of the distance and
    // by enough to cover the rounding of coordinates as large as the tile (near the camera a
    // vertex is meters from the eye but up to a kilometer from its tile's origin).
    const shadedPosition = material.positionNode as unknown as TslNode<'vec3'>;
    depth.positionNode = Fn(() => {
      const p = shadedPosition;
      const rel = modelWorldMatrix.mul(vec4(p, 1)).xyz;
      const d = max(length(rel), 1e-3);
      const push = d.mul(PREPASS_PUSH).add(length(p).mul(PREPASS_ROUNDING)).mul(this.prepassPush);
      return p.add(rel.div(d).mul(push));
    })();
    // The tunnels' mouths open in the pre-pass too, or its depth would close them.
    depth.colorNode = Fn(() => {
      if (holes) this.openMouths(roads, tunnelStart, tunnelCount, exaggeration);
      return vec4(0, 0, 0, 1);
    })();
    if (holes) this.mouthDepthMaterial = depth;
    else this.depthMaterial = depth;
    // Meshes carry no rotation or scale, so object space is world space.
    const radial = normalize(up);
    // The smooth normal (WP-2.42): the drawn surface's from the vertices, exaggerated as the
    // heights are (its gradient up − n / (n · up) scaled).
    const smoothNormal = exaggeratedNormal(inputs.normal, radial, exaggeration);
    const wrapped = inputs.wrapped;
    const L = this.lighting;
    material.colorNode = Fn(() => {
      // Derivatives first, in uniform control flow: the layers below branch
      // per fragment and must not take derivatives themselves.
      const footprint = length(fwidth(positionWorld)).toVar();
      // The pixel's smaller extent on the ground, for the snow's glints.
      const pixel = min(length(dFdx(positionWorld)), length(dFdy(positionWorld))).toVar();
      const heightWidth = max(fwidth(rawHeight), 1e-3).toVar();
      const lakeWidth = waterTables ? max(fwidth(lakeDepth), 1e-3).toVar() : null;
      // The painted ground's coordinates' derivatives (WP-2.43b), for its mipmaps.
      const positionDx = dFdx(positionWorld).toVar();
      const positionDy = dFdy(positionWorld).toVar();
      const heightDx = dFdx(rawHeight).toVar();
      const heightDy = dFdy(rawHeight).toVar();
      // The ground opens at the tunnels' portals (after the derivatives: a discard demotes the
      // fragment to a helper, which still takes them); only in the draw of the tiles with a
      // mouth, so the early depth test stays on for the rest (WP-2.14a).
      if (holes) this.openMouths(roads, tunnelStart, tunnelCount, exaggeration);
      const planet = L.planetPosition(positionWorld);
      // The climate filtered at full precision: the cover edges take its derivatives (WP-2.42c).
      const climateHere = this.climate.sampleFine(radial).toVar();
      // Smooth everywhere (WP-2.42c, D-230): every face takes the smooth normal, and every cover
      // is chosen per pixel.
      const normal = smoothNormal.toVar();
      // A big form's sharp rim is thinner than the mesh: a face toward the viewer has corners whose
      // normals lie down the far side, and would draw black toward the sun (WP-2.155). What a pixel
      // shows faces the viewer, so there its normal turns until it stands across the view.
      if (forms) {
        const view = normalize(positionWorld).toVar();
        const away = max(dot(normal, view), 0).mul(step(surfaceAttr.w, -1e-4));
        normal.assign(normalize(normal.sub(view.mul(away))));
      }
      // Sunlight, cloud shadow and sky light once for every layer shaded here.
      // Under the fine relief the smooth normal says which ground is turned from the sun: by the
      // face's, the objects' shadows would end at the facets' edges (WP-2.145).
      const at = L.at(positionWorld, normal, undefined, this.bandShade);
      const bed = inputs.color;
      // Rivers draw on land only: skip their loop out at sea.
      // Its height over the painted sea: at high tide the sea covers low ground too (`LowSea.flood`),
      // but not water that stands higher than it.
      const flood = inputs.flood
        .mul(
          select(
            lakeDepth.greaterThan(0),
            clamp(inputs.flood.sub(rawHeight.add(lakeDepth)).div(FLOOD.over), 0, 1),
            1,
          ),
        )
        .toVar();
      const overSea = rawHeight.sub(flood).toVar();
      const offshore = overSea.lessThan(heightWidth.negate());
      // The ground's rise per meter, from the smooth normal: the rivers' natural banks keep to
      // level ground (WP-2.135).
      const upness = max(dot(normal, radial), 0.05);
      const groundSteep = sqrt(max(float(1).sub(upness.mul(upness)), 0))
        .div(upness)
        .div(max(exaggeration, 1e-3));
      // The rise per meter of the triangle itself, whose edge a cliff has and the smooth normal not.
      const facetUp = max(abs(dot(normalize(cross(positionDx, positionDy)), radial)), 0.05).toVar();
      const facetRise = sqrt(max(float(1).sub(facetUp.mul(facetUp)), 0))
        .div(facetUp)
        .div(max(exaggeration, 1e-3))
        .toVar();
      // Where the level beside a stream ends, a pixel's neighbors may lie outside its triangle, and
      // from "no level" at one corner to a level under the ground at the next they read water, a
      // dotted line along every stream. Ground higher over the water than its own rise within the
      // pixel is dry, whatever they read.
      if (lakeWidth)
        lakeWidth.assign(
          select(
            surfaceAttr.y.lessThan(footprint.mul(facetRise).add(0.05).negate()),
            float(1e-3),
            lakeWidth,
          ),
        );
      const onLand = offshore.not().and(this.parts.rivers.greaterThan(0.5));
      // A planned river runs on under the sea at its mouth, where it keeps the surf away.
      const byRivers = rawHeight.greaterThan(-20).and(this.parts.rivers.greaterThan(0.5));
      // With a water plan the reaches say whose water the mesh holds, and what lies beside it.
      const reach =
        rivers instanceof PlannedShading
          ? rivers.sample({
              relative: positionWorld,
              planet,
              up: radial,
              start: riverStart,
              count: riverCount,
              footprint,
              gate: byRivers,
              spacing: inputs.riverSpacing,
              lake: lakeDepth,
              lakeWidth: lakeWidth!,
              shore: surfaceAttr.z,
              height: rawHeight,
              steep: facetRise,
            })
          : null;
      const riverCover = reach
        ? vec4(reach.cover, reach.physical, reach.white, reach.bank)
        : (rivers as RiverShading).coverage(
            planet,
            riverStart,
            riverCount,
            footprint,
            onLand,
            groundSteep,
          );
      const river = riverCover.x;
      const unpooled = step(lakeDepth, 0);
      const dry = step(0.5, rawHeight)
        .mul(step(0, overSea))
        .mul(reach ? max(unpooled, reach.channel) : unpooled)
        .mul(this.land.enabled)
        .toVar();
      const isDry = dry.greaterThan(0);
      // Towns and industry as built-up patches, and their night lights, in one
      // pass over the light list; dry land only.
      const distance = length(positionWorld).toVar();
      // Planned towns light themselves out to the prisms' range: their disk glows on the
      // ground only beyond it, so near the camera the ground stays dark.
      const city = cityGround;
      const planned = city
        ? {
            city,
            keep: smoothstep(10_000, 14_000, distance),
            near: float(1).sub(
              smoothstep(lights.groundRange.mul(0.8), lights.groundRange, distance),
            ),
            dusty: float(0).toVar(),
          }
        : null;
      const built = vec4(0).toVar();
      If(isDry.and(lightCount.greaterThan(0)).and(this.parts.lights.greaterThan(0.5)), () => {
        built.assign(
          lights.sample(
            planet,
            lightStart,
            lightCount,
            footprint,
            ruralSpeckle(planet, 2000),
            planned,
            this.parts.lightReach as unknown as TslNode<'float'>,
          ),
        );
      });
      const builtCover = clamp(built.x.add(built.y), 0, 1).mul(dry);
      // The facet's steepness: tan of its angle from level, at true scale.
      const facetSteep = sqrt(max(float(1).sub(dot(normal, radial).pow(2)), 0))
        .div(max(dot(normal, radial), 0.05))
        .div(max(exaggeration, 1e-3))
        .toVar();
      // Causeways' fill banks, faced in dressed stone (D-102), found with the roads.
      const causeway = {
        normal,
        up: radial,
        steep: facetSteep,
        face: float(0).toVar(),
        along: float(0).toVar(),
      };
      // The road whose edge is nearest, for the profile.
      const near = { id: int(-1).toVar(), gap: float(1e9).toVar() };
      const paved = roads
        .coverage(planet, roadStart, roadCount, footprint, isDry, causeway, near)
        .toVar();
      // The banks' exposure (WP-2.95b, D-589 (c)): the nearest road's bank, from its design,
      // at the edit's own resolution whatever the level drawn; before the surface, which reads
      // it.
      const exposure = roads.exposure(planet, near.id, rawHeight);
      // The surface's fields, from the land shading unless the benchmark skips it (a plain
      // green meadow then).
      const ground = {
        albedo: vec3(0.12, 0.2, 0.06).toVar(),
        snow: float(0).toVar(),
        snowy: float(0).toVar(),
        drift: vec3(0).toVar(),
        lip: vec3(0).toVar(),
        canopy: float(0).toVar(),
        rock: float(0).toVar(),
        dry: float(0).toVar(),
        layered: float(0).toVar(),
        farm: float(0).toVar(),
        crop: float(0).toVar(),
        heading: float(0).toVar(),
        detail: float(0).toVar(),
      };
      If(this.parts.surface.greaterThan(0.5), () => {
        const g = this.land.surface({
          albedo: inputs.color,
          slope: inputs.slope,
          height: rawHeight,
          up: radial,
          climate: climateHere,
          wrapped,
          forest: surfaceAttr.w,
          landform: inputs.landform,
          hollow: inputs.hollow,
          fan: inputs.fan,
          strata: inputs.strata,
          contact: inputs.contact,
          settled: this.habitability.sample(radial),
          fieldPoint: normalize(planet).mul(radius),
          distance,
          exposure,
          turfed: builtCover,
        });
        ground.albedo.assign(g.albedo);
        ground.snow.assign(g.snow);
        ground.snowy.assign(g.snowy);
        ground.drift.assign(g.drift);
        ground.lip.assign(g.lip);
        ground.canopy.assign(g.canopy);
        ground.rock.assign(g.rock);
        ground.dry.assign(g.dry);
        ground.layered.assign(g.layered);
        ground.farm.assign(g.farm);
        ground.crop.assign(g.crop);
        ground.heading.assign(g.heading);
        ground.detail.assign(g.detail);
      });
      // The open field's ridge-and-furrow (WP-2.64a): the furlong's analytic gradient tilts the
      // normal everywhere in its range (the vertex stage's lift moves the finest level's
      // vertices but not their normals), faded out where a pixel outgrows the ridges; each strip
      // a shade of its own.
      const furrows = vec3(0).toVar();
      if (furlongs)
        If(
          ground.farm
            .greaterThan(0.01)
            .and(distance.lessThan(FURLONG_TABLE.range))
            .and(this.parts.furlongs.greaterThan(0.5)),
          () => {
            const f = furlongs.node(
              normalize(planet).mul(radius) as typeof planet,
              wrapped,
              radial,
              fieldSeed,
              true,
            );
            const fade = smoothstep(FURLONG_SHADE.fade[0], FURLONG_SHADE.fade[1], footprint)
              .mul(ground.farm)
              .toVar();
            furrows.assign(f.gradient.mul(fade));
            const tone = f.strip
              .sub(0.5)
              .mul(2 * FURLONG_SHADE.tone)
              .mul(f.on)
              .mul(fade);
            ground.albedo.assign(ground.albedo.mul(tone.add(1)));
          },
        );
      const snow = ground.snow.toVar();
      const canopy = ground.canopy.toVar();
      // Drifts on snow and bare ice (WP-2.42b): the normal tilts over a gentle height field,
      // so a snowfield's sunlit and shaded sides differ; within DRIFT_RANGE.
      // The snow's lip (WP-2.45): its surface rising inward over its edge.
      const drifted = bumpNormal(
        normal,
        ground.drift
          .mul(smoothstep(DRIFT_RANGE, DRIFT_RANGE * 0.5, distance))
          .add(ground.lip)
          .add(furrows) as typeof normal,
      ).toVar();
      // Micro-facets on bare dry land near a low camera: water,
      // towns and the canopy keep the smooth normal, and roads draw over them.
      // Roads and pavement over dry land and rivers (a road over a river reads as a bridge).
      // Of the paths only the one whose edge is nearest is wanted, for its tread.
      const pathNear = roads.nearestPath(planet, pathStart, pathCount, footprint, isDry);
      // The road profile near the camera (WP-2.30, P-022): ruts, a median, a crown, the packed
      // track, worn and grass verges, potholes, puddles after rain and setts, on the road whose
      // edge is nearest; faded out by PROFILE_RANGE, beyond which roads are drawn as before.
      const prof = {
        on: float(0).toVar(),
        road: float(0).toVar(),
        grass: float(0).toVar(),
        median: float(0).toVar(),
        shade: float(1).toVar(),
        gradient: vec3(0).toVar(),
        water: float(0).toVar(),
      };
      If(
        this.roadStyle.profile
          .greaterThan(0)
          .and(isDry)
          .and(near.gap.lessThan(PROFILE_REACH))
          .and(distance.lessThan(PROFILE_RANGE[1])),
        () => {
          const o = roadProfile({
            ...roads.frame(positionWorld, radial, this.roadEye, near.id),
            up: radial,
            wrapped,
            footprint,
            distance,
            wetness: this.land.wetness,
          });
          prof.on.assign(
            float(1)
              .sub(smoothstep(PROFILE_RANGE[0], PROFILE_RANGE[1], distance))
              .mul(this.roadStyle.profile)
              .mul(this.roadStyle.enabled),
          );
          prof.road.assign(o.road);
          prof.grass.assign(o.grass);
          prof.median.assign(o.median);
          prof.shade.assign(o.shade);
          prof.gradient.assign(o.gradient);
          prof.water.assign(o.water);
        },
      );
      // A path as feet wear it into the ground (WP-2.124a): its tread, the bank over it and what is
      // spilt below, as far as the paths are drawn; on a road there is none, though a trail runs
      // along it.
      const worn = {
        tread: float(0).toVar(),
        bank: float(0).toVar(),
        spill: float(0).toVar(),
        shade: float(1).toVar(),
        goat: float(0).toVar(),
        normal: vec3(normal).toVar(),
        grass: float(0).toVar(),
        paving: float(0).toVar(),
      };
      If(
        isDry
          .and(pathNear.gap.lessThan(footprint.mul(0.5).add(TREAD_REACH)))
          .and(footprint.lessThan(PATH_FADE[1])),
        () => {
          const frame = roads.pathFrame(positionWorld, radial, this.roadEye, pathNear.id);
          worn.goat.assign(step(3.5, frame.code));
          const fade = float(1)
            .sub(smoothstep(PATH_FADE[0], PATH_FADE[1], footprint))
            .mul(this.roadStyle.enabled);
          const put = (t: TreadOutput) => {
            worn.tread.assign(t.tread.mul(fade));
            worn.bank.assign(t.bank.mul(fade));
            worn.spill.assign(t.spill.mul(fade));
            worn.shade.assign(t.shade);
            worn.normal.assign(t.normal);
            worn.grass.assign(t.grass.mul(fade));
            worn.paving.assign(t.paving);
          };
          const at = { ...frame, up: radial, normal, wrapped, footprint };
          // Wheels wear two ruts (WP-2.191a), feet and hooves one line; an old road is what is left of
          // its bed (WP-3.8b), a goat path's code with a track's step.
          If(frame.track.greaterThan(0.5), () => {
            If(worn.goat.greaterThan(0.5), () => put(oldRoad({ ...at, canopy }))).Else(() =>
              put(cartTrack({ ...at, canopy })),
            );
          }).Else(() => put(pathTread({ ...at, goat: worn.goat })));
        },
      );
      const faced = causeway.face.mul(float(1).sub(snow)).mul(float(1).sub(canopy)).toVar();
      const roadTemp = climateHere.x.toVar();
      const roadMoist = climateHere.z.toVar();
      const coldSoil = smoothstep(6, -2, roadTemp);
      const aridSoil = smoothstep(0.35, 0.15, roadMoist).mul(float(1).sub(coldSoil));
      const redSoil = max(
        ground.dry.mul(0.85),
        smoothstep(17, 24, roadTemp).mul(smoothstep(0.55, 0.75, roadMoist)),
      );
      const soil = mix(
        mix(
          mix(vec3(0.254, 0.175, 0.098), vec3(0.209, 0.178, 0.138), coldSoil),
          vec3(0.552, 0.356, 0.141),
          aridSoil,
        ),
        vec3(0.371, 0.098, 0.042),
        redSoil,
      );
      // The urban ground in place of the biome under towns, and what a planned town's ground is
      // made of near the camera (WP-2.44, D-246): its streets of beaten earth in the soil's color,
      // and the shares the paint's dirt and grass wear.
      const urban = vec4(0).toVar();
      const town = {
        soil: float(0).toVar(),
        dirt: float(0).toVar(),
        grass: float(0).toVar(),
        street: vec4(NO_STREET, 0, 0, 0).toVar(),
        away: vec3(0).toVar(),
        bare: vec3(0).toVar(),
        own: float(0).toVar(),
        open: float(0).toVar(),
      };
      // An earthen settlement's dust goes as far as its plan, past the built-up disc.
      const townCover = planned ? max(builtCover, planned.dusty.mul(dry)) : builtCover;
      If(townCover.greaterThan(0), () => {
        urban.assign(
          lights.urbanGround(
            planet,
            lightStart,
            lightCount,
            footprint,
            distance,
            cityGround,
            town as unknown as TownSurface,
          ),
        );
      });
      const urbanShare = townCover.mul(urban.w).toVar();
      const townPaint = clamp(town.dirt.add(town.grass), 0, 1).toVar();
      // Through a settlement's own ground no grass stands between a road's ruts: too many tread there.
      const troddenMedian = prof.median.mul(clamp(urbanShare.mul(townPaint).mul(8), 0, 1)).toVar();
      prof.road.assign(max(prof.road, troddenMedian));
      prof.grass.assign(max(prof.grass.sub(troddenMedian), 0));
      // The painted ground near the camera (WP-2.43b): its two strongest materials by cover
      // modulate the albedo and tilt the normal, on dry land, towns' own ground of earth and grass and their lanes, outside faced banks.
      const roadShare = mix(paved.x, prof.road, prof.on).mul(dry).toVar();
      const paint = this.paint.sample({
        relative: positionWorld,
        dx: positionDx,
        dy: positionDy,
        height: rawHeight,
        heightDx,
        heightDy,
        normal: drifted,
        up: radial,
        distance,
        pixel,
        pixelMax: max(length(positionDx), length(positionDy)),
        // Towns' squares and paving keep their flags; their earth, grass and lanes are painted.
        mask: dry
          .mul(float(1).sub(river))
          .mul(max(float(1).sub(urbanShare.mul(float(1).sub(townPaint))), roadShare))
          .mul(float(1).sub(faced)),
        cover: {
          snow,
          snowy: ground.snowy,
          rock: ground.rock,
          dry: ground.layered,
          strata: inputs.strata,
          canopy,
          // No crop's rows run over a cart track.
          farm: ground.farm.mul(float(1).sub(worn.grass)),
          crop: ground.crop,
          // Rubble is no grass whatever grew there.
          base: mix(inputs.color, vec3(0.2), inputs.fan),
          aridity: inputs.landform.x,
          shore: surfaceAttr.z,
          height: rawHeight,
          road: roadShare,
          verge: max(
            prof.grass.mul(prof.on),
            reach ? worn.grass.mul(float(1).sub(clamp(reach.sediment, 0, 1))) : worn.grass,
          ).mul(dry),
          detail: ground.detail,
          town: urbanShare.mul(townPaint),
          townGrass: town.grass.div(max(town.dirt.add(town.grass), 1e-4)),
        },
        heading: ground.heading,
      });
      drifted.assign(bumpNormal(drifted, paint.gradient));
      // An earthen settlement's streets, trodden (WP-2.225).
      const troddenTone = vec3(1).toVar();
      If(
        min(town.street.x, float(1).sub(town.street.w))
          .lessThan(0.8)
          .and(isDry)
          .and(distance.lessThan(TRODDEN.range[1])),
        () => {
          const t = troddenEarth({
            wrapped,
            footprint,
            distance,
            edge: town.street.x,
            middle: town.street.y,
            through: town.street.z,
            square: town.street.w,
            away: town.away,
          });
          troddenTone.assign(t.tone);
          drifted.assign(bumpNormal(drifted, t.gradient));
        },
      );
      const micro = this.micro.evaluate({
        wrapped,
        normal: drifted,
        footprint,
        distance,
        // Pavement draws over the ground: no micro-facets under it.
        mask: dry
          .mul(float(1).sub(river))
          .mul(float(1).sub(builtCover))
          .mul(float(1).sub(canopy))
          .mul(float(1).sub(faced))
          .mul(step(paved.x, 0.99)),
        rock: ground.rock,
        dry: ground.dry,
        snow,
        farm: ground.farm,
        crop: ground.crop,
        heading: ground.heading,
      });
      const stone = this.land.wet(masonry(rawHeight, causeway.along, footprint));
      // The profile's grass (the median, the grass verge): the open ground's own where it is
      // grass already, pasture in place of fields and the forest's floor, under the snow.
      const grassAlbedo = mix(
        ground.albedo,
        this.land.pasture,
        max(ground.farm, canopy).mul(float(1).sub(snow)),
      );
      const natural = mix(
        ground.albedo.mul(micro.shade),
        grassAlbedo,
        max(max(prof.grass.mul(prof.on), worn.grass), town.open),
      );
      const urbanAlbedo = mix(urban.xyz, soil, town.soil).mul(troddenTone);
      const openAlbedo = mix(mix(natural, urbanAlbedo, urbanShare).mul(paint.albedo), stone, faced);
      // Sand and gravel beside planned water, under the snow; the paint's grain stays on them.
      const landAlbedo = reach
        ? mix(
            openAlbedo,
            this.land.wet(reach.sedimentColor.mul(paint.albedo) as unknown as typeof normal),
            reach.sediment.mul(float(1).sub(snow)).mul(float(1).sub(urbanShare)).mul(dry),
          )
        : openAlbedo;
      // Falls: river water on steep facets is white water.
      // Standing water (a lake or the sea) takes no falls or white water: rivers run on
      // through lakes to their outlets, and their reaches there carry the inflow's
      // gradient, which drew churning foam on lakes.
      const pooled = clamp(lakeDepth.div(0.5), 0, 1);
      const standing = max(
        reach ? pooled.mul(float(1).sub(reach.channel)) : pooled,
        clamp(overSea.negate().div(0.5), 0, 1),
      );
      const running = float(1).sub(standing).toVar();
      const steepWater = smoothstep(0.3, 0.75, facetSteep);
      const falls = river
        .mul(
          reach
            ? max(
                steepWater,
                smoothstep(FACE[0], FACE[1], facetRise).mul(smoothstep(0.3, 0.6, reach.broken)),
              )
            : steepWater,
        )
        .mul(this.land.enabled)
        .mul(running)
        .toVar();
      // Falling water is full of air and lets the light through: it takes most of its light from
      // above, or a fall with the sun behind it is as dark as the cliff.
      const foamNormal = reach
        ? (normalize(mix(normal, radial, falls.mul(0.75))) as typeof normal)
        : normal;
      const foam = L.shadeDiffuse(vec3(0.82, 0.86, 0.88), foamNormal, positionWorld, at);
      // The painted ramp's class per pixel (WP-2.51, P-037's table): the ground's, the rock's
      // where rock shows and the snow's under snow, blended by their shares.
      const rockShare = clamp(ground.rock, 0, 1).mul(float(1).sub(snow));
      const snowShare = clamp(snow, 0, 1);
      const byCover = (k: 'wrap' | 'soft' | 'shadow') =>
        float(RAMP.ground[k])
          .add(rockShare.mul(RAMP.rock[k] - RAMP.ground[k]))
          .add(snowShare.mul(RAMP.snow[k] - RAMP.ground[k]));
      // The snow class's two-tone (T-003): its blue-violet shadow tint over the ground's,
      // and its sun-facing faces' rose-gold lean on a stronger share of the sun's own light,
      // all in by the snow's share.
      const landRamp = {
        wrap: byCover('wrap'),
        soft: byCover('soft'),
        shadow: byCover('shadow'),
        tint: mix(L.shadowTint, vec3(...RAMP.snow.tint!), snowShare),
        sunTint: mix(vec3(1), vec3(...RAMP.snow.sunTint!), snowShare),
        sunGain: mix(float(1), float(RAMP.snow.sunGain!), snowShare),
      };
      // At low tide the painted sea lies lower (`LowSea`), and the ground it leaves is wet sand,
      // farther down more and more mud, with the sky in its pools.
      const ebb = this.water.low.ebb(distance).toVar();
      const shoreAlbedo = vec3(landAlbedo).toVar();
      const shoreSky = vec3(0).toVar();
      If(ebb.greaterThan(0).and(rawHeight.lessThan(FLAT.dry[0])), () => {
        const wet = smoothstep(FLAT.dry[0], FLAT.dry[1], rawHeight).toVar();
        // Every patch of tone fades out where a pixel is too wide to show it.
        const patch = (cell: number) =>
          periodicValueNoise(wrapped, cell).mul(
            float(1).sub(smoothstep(cell / 6, cell / 2, footprint)),
          );
        const broad = patch(32).toVar();
        const tone = patch(8).mul(0.6).add(broad.mul(0.4)).toVar();
        const muddy = clamp(
          smoothstep(FLAT.muddy[0], FLAT.muddy[1], rawHeight).add(broad.mul(0.35)),
          0,
          0.85,
        );
        const pools = smoothstep(0.1, 0.55, broad.add(tone.mul(0.4)))
          .mul(0.6)
          .add(0.12)
          .toVar();
        const flat = mix(vec3(...SEDIMENT.sand).mul(FLAT.wetSand), vec3(...FLAT.mud), muddy)
          .mul(tone.mul(0.16).add(1))
          .mul(float(1).sub(pools.mul(0.35)));
        shoreAlbedo.assign(mix(shoreAlbedo, flat, wet));
        const v = normalize(positionWorld).negate();
        const fresnel = float(0.02).add(
          float(0.98).mul(pow(clamp(float(1).sub(dot(radial, v)), 0, 1), 5)),
        );
        shoreSky.assign(
          this.water
            .mirroredSky(radial, v, radial, at)
            .mul(fresnel)
            .mul(pools)
            .mul(wet)
            .mul(clamp(rawHeight.add(ebb).div(heightWidth), 0, 1))
            .mul(float(1).sub(clamp(max(river, lakeDepth.div(0.1)), 0, 1))),
        );
      });
      // What high tide covers shows through it as wet ground, not in a meadow's green.
      const flooded = smoothstep(FLOOD.ground[0], FLOOD.ground[1], rawHeight)
        .mul(clamp(flood.div(FLOOD.surf), 0, 1))
        .mul(FLOOD.wet);
      const surfaceWater = this.water.shade({
        albedo: shoreAlbedo as unknown as typeof normal,
        bed: mix(bed, vec3(...SEDIMENT.sand).mul(FLAT.wetSand), flooded) as typeof bed,
        temperature: this.land.surfaceTemperature(climateHere, rawHeight, radial),
        normal: micro.normal,
        height: overSea.add(ebb) as typeof rawHeight,
        elevation: length(planet).sub(radius).div(max(exaggeration, 1e-3)),
        lake: lakeDepth,
        ...(lakeWidth && { lakeWidth }),
        river,
        riverReflect: riverCover.y,
        ...(reach
          ? {
              riverBroken: reach.broken,
              channel: reach.channel,
              riverDepth: reach.depth,
              riverBed: reach.sedimentColor as unknown as typeof normal,
              silt: reach.silt,
              sheltered: reach.within,
            }
          : {}),
        shore: mix(
          surfaceAttr.z,
          overSea.negate().div(FLOOD.slope),
          smoothstep(0, FLOOD.surf, flood),
        ) as typeof rawHeight,
        up: radial,
        relative: positionWorld,
        wavePosition: wrapped,
        planet,
        light: at,
        ramp: landRamp,
      });
      // Habitability peaks near 0.6 and is under 0.1 on half the land: 0.4 and up count as fully settled.
      const hab = clamp(this.habitability.sample(radial).div(0.4), 0, 1).toVar();
      // Road surfaces (docs/visual-style.md, linear): the soil the road crosses, from the
      // climate (Niklas, 2026-11-30: red or yellow clay and dust, cobbles, dirt): brown earth
      // #8A7458, gray-brown #7E7568 in the cold, ochre dust #C4A26A in dry land, red clay
      // #A4583A on red rock and in the hot, wet tropics. Dirt roads are the soil, gravel a
      // paler mix of soil and stone #B4AA96, cobbles near towns stone #958B7C.
      const setts = vec3(0.292, 0.258, 0.202);
      const gravel = mix(soil, vec3(0.456, 0.402, 0.305), 0.5);
      // On an earthen settlement's ground the road wears that dust, and fades out of it.
      const dirt = planned
        ? mix(mix(soil, urban.xyz, planned.dusty.mul(town.dirt).mul(0.8)), town.bare, town.own)
        : soil;
      // Its roads are earth to their very edge, where the profile is wider than the record's code.
      const surfaceCode = planned ? max(paved.w, planned.dusty.mul(2)) : paved.w;
      const roadSurface = mix(
        mix(setts, gravel, step(0.5, surfaceCode)),
        dirt,
        step(1.5, surfaceCode),
      );
      const concrete = vec3(0.4, 0.39, 0.36);
      const concreteShare = clamp(paved.y.div(max(paved.x, 1e-4)), 0, 1);
      // Paint on the concrete: white, and yellow where negative (no record paints today).
      const paintWhite = vec3(0.8, 0.79, 0.74);
      const paintYellow = vec3(0.7, 0.45, 0.06);
      const painted = mix(
        mix(concrete, paintWhite, clamp(built.w, 0, 1)),
        paintYellow,
        clamp(built.w.negate(), 0, 1),
      );
      // Rain darkens the pavement as it does the ground; the profile shades the road's own
      // surface and tilts its normal (ruts, crown, potholes, setts).
      // Dirt and gravel take the painted dirt; setts keep their own pattern.
      const roadPaint = step(0.5, surfaceCode).toVar();
      const profiled = roadSurface
        .mul(mix(float(1), prof.shade, prof.on))
        .mul(mix(vec3(1), paint.albedo, roadPaint));
      const roadAlbedo = this.land.wet(
        mix(profiled, painted, concreteShare) as unknown as typeof normal,
      );
      const roadNormal = bumpNormal(
        normalize(normal.sub(prof.gradient.mul(prof.on))),
        paint.gradient.mul(roadPaint) as typeof normal,
      );
      const roadRadiance = L.shadeDiffuse(roadAlbedo, roadNormal, positionWorld, at).toVar();
      // The paths' paint (WP-2.6, P-016; WP-2.124a): worn earth where a path crosses soil, trodden
      // bare; on rock and scree the rock's own color under the dust of feet, paler than dark rock and
      // darker than pale; in snow the snow, packed. The bank shows the ground freshly cut, the spill is loose.
      const wornSoil = soil.mul(mix(float(PATH_PAINT.footpath), float(PATH_PAINT.goat), worn.goat));
      const pale = smoothstep(...PATH_PAINT.pale, ground.albedo.y);
      const wornRock = min(
        mix(ground.albedo, PATH_PAINT_DUST, PATH_PAINT.dust).mul(
          mix(float(PATH_PAINT.rock), float(PATH_PAINT.paleRock), pale),
        ),
        ground.albedo.mul(PATH_PAINT.most),
      );
      // Bare soil, such as gravel, is trodden as rock is: in its own color no path would show on it.
      const bareSoil = float(1).sub(
        smoothstep(PATH_PAINT.bare[0], PATH_PAINT.bare[1], length(soil.sub(ground.albedo))),
      );
      // So are pale stones and gravel without color, as beside a river: on them red clay would glare.
      const { x: red, y: green, z: blue } = ground.albedo;
      const strongest = max(max(red, green), max(blue, 1e-3));
      const gray = strongest.sub(min(red, min(green, blue))).div(strongest);
      const pebbles = pale.mul(float(1).sub(smoothstep(...PATH_PAINT.gray, gray)));
      const onRock = max(clamp(ground.rock, 0, 1), max(bareSoil, pebbles)).toVar();
      // On a river's sand and gravel feet and wheels meet no soil: its own color, packed darker.
      const inland = mix(
        mix(wornSoil, wornRock, onRock),
        ground.albedo.mul(PATH_PAINT.gravel),
        pebbles,
      );
      const worked = reach
        ? mix(inland, reach.sedimentColor.mul(PATH_PAINT.gravel), clamp(reach.sediment, 0, 1))
        : inland;
      const beaten = mix(worked, PATH_PAINT_PAVING, worn.paving);
      const trodden = mix(beaten, ground.albedo.mul(PATH_PAINT.snow), clamp(snow, 0, 1))
        .mul(worn.shade)
        .toVar();
      const pathShare = clamp(worn.tread.add(worn.bank).add(worn.spill), 0, 1).toVar();
      const pathAlbedo = this.land.wet(
        mix(
          trodden,
          mix(ground.albedo, trodden, 0.35).mul(PATH_PAINT.bank),
          worn.bank.div(max(worn.bank.add(worn.tread), 1e-4)),
        ).mul(paint.albedo) as unknown as typeof normal,
      );
      // The tread's light is held within its shares by turning its normal back toward the ground's.
      const relief = paint.gradient.mul(0.6) as typeof normal;
      const bankShare = worn.bank.div(max(worn.bank.add(worn.tread), 1e-4));
      const [least, most] = [0, 1].map((k) =>
        mix(
          mix(float(PATH_LIGHT.tread[k]!), float(PATH_LIGHT.pale[k]!), pale.mul(onRock)),
          float(PATH_LIGHT.bank[k]!),
          bankShare,
        ),
      );
      const sunBeside = max(dot(normal, L.sunDirection), 0).toVar();
      const sunny = max(dot(worn.normal, L.sunDirection), 0).toVar();
      const held = clamp(sunny, sunBeside.mul(least!), sunBeside.mul(most!));
      const turned = select(
        abs(sunny.sub(sunBeside)).lessThan(1e-3),
        float(1),
        clamp(held.sub(sunBeside).div(sunny.sub(sunBeside)), 0, 1),
      );
      const pathNormal = bumpNormal(
        normalize(mix(normal, worn.normal, turned)) as typeof normal,
        relief,
      );
      const pathRadiance = vec3(0).toVar();
      If(pathShare.greaterThan(0), () => {
        pathRadiance.assign(L.shadeDiffuse(pathAlbedo, pathNormal, positionWorld, at));
      });
      // Puddles after rain: wet mud under a mirror of the sky, with the sun's glint.
      If(prof.water.mul(prof.on).greaterThan(0), () => {
        const v = normalize(positionWorld).negate();
        const nDotV = max(dot(radial, v), 1e-3);
        const fresnel = float(0.02).add(float(0.98).mul(pow(float(1).sub(nDotV), 5)));
        const mud = L.shadeDiffuse(roadAlbedo.mul(0.45), radial, positionWorld, at);
        const sky = this.water.mirroredSky(radial, v, radial, at);
        const h = normalize(v.add(L.sunDirection));
        const nDotL = max(dot(radial, L.sunDirection), 0);
        const nDotH = max(dot(radial, h), 0);
        const alpha2 = float(PUDDLE_ROUGHNESS * PUDDLE_ROUGHNESS);
        const dd = nDotH.mul(nDotH).mul(alpha2.sub(1)).add(1);
        const ggx = alpha2.div(dd.mul(dd).mul(Math.PI));
        const glint = at.sunlight.mul(ggx.mul(fresnel).mul(nDotL).div(nDotV.mul(4)).mul(Math.PI));
        const puddle = mud.mul(float(1).sub(fresnel)).add(sky.mul(fresnel)).add(glint);
        roadRadiance.assign(mix(roadRadiance, puddle, prof.water.mul(prof.on)));
      });
      // The dark, wet bank (Part I), then falls and the white water of fast reaches.
      const banked = mix(surfaceWater, surfaceWater.mul(0.72), riverCover.w.mul(dry));
      // White water churns: periodic noise on the wrapped coordinates, its third axis
      // running with time, so foam boils in place rather than tiling with the segments.
      const churnAt = wrapped.add(vec3(0, 0, time.mul(1.6)));
      const churn = periodicValueNoise(churnAt, 8)
        .mul(0.6)
        .add(periodicValueNoise(churnAt, 4).mul(0.4))
        .mul(0.5)
        .add(0.5);
      const white = clamp(riverCover.z.mul(churn.mul(2.2).sub(0.5)), 0, 1)
        .mul(this.land.enabled)
        .mul(running);
      const surface = mix(banked, foam, max(falls, white));
      // The road's share: the profile's near the camera, the plain coverage beyond. The
      // paths' share goes under the roads' and stops at the water (WP-2.135): trodden earth
      // is not drawn over a stream or a lake — a ford's stones mark the way across.
      // Within an earthen settlement its own street is the road.
      const roadPlain = mix(paved.x, prof.road, prof.on);
      const roadCover = planned
        ? roadPlain.mul(float(1).sub(planned.dusty.mul(town.dirt)))
        : roadPlain;
      const pathCover = pathShare.mul(smoothstep(-0.3, 0, near.gap));
      const wade = clamp(max(river, standing), 0, 1);
      const withPaths = mix(surface, pathRadiance, pathCover.mul(float(1).sub(wade)));
      const withRoads = mix(withPaths, roadRadiance, roadCover.mul(dry));
      // The dark shoulders along wide concrete: yards read from the air.
      const shoulderRadiance = L.shadeDiffuse(
        this.land.wet(vec3(0.045, 0.042, 0.038) as unknown as typeof normal),
        normal,
        positionWorld,
        at,
      );
      const withShoulders = mix(withRoads, shoulderRadiance, paved.z.mul(dry));
      // Settlement lights on the night side (sodium orange), plus a glow along paved roads.
      // By day, at sea and with lights off, none of it runs.
      const night = nightFactor(radial, L.sunDirection);
      const glow = float(0).toVar();
      If(night.mul(dry).mul(this.roadStyle.lights).greaterThan(0), () => {
        // Rural glow: habitability² broken into village-sized speckles, faded out
        // where pixels are much larger than the speckles so orbit views keep a mean.
        // Two scales: village dots (2.5 km) inside clusters of settled land (30 km);
        // where pixels outgrow the dots, their mean takes over within the clusters.
        const dots = clamp(ruralSpeckle(planet).sub(0.5).mul(3), 0, 1);
        const clusters = clamp(ruralSpeckle(planet, 30_000).sub(0.45).mul(3), 0, 1);
        const resolved = clamp(footprint.div(1500), 0, 1);
        const villages = mix(dots, float(0.15), resolved).mul(clusters);
        // The speckles stand for the countryside's lights as seen from orbit, where a pixel
        // holds many villages. The world view (20 km and below) draws the settlements'
        // own lights only: there the speckles lit kilometer-wide patches of open ground with
        // no town in them.
        const altitude = length(L.eye).sub(radius);
        const rural = pow(hab, 1.5)
          .mul(villages)
          .mul(0.9)
          .mul(smoothstep(50_000, 200_000, altitude));
        // Up close a settlement's lights are its buildings' and lamps' own: the points on the
        // ground stand for them from afar, and from the ground at dusk they showed as glowing
        // disks in the open grass (Niklas, 2026-11-30). They come in from LIGHTS_NEAR.
        const near = smoothstep(LIGHTS_NEAR[0], LIGHTS_NEAR[1], distance);
        glow.assign(
          built.z
            .mul(near)
            .add(rural)
            .add(paved.x.mul(0.12))
            .mul(night)
            .mul(dry)
            .mul(this.roadStyle.lights)
            .mul(0.12),
        );
      });
      // Wet pavement and level ground reflect a little sky, and sunlit snow sparkles
      // both ride on the facet's shading.
      const view = normalize(positionWorld).negate().toVar();
      const bare = dry.mul(float(1).sub(paved.x)).mul(float(1).sub(builtCover));
      const level = smoothstep(0.96, 0.995, dot(normal, radial))
        .mul(float(1).sub(snow))
        .mul(float(1).sub(canopy));
      const sheen = this.land
        .wetSheen(normal, view, at.sky, max(paved.x, level))
        .mul(dry.mul(float(1).sub(river)));
      // Points of light (sparkle, glints) only in full sun: see SparkleInputs.fullSun. Out of
      // the objects' shadows too (WP-2.78): `terrainLit` holds both.
      const fullSun = L.terrainShadow ? smoothstep(GLINT_FULL_SUN, 1, at.terrainLit) : float(1);
      const sparkle = this.land.snowSparkle({
        snow: snow.mul(bare).mul(float(1).sub(river)),
        wrapped,
        footprint: pixel,
        distance,
        normal: drifted,
        view,
        up: radial,
        sun: L.sunDirection,
        sunlight: at.sunlight,
        fullSun,
      });
      // Single micro-facets flash toward the sun on wet ground and smooth rock:
      // rock polished by ice where the land was glaciated.
      const polish = ground.rock.mul(inputs.landform.y);
      const glints = at.sunlight
        .mul(fullSun)
        .mul(
          this.micro
            .glints(
              micro,
              normal,
              view,
              L.sunDirection,
              this.land.wetness.mul(float(1).sub(snow)),
              polish,
            )
            .mul(float(1).sub(paved.x)),
        );
      // Sheen, sparkle and glints, unless the benchmark skips them.
      const shine = vec3(0).toVar();
      If(this.parts.shine.greaterThan(0.5), () => {
        shine.assign(sheen.add(sparkle).add(glints));
      });
      const lit = withShoulders
        .add(vec3(1, 0.7, 0.38).mul(glow))
        .add(shine)
        .add(shoreSky)
        .toVar();
      If(this.debugCover.greaterThan(0.5), () => {
        const covers = vec3(ground.rock, snow, max(ground.snowy.sub(snow), 0));
        lit.assign(
          select(
            this.debugCover.greaterThan(1.5),
            inputs.color,
            max(covers, inputs.color.mul(0.35)),
          ),
        );
      });
      // A mouth tile's back faces, seen only through its openings' edges (WP-2.97a, D-637): the
      // dark earth of a cut, not the sky behind the hill.
      if (holes && this.mouthBacks)
        lit.assign(
          select(frontFacing, lit, vec3(...MOUTH_BACK).mul(at.sky.add(at.sunlight.mul(0.35)))),
        );
      return L.applyAerial(lit, apInscatter, apTransmittance);
    })();
    return material;
  }

  /**
   * Discards a fragment inside a tunnel's mouth (`RoadShading.tunnelHole`), where the mesh
   * has mouths in its list and the terrain is drawn at true scale (the bores are hidden
   * while it is exaggerated).
   */
  private openMouths(
    roads: RoadShading,
    start: TslNode<'float'>,
    count: TslNode<'float'>,
    exaggeration: TslNode<'float'>,
  ): void {
    if (!this.mouthHoles) return;
    If(count.greaterThan(0).and(exaggeration.lessThan(1.001)), () => {
      const planet = this.lighting.planetPosition(positionWorld);
      If(roads.openingHole(planet, start, count).greaterThan(0.5), () => {
        Discard();
      });
    });
  }

  /**
   * The plugs whose interiors `source` draws now (a layer's name: the tunnels, the sites), for the
   * rule that an opening opens only while it is plugged (D-110). Read at the next update.
   */
  setPlugged(source: string, plugs: ReadonlySet<number>): void {
    this.plugged.set(source, plugs);
  }

  /**
   * The plugs of the bores the camera stands in (the tunnels' layer, each frame): their
   * openings into the hill open whatever the drawn ground's error (D-424).
   */
  setInside(plugs: ReadonlySet<number>): void {
    this.insidePlugs = plugs;
  }

  /** Whether plug `plug`'s openings into the hill were open at the last update. */
  plugOpen(plug: number): boolean {
    return this.openPlugs.has(plug);
  }

  /**
   * The drawn surface's error (m) at a direction among `drawn` (by tile key): the leaf holding
   * it, its error the larger of the fixed share of its spacing and its data's whole error
   * (WP-2.13a; the selection counts only a share of the latter, D-144; below the finest bake,
   * the nearest ancestor's halved per level, and at the deepest level drawn none, since that
   * surface is the one the openings are cut against, D-261), and while it morphs toward its
   * parent, the parent's in proportion. Infinity where no leaf holds it.
   */
  private drawnError(dir: Readonly<Vec3d>, drawn: ReadonlyMap<string, number>): number {
    const R = this.world?.radius ?? 1;
    // A tile without an error of its own (levels with render detail) takes its nearest known
    // ancestor's, halved per level, as the selection does (`reliefError`).
    const data = (t: TileKey): number => {
      if (t.level >= this.lod.maxLevel) return 0;
      for (let up = 0; up <= t.level; up++) {
        const e = this.nodeError(tileKey(t.face, t.level - up, t.x >> up, t.y >> up));
        if (e !== null) return e / 2 ** up;
      }
      return 0;
    };
    const err = (t: TileKey) =>
      Math.max(this.lod.reliefPerSpacing * vertexSpacing(t.level, R), data(t));
    for (let level = MAX_TILE_LEVEL; level >= 0; level--) {
      const t = tileForDirection(dir, level);
      const morph = drawn.get(tileKeyString(t));
      if (morph === undefined) continue;
      const own = err(t);
      if (level === 0 || morph >= 1) return own;
      const parent = tileKey(t.face, level - 1, t.x >> 1, t.y >> 1);
      return Math.max(own, (1 - morph) * err(parent));
    }
    return Infinity;
  }

  /**
   * Opens and closes the openings for this frame's drawn tiles (WP-2.35a, D-110): a plug's
   * openings open while a layer draws its interior (`setPlugged`); of them, those into the hill
   * only where the drawn surface's error at each of their samples (`plugSamples`) is within
   * `OPENING.collar`, or always while the camera stands in their bore (`setInside`, D-424).
   * An opening that was open holds through the churn a moving camera causes — within
   * `OPENING.collarStay` times the collar, at worst for `OPENING.collarFrames` updates — so
   * the plug does not toggle against the recess (WP-2.83). The walled cuttings open with their
   * plug alone. Uploads what changed.
   */
  private updateOpenings(drawn: readonly { tile: TileKey; morph: number }[]): void {
    const tables = this.tunnels;
    const st = this.stats.openings;
    st.plugged = st.open = st.collar = 0;
    const wasOpen = new Set(this.openPlugs);
    this.openPlugs.clear();
    if (!tables) return;
    const plugged = new Set<number>();
    const atTrueScale = this.exaggeration === 1;
    if (atTrueScale) for (const set of this.plugged.values()) for (const p of set) plugged.add(p);
    let byKey: Map<string, number> | null = null;
    for (const [plug, ids] of tables.plugs) {
      const on = plugged.has(plug);
      if (!on) this.collarStreak.delete(plug);
      let accurate = false;
      if (on) {
        st.plugged++;
        byKey ??= new Map(drawn.map((d) => [tileKeyString(d.tile), this.geomorph ? d.morph : 1]));
        const map = byKey;
        let worst = 0;
        for (const d of tables.plugSamples(plug)) worst = Math.max(worst, this.drawnError(d, map));
        if (this.insidePlugs.has(plug) || worst <= OPENING.collar) {
          accurate = true;
          this.collarStreak.delete(plug);
        } else if (wasOpen.has(plug) && worst <= OPENING.collar * OPENING.collarStay) {
          // Mild churn: the drawn ground crossed the collar for a moment under a moving
          // camera, and the tiles under the samples are already refining (WP-2.83).
          accurate = true;
          this.collarStreak.delete(plug);
        } else if (wasOpen.has(plug)) {
          // Coarser than that: hold for a few updates before closing, so a brief excursion
          // does not trade the mouth's light for the plug (WP-2.83).
          const streak = (this.collarStreak.get(plug) ?? 0) + 1;
          this.collarStreak.set(plug, streak);
          accurate = streak <= OPENING.collarFrames;
        }
        if (accurate) {
          st.open++;
          this.openPlugs.add(plug);
        } else st.collar++;
      }
      for (const i of ids) {
        if (tables.openings.kind[i] !== OPENING_KIND.cutting) {
          tables.setOpen(i, on && accurate);
          continue;
        }
        // A cutting's box past the face only over a coarser level's hump (WP-2.97a, D-637).
        let open = on;
        if (open && !this.cuttingBoxesAlways) {
          const cut = tables.cuttingSamples(i);
          if (!cut.face) {
            byKey ??= new Map(
              drawn.map((d) => [tileKeyString(d.tile), this.geomorph ? d.morph : 1]),
            );
            const map = byKey;
            open = cut.ends.some((d) => this.drawnError(d, map) >= OPENING.cuttingCoarse);
          }
        }
        tables.setOpen(i, open);
      }
    }
    // The shading reads the paths' merged copy where the world has paths (WP-2.6): the
    // openings' half-widths go there, and that buffer is the one uploaded.
    const bound = this.pathAll ?? tables;
    const changed = takeOpenings(tables, bound);
    if (changed) {
      uploadSpan(segmentAttribute(bound), changed.start, changed.count);
    }
  }

  /**
   * Draws the path segments the world's roads' scene got from `first` on (`InfraScene.addWalks`,
   * WP-2.124a) without setting the world again: a walk changes no ground, so the tiles keep their
   * meshes and take the longer lists, and only those whose canopy shell the walk lowers build
   * again, each drawn as it was until then. False, with nothing changed, where the tables have no room: the caller sets the world.
   */
  addWalks(first: number, near: WalkTiles): boolean {
    const w = this.world;
    const lines = w?.infra?.pathSegments;
    if (!w || !lines || !this.pathAll) return false;
    const spans = this.pathAll.append(lines, first, w.radius);
    if (!spans) return false;
    uploadSpan(segmentAttribute(this.pathAll), spans.segments.start, spans.segments.count);
    uploadSpan(listAttribute(this.pathAll), spans.lists.start, spans.lists.count);
    const lowered = (t: TileKey) =>
      this.lanesFor(t) && near.touches(t, vertexSpacing(t.level, w.radius) / 2 + 2);
    for (const { key, tile, value } of this.slots.values()) {
      const r = this.pathAll.rangeFor(tile);
      value.ranges.splice(PATH_RANGE, 2, r.start, r.count);
      if (lowered(tile)) this.stale.add(key);
    }
    // Slots built for new ground that wait to take their place (`refreshGround`) read the lists too.
    for (const [key, { tile, entry }] of this.fresh) {
      const r = this.pathAll.rangeFor(tile);
      entry.ranges.splice(PATH_RANGE, 2, r.start, r.count);
      if (lowered(tile)) this.stale.add(key);
    }
    for (const { key, tile, value } of this.meshes.values()) {
      const r = this.pathAll.rangeFor(tile);
      value.userData.pathStart = r.start;
      value.userData.pathCount = r.count;
      if (lowered(tile)) this.stale.add(key);
    }
    this.furlongs?.refresh();
    return true;
  }

  /** Lowers the canopy shell anew on the tiles `touched` names, where ground was cleared since they were built. */
  lowerShell(touched: (t: TileKey) => boolean): void {
    for (const cache of [this.slots, this.meshes])
      for (const { key, tile } of cache.values())
        if (this.lanesFor(tile) && touched(tile)) this.stale.add(key);
    for (const [key, { tile }] of this.fresh)
      if (this.lanesFor(tile) && touched(tile)) this.stale.add(key);
  }

  /** The tiles whose shell a walk lowered since they were built (their keys). */
  private readonly stale = new Set<string>();

  /** Builds those of `tiles` that are there and that a walk made stale, within the frame's budget. */
  private renew(
    tiles: readonly TileKey[],
    there: (t: TileKey) => boolean,
    lease: { next(): boolean },
    build: (t: TileKey) => boolean,
  ): void {
    // Tiles on their way to new ground all change place at once (`refreshSlots`): one built here
    // meanwhile would open a seam, and its waiting slot would then take its place without the walk.
    if (this.stale.size === 0 || this.refreshing) return;
    for (const t of tiles) {
      const key = tileKeyString(t);
      if (!this.stale.has(key) || !there(t)) continue;
      // After the tiles that are missing altogether.
      if (!this.canBuild(t)) this.requestData(t, 0);
      else if (lease.next() && build(t)) this.stale.delete(key);
    }
  }

  /** The current world (null before one is set). */
  get currentWorld(): TerrainWorld | null {
    return this.world;
  }

  /** Whether the fine relief is drawn (`drawFineRelief`). */
  private bandDrawn = true;
  get drawFineRelief(): boolean {
    return this.bandDrawn;
  }
  /**
   * Draws the fine relief or not (the `fineRelief` layer, D-869): the terrain's meshes, their
   * kernel and what the layers stand on follow; the world's ground (`displaySurfaceAt`) keeps it.
   * A change drops the meshes, which build again; the CPU builds them until the kernel is ready.
   */
  set drawFineRelief(on: boolean) {
    if (on === this.bandDrawn) return;
    this.bandDrawn = on;
    this.bandShade.value = on && this.world?.fineRelief ? 1 : 0;
    if (this.world?.fineRelief) this.rebuildMeshes();
  }

  /** The fine relief's scales asked for (D-895), which the worlds shown take. */
  private readonly scalesAsked: Partial<Record<FineScaleKind, number>> = {};
  /**
   * Scales the fine relief's kinds (`FineRelief.setScales`), now and in the worlds shown later.
   * The world's ground changes with the drawn one, so whoever stands on it follows; true where
   * the ground changed, and then the meshes build again as `drawFineRelief` has them.
   */
  scaleFineRelief(s: Partial<FineScales>): boolean {
    Object.assign(this.scalesAsked, s);
    const band = this.world?.fineRelief;
    if (!band?.setScales(s)) return false;
    this.plainSurfaces.clear();
    if (this.bandDrawn) this.rebuildMeshes();
    return true;
  }

  /** Drops the meshes and makes the detail kernel again; the CPU builds until it is ready. */
  private rebuildMeshes(): void {
    this.dropMeshes();
    this.detailKernel?.dispose();
    this.detailKernel = null;
    this.detailGeneration++;
    this.detailPending = false;
    this.createDetailKernel(false);
  }

  /**
   * Mesh-building options for the current world, e.g. to sample the drawn surface; with `world`
   * the world's own ground, which holds the fine relief whether it is drawn or not.
   */
  meshOptions(world = false): MeshOptions | null {
    const w = this.world;
    if (!w) return null;
    return {
      fineRelief: world || this.bandDrawn ? (w.fineRelief ?? null) : null,
      radius: w.radius,
      reliefScale: w.reliefScale,
      mode: this.mode,
      detail: this.detail,
      edits: w.edits ?? null,
      zoneShift: w.zoneShift ?? null,
      bedSlopes: this.bedSlopes,
      finestLift: this.furlongs ? this.finestLift : null,
      canopyClear: w.infra
        ? (d, extra) => {
            // Planned towns lower the shell only where they build.
            const built = this.cityBuilt?.(d) ?? null;
            return built === null
              ? w.infra!.isClear(d, false, extra) || w.infra!.isBuiltUp(d, extra)
              : built || w.infra!.isClear(d, true, extra);
          }
        : null,
    };
  }

  /**
   * Asks for a data tile that a layer drawn on the terrain needs (trees and
   * buildings): the terrain may draw that area from coarser
   * tiles and never load it itself. Requests last one frame; ask every frame.
   * `priority` is compared with the terrain's own screen-space errors (pixels).
   */
  requestDataTile(key: TileKey, priority: number): void {
    if (this.world && !this.data.has(key)) this.queue.request(key, priority);
  }

  /** Cached tile data (levels ≤ MAX_BAKED_LEVEL), marking it used; undefined if not loaded. */
  dataTile(key: TileKey): TileData | undefined {
    return this.data.get(key);
  }

  /** Shows a world (or nothing). Drops all cached tiles. */
  /** The world's terrain edits (the one height function's, with the ground's layers), if any. */
  get edits(): TerrainEdits | null {
    return this.world?.edits ?? null;
  }

  setWorld(world: TerrainWorld | null): void {
    this.land.bloom.clearSpots();
    this.world = world;
    this.bandShade.value = this.bandDrawn && world?.fineRelief ? 1 : 0;
    world?.fineRelief?.setScales(this.scalesAsked);
    if (world) {
      this.water.reliefScale.value = world.reliefScale;
      this.land.reliefScale.value = world.reliefScale;
    }
    // The rock paint's domains, columns and units and the strata's bed slopes (WP-2.74): the
    // record the tiles' strata words name.
    this.land.rockPaint.setRecord(world?.synth.geology ?? null);
    const geology = world?.synth.geology ?? null;
    this.bedSlopes = geology ? { table: bedSlopeTable(geology), radius: world!.radius } : null;
    this.planned =
      world?.rivers instanceof WaterIndex ? new WaterTables(world.rivers, world.radius) : null;
    this.rivers =
      world?.rivers && !this.planned
        ? new RiverTables(world.rivers, world.radius, { encodeGradient: true })
        : null;
    // The meshes carry the channels where the edit stack carves their sections.
    this.riverStyle.carved.value = this.planned && world?.edits?.stack.sections ? 1 : 0;
    this.roads = world?.infra
      ? new RiverTables(world.infra, world.radius, { coarseMinWidth: 0, coarseCap: 300 })
      : null;
    // The paths' marks (WP-2.6): their own lists, and no coarse chords — a mark has faded
    // out long before the levels that draw them (PATH_FADE), so the far tiles carry
    // nothing. The marks then ride the road tables' two buffers, after the roads' and
    // the openings' segments: the fragment stage has no storage-buffer pair to spare.
    this.paths =
      world?.infra && (world.infra.pathSegments.count > 0 || world.infra.pathRoom)
        ? new RiverTables({ segments: world.infra.pathSegments }, world.radius, {
            coarseMinWidth: 30,
          })
        : null;
    // The banks' exposure rides after the roads' own segments (D-589 (c)): the openings and
    // the paths come after it.
    this.exposed =
      this.roads && world?.infra?.exposure
        ? new ExposedRoads(this.roads, world.infra.exposure)
        : null;
    const roadBase = this.exposed ?? this.roads;
    const mouths = world?.infra?.openings;
    this.tunnels =
      mouths && mouths.count > 0 ? new TunnelTables(roadBase, mouths, world.radius) : null;
    this.pathAll =
      this.paths && roadBase
        ? new PathTables(this.paths, this.tunnels ?? roadBase, world?.infra?.pathRoom ?? WALK_ROOM)
        : null;
    const merged = this.pathAll ?? this.tunnels ?? this.exposed;
    if (merged) for (const t of [this.tunnels, this.exposed, this.roads]) shareTables(merged, t);
    // The world's own exposure block is read there too: 29 MB on seed 1983.
    if (merged && this.exposed && world?.infra?.exposure) {
      const block = world.infra.exposure;
      const at = this.exposed.layout.segAt * 4;
      block.segments = merged.segments.subarray(at, at + block.segments.length);
    }
    this.collarStreak.clear();
    this.lights = world?.infra
      ? new LightTables(
          world.infra.lights,
          world.radius,
          world.infra.outlines,
          world.infra.townInfo,
          world.infra.hamlets,
        )
      : null;
    this.townEye.x = Infinity;
    // The planned towns' ground, one buffer set per world.
    this.cityGround = world?.infra
      ? new CityGround(
          (world.infra.lights.length + world.infra.hamlets.length) / 8,
          world.radius,
          world.farmland ? FURLONG_TABLE_VEC4S : 0,
          this.tables,
        )
      : null;
    this.habitability.set(
      world?.infra?.habitability ?? null,
      world?.infra?.habitabilityResolution ?? 1,
    );
    this.dropAllFresh();
    this.slots.clear();
    this.stale.clear();
    this.lodCut.reset();
    this.disposeCut();
    // The shared grid (WP-2.13c) needs its buffers before the materials that read them.
    if (world && this.adoptBuffer && this.useCut) this.cut = this.createCut(world);
    // The open field's furlongs (WP-2.64a): their table, read by the materials, and the ground
    // their records take their slope from (the finest baked data, once resident). The table
    // lives in the town ground's buffer (the fragment stage has no binding to spare).
    const tail = this.cityGround?.tail ?? null;
    this.furlongs =
      world?.farmland && tail
        ? new FurlongTable(world.farmland, tail, this.tables.number('furlongs drawn', 1))
        : null;
    if (world?.farmland) world.farmland.ground = (d) => this.bakedGround(d);
    this.useMaterials();
    for (const m of this.cutDraws()) {
      if (this.cut) this.group.add(m);
      else this.group.remove(m);
      m.visible = false;
    }
    this.canopy.seed.value = world ? canopySeed(world.seed) : 0;
    this.micro.setSeed((this.canopy.seed.value ^ 0x6d1c_7a05) >>> 0);
    // Fields share the canopy's hash and seed, so hedgerows follow them.
    this.land.fieldSeed.value = this.canopy.seed.value;
    this.land.radius.value = world?.radius ?? 1e6;
    this.detail = new Noise3(rng(world?.seed ?? 0, 'render-detail'));
    this.data.clear();
    this.facets.clear();
    this.meshes.clear();
    this.pages.clear();
    this.pagedCache.clear();
    this.errors.clear();
    this.kernel?.dispose();
    this.pool?.dispose();
    this.detailKernel?.dispose();
    this.detailGeneration++;
    this.detailPending = false;
    this.samplePool?.dispose();
    this.kernel = null;
    this.pool = null;
    this.detailKernel = null;
    this.samplePool = null;
    this.kernelsSoon = null;
    this.sampleTiles.clear();
    // The zones' shift must be known to the GPU too, or the meshes stay on the CPU.
    const zoneTable = world?.zoneShift ? (world.zoneShift.table ?? null) : null;
    if (world && this.adoptBuffer && this.usePages && (!world.zoneShift || zoneTable)) {
      this.pool = new TilePagePool(world.synth.gpu, this.pools.terrainPages, world.radius);
      this.kernel = new TileMeshKernel(world.synth.gpu, this.pool, {
        radius: world.radius,
        reliefScale: world.reliefScale,
        zones: zoneTable,
        cut: this.cut !== null,
      });
      const soon = Promise.all([this.pool.ready(), this.kernel.ready()]).then(() => {
        if (this.kernelsSoon === soon) this.kernelsSoon = null;
      });
      soon.catch((e: unknown) => console.error('The terrain kernels', e));
      this.kernelsSoon = soon;
      // The finest tiles and those with edits on the GPU, into the shared grid's slots (WP-2.14b).
      if (this.cut && this.useDetailKernel) {
        this.samplePool = new TileSamplePool(world.synth.gpu, this.pools.terrainSamples);
        this.createDetailKernel();
      }
    }
    const { terrainPages, terrainSamples } = this.pools;
    this.pages.budgetBytes = (terrainPages - 2 * BATCH) * PAGE_BYTES;
    this.sampleTiles.budgetBytes = (terrainSamples - BATCH) * SAMPLE_TILE_BYTES;
    this.freePages = Array.from(
      { length: this.pool ? terrainPages : 0 },
      (_, i) => terrainPages - 1 - i,
    );
    this.freeSamples = Array.from(
      { length: this.samplePool ? terrainSamples : 0 },
      (_, i) => terrainSamples - 1 - i,
    );
    this.visible.clear();
    this.shellsShown.clear();
    this.twinsShown.clear();
  }

  /**
   * What the ground's materials are built for: all that puts another text in their shaders or
   * another state in their pipelines. Null where they cannot stay for the next world.
   */
  private shape(world: TerrainWorld | null): string | null {
    if (!this.cut || !this.planned || !world) return null;
    return [
      world.radius,
      !!world.synth.bigForms,
      !!this.exposed,
      !!this.cityGround,
      !!this.furlongs,
      this.sideFor(false),
      this.sideFor(true),
      this.mouthBacks,
      this.prepassSlope,
      this.prepassUnits,
    ].join();
  }

  /** The materials for the world just set: those there are, reading its tables, or new ones. */
  private useMaterials(): void {
    const shape = this.shape(this.world);
    if (this.lasting && shape !== null && shape === this.builtFor && this.cut) {
      const { tables, cut } = this;
      this.shadings(this.world!.radius);
      tables.table('tile frames', cut.buffers.frames, 'vec4');
      tables.table('tile slots', cut.buffers.pool, 'uint');
      tables.table('ground instances', cut.buffers.instances, 'vec4');
      tables.table('mouth instances', cut.mouthBuffers.instances, 'vec4');
      tables.table('shell instances', cut.shellBuffers.instances, 'vec4');
      return;
    }
    if (this.lasting && shape !== null && this.builtFor !== null)
      console.info(
        `The ground's shaders are made again: they were for a world of ${this.builtFor}, not ${shape}`,
      );
    const old = [
      this.material,
      this.shellMaterial,
      this.depthMaterial,
      this.mouthMaterial,
      this.mouthDepthMaterial,
    ];
    this.builtFor = shape;
    this.material = this.buildMaterial();
    this.mouthMaterial = this.buildMaterial(true);
    this.cutTerrain.material = this.material;
    this.cutShell.material = this.shellMaterial;
    this.cutDepth.material = this.depthMaterial;
    this.cutMouth.material = this.mouthMaterial;
    this.cutMouthDepth.material = this.mouthDepthMaterial;
    for (const m of old) m.dispose();
  }

  /**
   * Builds the ground's materials for a world like the one to come, on empty tables, so that their
   * shaders are written and compiled while it is still being made (`WorldScene.drawAhead`): the
   * ground's take 22 s on Direct3D. From then on they stay for every world of that shape. A wrong
   * guess costs a compilation. The switches read as a material is built are set before.
   */
  foresee(world: { radius: number; forms: boolean }): void {
    if (!this.useCut || !this.adoptBuffer || this.world) return;
    const { radius } = world;
    const empty = { segments: new Float32Array(8), lists: new Uint32Array(1) };
    const instances = () => new StorageBufferAttribute(new Float32Array(INSTANCE_VEC4S * 4), 4);
    const frames = new StorageBufferAttribute(new Float32Array(6 * FRAME_VEC4S * 4), 4);
    const pool = new StorageBufferAttribute(new Uint32Array(CUT_VERTICES * CUT_VERTEX_WORDS), 1);
    const buffers = () => ({ instances: instances(), frames, pool });
    this.lasting = true;
    this.world = {
      radius,
      synth: { bigForms: world.forms ? {} : null },
    } as unknown as TerrainWorld;
    this.cut = {
      buffers: buffers(),
      mouthBuffers: buffers(),
      shellBuffers: buffers(),
    } as unknown as CutState;
    this.planned = {
      records: new Float32Array(WATER_WORDS),
      lists: empty.lists,
    } as Partial<WaterTables> as WaterTables;
    this.exposed = {
      ...empty,
      layout: { segAt: 0, recAt: 0, fine: 0 },
    } as unknown as ExposedRoads;
    this.cityGround = new CityGround(1, radius, FURLONG_TABLE_VEC4S, this.tables);
    this.furlongs = new FurlongTable(
      { radius } as Partial<FarmlandContext> as FarmlandContext,
      this.cityGround.tail!,
      this.tables.number('furlongs drawn', 1),
    );
    try {
      this.useMaterials();
    } finally {
      this.world = this.cut = this.planned = this.exposed = this.cityGround = this.furlongs = null;
    }
  }

  /** Has the shared grid's draws in the scene though there is nothing to draw; gives what ends it. */
  showAhead(): () => void {
    const { group } = this;
    const was = group.visible;
    const draws = this.cutDraws().map((mesh) => {
      const { visible, parent } = mesh;
      if (!parent) group.add(mesh);
      mesh.visible = true;
      return () => {
        mesh.visible = visible;
        if (!parent) group.remove(mesh);
      };
    });
    group.visible = true;
    return () => {
      group.visible = was;
      for (const undo of draws) undo();
    };
  }

  /**
   * Has the kernels compiled that a world of this size will ask for once it is shown, while it is
   * still being built: on Direct3D the large ones take many seconds. Their texts hang on nothing
   * else of the world; a wrong guess costs a compilation. `n`: the global grid's cells a face;
   * `forms`: with the big forms.
   */
  warm(
    gpu: GpuContext,
    world: { n: number; radius: number; reliefScale: number; forms: boolean },
  ): void {
    if (!this.adoptBuffer || !this.usePages) return;
    const { n: zones, radius, reliefScale, forms } = world;
    const { useCut: cut, detailWgsl: wgsl, detailProbes: probes } = this;
    const fine = this.bandDrawn
      ? fineHeights({ ...FINE_SCALE_ONE, ...this.scalesAsked } as FineScales)
      : null;
    const detail =
      cut && this.useDetailKernel
        ? detailKernelsAhead(
            gpu,
            { radius, reliefScale, wgsl, probes },
            { zones, bed: true, fine, forms },
          )
        : [];
    // The fine tiles' kernel takes the longest by far on Direct3D (minutes), and no fine ground is
    // drawn before it: begun at once, beside the queue, not behind the build's own kernels.
    void detail[0]?.().catch(() => undefined);
    gpu.ahead([
      ...pageKernelsAhead(gpu, radius),
      meshKernelAhead(gpu, { radius, reliefScale, zones, cut }),
      ...detail.slice(1),
    ]);
  }

  /**
   * Creates the detail kernel for the world shown (null until its pipelines are ready), with the
   * fine relief if it is drawn.
   */
  private createDetailKernel(first = true): void {
    const { world, samplePool, pool } = this;
    if (!world || !samplePool || !pool) return;
    const zoneTable = world.zoneShift ? (world.zoneShift.table ?? null) : null;
    const R = world.radius;
    const opts: DetailOptions = {
      radius: R,
      reliefScale: world.reliefScale,
      detail: this.detail,
      zones: zoneTable,
      edits: world.edits ?? null,
      fineRelief: this.bandDrawn ? (world.fineRelief ?? null) : null,
      forms: world.synth.bigForms,
      anchorGround: world.anchorGround ?? null,
      octaves: (level) => renderDetailOctaves(level, R).length,
      geology: world.synth.geology,
      dispatchWork: this.detailWork ?? undefined,
      cull: this.detailCull,
      wgsl: this.detailWgsl,
      probes: this.detailProbes,
      log: this.detailLog,
    };
    // The pipelines are created asynchronously: a blocking compile of the kernel (about 1.5 s
    // on D3D12 then) during loading stalled Chrome's GPU process on Windows until its watchdog
    // killed it (D-565, 2026-12-13). A world's first kernel has its tiles wait for it
    // (`detailWaits`); one made again finds the CPU building them, with a walker on the ground.
    const log = this.detailLog ?? (() => {});
    const generation = this.detailGeneration;
    this.detailPending = first;
    TileDetailKernel.create(world.synth.gpu, samplePool, pool, opts).then(
      (kernel) => {
        if (this.detailGeneration !== generation || this.samplePool !== samplePool) {
          kernel.dispose();
          return;
        }
        this.detailPending = false;
        if (this.detailProbes.includes('compile')) {
          log(
            'probe compile: the pipelines are created; the kernel is never dispatched, the CPU builds every tile',
          );
          kernel.dispose();
          return;
        }
        this.detailKernel = kernel;
        log('the kernel is on: the next tiles below the bake and with edits go to it');
      },
      () => {
        if (this.detailGeneration !== generation) return;
        this.detailPending = false;
        log('the kernel stays off: the CPU builds every tile');
      },
    );
  }

  /** Applied in the vertex shader: no meshes are rebuilt. */
  setExaggeration(x: number): void {
    this.exaggeration = x;
    this.exaggerationUniform.value = x;
  }

  setMode(mode: TileViewMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.water.enabled.value = mode === 'biome' ? 1 : 0;
    this.land.enabled.value = mode === 'biome' ? 1 : 0;
    this.dropMeshes();
  }

  /** Lets the built meshes go, to be built again from the data at hand. */
  private dropMeshes(): void {
    this.meshes.clear();
    this.visible.clear();
    this.dropAllFresh();
    this.slots.clear();
    this.lodCut.reset();
  }

  set budgetMiB(mib: number) {
    this.data.budgetBytes = mib * 2 ** 20 * DATA_SHARE;
    this.meshes.budgetBytes = mib * 2 ** 20 * (1 - DATA_SHARE);
  }

  /** Data needed to build tile t's mesh, if cached (marks it used). */
  private sources(t: TileKey): { data: TileData; parentData: TileData | null } | null {
    const data = this.data.get(dataTileFor(t));
    if (!data) return null;
    if (t.level === 0 || t.level > MAX_BAKED_LEVEL) return { data, parentData: null };
    const parentData = this.data.get(parentTile(t)!);
    return parentData ? { data, parentData } : null;
  }

  /** Requests the data tile t's mesh needs: its pages, or its data on the CPU. */
  private requestData(t: TileKey, priority: number): void {
    if (this.detailed(t)) {
      const d = dataTileFor(t);
      if (!this.sampleTiles.has(d)) this.sampleQueue.request(d, priority);
      if (t.level > 0 && t.level <= MAX_BAKED_LEVEL) {
        const p = parentTile(t)!;
        if (!this.pages.has(p)) this.pageQueue.request(p, priority);
        // Its own page too, for the error the selection reads (D-144).
        if (!this.pages.has(t)) this.pageQueue.request(t, priority);
      }
      if (this.readsData(t) && !this.data.has(d)) this.queue.request(d, priority);
      return;
    }
    if (this.paged(t)) {
      if (!this.pages.has(t)) this.pageQueue.request(t, priority);
      if (t.level > 0) {
        const p = parentTile(t)!;
        if (!this.pages.has(p)) this.pageQueue.request(p, priority);
      }
      return;
    }
    const d = dataTileFor(t);
    if (!this.data.has(d)) this.queue.request(d, priority);
    if (t.level > 0 && t.level <= MAX_BAKED_LEVEL) {
      const p = parentTile(t)!;
      if (!this.data.has(p)) this.queue.request(p, priority);
    }
  }

  private buildMesh(t: TileKey): Mesh | null {
    const w = this.world;
    if (!w) return null;
    if (this.paged(t)) {
      const src = this.pageSources(t);
      if (!src || !this.kernel || !this.adoptBuffer) return null;
      const own = src.own.summary;
      let minH = own.minHeight;
      let maxH = own.maxHeight;
      if (t.level > 0) {
        // The morph target: the parent's heights over this tile's quadrant.
        const [lo, hi] = src.parent.summary.quadrant[(t.y & 1) * 2 + (t.x & 1)]!;
        minH = Math.min(minH, lo);
        maxH = Math.max(maxH, hi);
      }
      const geometry = buildTileGeometry(t, w.radius, minH, maxH);
      const out = this.kernel.createOutput();
      this.kernel.build(t, src.own.page, src.parent.page, out);
      // A one-vertex stand-in array: three binds the kernel's buffer, never uploads this.
      const data = new InterleavedBuffer(new Float32Array(VERTEX_FLOATS), VERTEX_FLOATS);
      this.adoptBuffer(data, out);
      const mesh = this.addMesh(t, geometry, data, minH, maxH, own.forestMax);
      mesh.userData.gpuData = out;
      this.stats.gpuMeshes++;
      return mesh;
    }
    const src = this.sources(t);
    if (!src) return null;
    const m = buildTileMesh(t, src, {
      radius: w.radius,
      reliefScale: w.reliefScale,
      mode: this.mode,
      detail: this.detail,
      lakeShore: true,
      edits: w.edits ?? null,
      zoneShift: w.zoneShift ?? null,
      bedSlopes: this.bedSlopes,
      canopyClear: w.infra
        ? (d, extra) => {
            // Planned towns lower the shell only where they build.
            const built = this.cityBuilt?.(d) ?? null;
            return built === null
              ? w.infra!.isClear(d, false, extra) || w.infra!.isBuiltUp(d, extra)
              : built || w.infra!.isClear(d, true, extra);
          }
        : null,
    });
    let forestMax = 0;
    for (let v = 0; v < m.forest.length; v++) forestMax = Math.max(forestMax, m.forest[v]!);
    // The error from the data, where the mesh reads its own tile's (levels with render detail
    // take their parent's half).
    if (t.level <= MAX_BAKED_LEVEL && !this.errors.has(tileNumber(t)))
      this.noteError(t, dataTileError(src.data));
    const data = new InterleavedBuffer(packTileVertices(m), VERTEX_FLOATS);
    this.stats.cpuMeshes++;
    return this.addMesh(
      t,
      m,
      data,
      m.minHeight,
      m.maxHeight,
      this.mode === 'biome' ? forestMax : 0,
    );
  }

  /**
   * A tile's mesh from its geometry and its interleaved data (VERTEX_LAYOUT), with its
   * canopy shell where its forest reaches the shell's threshold.
   */
  private addMesh(
    t: TileKey,
    geo: TileGeometry,
    data: InterleavedBuffer,
    minHeight: number,
    maxHeight: number,
    forestMax: number,
  ): Mesh {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(geo.base, 3));
    g.setAttribute('up', new BufferAttribute(geo.up, 3));
    g.setAttribute('parentBase', new BufferAttribute(geo.parentBase, 3));
    // Everything that comes from the tile's data in one interleaved buffer: WebGPU allows
    // eight vertex buffers, and the mesh kernel writes one.
    for (const [name, [offset, size]] of Object.entries(VERTEX_LAYOUT))
      g.setAttribute(name, new InterleavedBufferAttribute(data, size, offset));
    g.setIndex(this.index);
    // Tiles with a tunnel mouth take the material that opens it (WP-2.14a).
    const mouths = (this.tunnels?.rangeFor(t)?.count ?? 0) > 0 && this.mouthHoles;
    const mesh = new Mesh(g, mouths ? this.mouthMaterial : this.material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = true;
    mesh.userData.origin = geo.origin;
    mesh.userData.wrap = new Vector3(
      wrapCoordinate(geo.origin.x),
      wrapCoordinate(geo.origin.y),
      wrapCoordinate(geo.origin.z),
    );
    mesh.userData.morph = 1;
    mesh.userData.tile = new Vector4(t.face, t.level, t.x, t.y);
    // Displayed height range before exaggeration: tight bounds for LOD selection.
    mesh.userData.minHeight = minHeight;
    mesh.userData.maxHeight = maxHeight;
    const river = this.planned ? this.planned.acquire(t) : this.rivers?.rangeFor(t);
    mesh.userData.riverStart = river?.start ?? 0;
    mesh.userData.riverCount = river?.count ?? 0;
    mesh.userData.riverSpacing = this.riverSpacing(t);
    const road = this.roads?.rangeFor(t);
    mesh.userData.roadStart = road?.start ?? 0;
    mesh.userData.roadCount = road?.count ?? 0;
    const path = this.pathAll?.rangeFor(t);
    mesh.userData.pathStart = path?.start ?? 0;
    mesh.userData.pathCount = path?.count ?? 0;
    const tunnel = this.tunnels?.rangeFor(t);
    mesh.userData.tunnelStart = tunnel?.start ?? 0;
    mesh.userData.tunnelCount = tunnel?.count ?? 0;
    const light = this.lights?.rangeFor(t);
    mesh.userData.lightStart = light?.start ?? 0;
    mesh.userData.lightCount = light?.count ?? 0;
    mesh.userData.operators = this.world?.edits?.stack.operatorCount ?? 0;
    mesh.visible = false;
    this.group.add(mesh);
    this.meshes.set(t, mesh, MESH_TILE_BYTES);
    // Forested tiles get a canopy shell: the same geometry under the shell material.
    if (this.mode === 'biome' && forestMax >= CANOPY_THRESHOLD) {
      const shell = new Mesh(g, this.shellMaterial);
      shell.frustumCulled = false;
      shell.userData = mesh.userData;
      shell.visible = false;
      this.group.add(shell);
      this.shells.set(mesh, shell);
    }
    return mesh;
  }

  /** The planned water's lists on the GPU (`WaterTables.stats`), null without a water plan. */
  get waterLists(): Readonly<WaterTableStats> | null {
    return this.planned?.stats ?? null;
  }

  /** The spacing (m) of tile `t`'s vertices where they may carry a planned channel, else 0. */
  private riverSpacing(t: TileKey): number {
    return this.planned && t.level >= CHANNEL_SECTION.minLevel
      ? vertexSpacing(t.level, this.planned.radius)
      : 0;
  }

  /** Selects, builds, requests and places tiles for this frame. */
  update(view: TerrainView): void {
    if (!this.world) {
      for (const m of this.visible) m.visible = false;
      this.visible.clear();
      return;
    }
    const v: LodView = {
      ...view,
      exaggeration: this.exaggeration,
      sunk: boundStep(this.water.low.sunk) * this.exaggeration,
    };
    this.roadEye.set(view.eye);
    this.lastEye.copy(view.eye);
    const { infra, radius } = this.world;
    if (this.townEye.distanceTo(view.eye) > TOWN_STEP) {
      this.townEye.copy(view.eye);
      townsNear(infra ? [infra.lights, infra.hamlets] : [], view.eye, radius, this.land.snowTowns);
    }
    // The furlongs round the eye's ground point, while it is low enough to see them.
    if (this.furlongs) {
      this.furlongs.enabled.value = this.parts.furlongs.value;
      const altitude = view.eye.length() - this.world.radius;
      if (altitude < FURLONG_TABLE.range * 2) this.furlongs.update(view.eye);
    }
    // The paint's frame pivots on the ground under the eye (D-244), from the cached data.
    this.placePaint(view.eye);
    // The benchmark's switch hides the ground's material; the mouths' draw follows it.
    this.mouthMaterial.visible = this.material.visible;
    this.data.beginFrame();
    this.pages.beginFrame();
    this.sampleTiles.beginFrame();
    this.meshes.beginFrame();
    if (this.cut) {
      this.updateCut(view, v, this.cut);
      return;
    }

    const ready = (t: TileKey) => this.meshes.has(t);
    const x = this.exaggeration;
    const heightRange = (t: TileKey): [number, number] | null => {
      const mesh = this.meshes.peek(t);
      if (!mesh) return null;
      const u = mesh.userData as { minHeight: number; maxHeight: number };
      return [this.lowest(u.minHeight) * x, this.highest(u.maxHeight) * x];
    };
    const nodeError = (t: TileKey) => this.nodeError(t);
    let sel = selectTiles(v, ready, this.selectionLod, heightRange, nodeError);
    // Build wanted meshes whose data is cached, best first, within the frame's build budget.
    const lease = layerLease(this.builds, this.ownBuilds, this.buildBudgetMs, 'terrain');
    const wanted = [...sel.wanted].sort((a, b) => b.priority - a.priority);
    let built = 0;
    for (const w of wanted) {
      if (this.meshes.has(w.tile)) continue;
      if (this.canBuild(w.tile)) {
        if (!lease.next()) continue;
        if (this.buildMesh(w.tile)) built++;
      } else {
        this.requestData(w.tile, w.priority);
      }
    }
    // The meshes that `refreshGround` left behind.
    for (const mesh of [...this.visible]) {
      if (!mesh.userData.stale) continue;
      const q = mesh.userData.tile as Vector4;
      const t = tileKey(q.x as CubeFace, q.y, q.z, q.w);
      if (this.meshes.peek(t) !== mesh) continue;
      if (!this.canBuild(t)) this.requestData(t, 2 * this.lod.sseThreshold);
      else if (lease.next() && this.buildMesh(t)) built++;
    }
    this.renew(sel.keep, ready, lease, (t) => this.buildMesh(t) !== null);
    lease.close();
    if (built > 0) sel = selectTiles(v, ready, this.selectionLod, heightRange, nodeError);
    let waiting = 0;
    for (const w of sel.wanted) {
      if (this.canBuild(w.tile)) continue;
      this.requestData(w.tile, w.priority);
      waiting++;
    }
    this.requestPrefetch(v, view.velocity ?? null, heightRange, ready, this.selectionLod);

    this.updateOpenings(sel.draw);
    // Place drawn meshes camera-relative and keep their data alive.
    // Split tiles and their unseen children stay cached.
    for (const k of sel.keep) this.meshes.get(k);
    const now = new Set<Mesh>();
    let deepest = 0;
    for (const d of sel.draw) {
      const mesh = this.meshes.get(d.tile);
      if (!mesh) continue;
      this.canBuild(d.tile);
      const o = mesh.userData.origin as Vec3d;
      placeCameraRelative(mesh, o, view.eye);
      mesh.userData.morph = this.geomorph ? d.morph : 1;
      mesh.visible = true;
      mesh.renderOrder = this.terrainLast || this.prepass ? 1 : 0;
      now.add(mesh);
      deepest = Math.max(deepest, d.tile.level);
    }
    for (const m of this.visible) if (!now.has(m)) m.visible = false;
    this.visible = now;
    this.placeShells(view.eye);
    this.placeTwins();

    // Generates what this frame asked for, plus the requests trees and buildings made
    // after the last update; then starts collecting the next frame's requests.
    this.loadBatch();
    this.queue.beginFrame();
    this.pageQueue.beginFrame();
    this.meshes.evict();
    this.pages.evict();
    // The bubble's data stays while the camera is near it.
    this.data.evict((t) => t.level === BUBBLE_LEVEL && this.bubbleKeys.has(tileKeyString(t)));

    const s = this.stats;
    s.drawn = now.size;
    s.dataTiles = this.data.size;
    s.meshes = this.meshes.size;
    s.generated = this.generated;
    s.pending = this.inFlight.size;
    s.pages = this.pages.size;
    s.deepest = deepest;
    s.visited = sel.visited;
    s.waiting = waiting;
    s.bubble = this.bubbleTiles.length;
    s.bubbleReady = this.bubbleTiles.filter((b) => this.data.has(b.tile)).length;
    s.ahead = this.aheadWanted.length;
  }

  /** The pre-pass: a depth-only twin of every drawn tile, drawn before everything. */
  private placeTwins(): void {
    const shown = new Set<Mesh>();
    if (this.prepass) {
      for (const mesh of this.visible) {
        let twin = this.twins.get(mesh);
        const depth =
          mesh.material === this.mouthMaterial ? this.mouthDepthMaterial : this.depthMaterial;
        if (!twin) {
          twin = new Mesh(mesh.geometry, depth);
          twin.frustumCulled = false;
          twin.renderOrder = -1;
          twin.userData = mesh.userData;
          this.group.add(twin);
          this.twins.set(mesh, twin);
        }
        twin.material = depth;
        twin.position.copy(mesh.position);
        twin.visible = true;
        shown.add(twin);
      }
    }
    for (const t of this.twinsShown) if (!shown.has(t)) t.visible = false;
    this.twinsShown = shown;
  }

  /**
   * Shows the canopy shells of drawn tiles that reach within the shell's range,
   * placed as their tiles.
   */
  private placeShells(eye: Readonly<Vec3d>): void {
    const shown = new Set<Mesh>();
    const on = this.canopy.enabled.value > 0 && this.mode === 'biome' && this.world;
    if (on) {
      const R = this.world!.radius;
      const range = this.canopy.range.value;
      for (const mesh of this.visible) {
        const shell = this.shells.get(mesh);
        if (!shell) continue;
        const o = mesh.userData.origin as Vec3d;
        const level = (mesh.userData.tile as Vector4).y;
        // More than half the tile's diagonal, plus room for its relief.
        const reach = ((Math.PI / 2) * R) / 2 ** level + 200;
        if (o.distanceTo(eye) - reach > range) continue;
        shell.position.copy(mesh.position);
        shell.visible = true;
        shown.add(shell);
      }
    }
    for (const s of this.shellsShown) if (!shown.has(s)) s.visible = false;
    this.shellsShown = shown;
    this.stats.shells = shown.size;
  }

  /**
   * Asks for the bubble's level-6 data and for the data a moving camera will
   * need in a few seconds, below what the view needs now. `ready` and `lod` are the drawn
   * selection's own: what is built already, and the threshold it was selected by.
   */
  private requestPrefetch(
    v: LodView,
    velocity: Readonly<Vec3d> | null,
    heightRange: (t: TileKey) => [number, number] | null,
    ready: (t: TileKey) => boolean,
    lod: LodOptions,
  ): void {
    const p = this.prefetch;
    if (!p.enabled) {
      this.bubbleTiles = [];
      this.bubbleKeys.clear();
      this.aheadWanted = [];
      return;
    }
    // The bubble: recomputed when the nadir has moved a tenth of its radius.
    const nadir = v.eye.clone().normalize();
    const moved = nadir.distanceTo(this.bubbleCenter) * v.radius;
    if (p.bubble !== this.bubbleRadius || moved > 0.1 * p.bubble) {
      this.bubbleCenter.copy(nadir);
      this.bubbleRadius = p.bubble;
      this.bubbleTiles = p.bubble > 0 ? tilesWithin(nadir, p.bubble, v.radius, BUBBLE_LEVEL) : [];
      this.bubbleKeys.clear();
      for (const b of this.bubbleTiles) this.bubbleKeys.add(tileKeyString(b.tile));
    }
    for (const b of this.bubbleTiles) {
      if (!this.data.has(b.tile)) this.queue.request(b.tile, bubblePriority(b.distance, p.bubble));
    }

    // The look-ahead: a selection from the predicted eye that descends wherever a tile is
    // built or its data exists, so its wanted tiles are the data a mesh there would lack.
    // A built tile counts though its data has gone: a tile with edits gives its samples up
    // once it is built (`terrainSamples`), and asking for them again at every step made the
    // same tiles forty times a second for as long as the camera moved (2027-01-01). The
    // threshold is the drawn selection's, so a cut coarsened to fit its pool asks for no
    // tile it would not build.
    const speed = velocity ? velocity.length() : 0;
    if (speed < 1 || p.aheadSeconds <= 0) {
      this.aheadWanted = [];
    } else if (this.aheadFrame++ % 4 === 0) {
      const ahead = aheadView(v, velocity!, p.aheadSeconds);
      // Tiles without meshes there are bounded by their data's heights, else the
      // planet's tallest peak would refine everything near the camera.
      const range = (t: TileKey) => heightRange(t) ?? this.dataHeightRange(t);
      const sel = selectTiles(
        ahead,
        (t) => ready(t) || this.hasData(t),
        lod,
        range,
        (t) => this.nodeError(t),
      );
      this.aheadWanted = sel.wanted;
    }
    for (const w of this.aheadWanted) this.requestData(w.tile, lookAheadPriority(w.priority));
  }

  /**
   * Displayed height range (m) of the data a mesh of t reads, padded a tenth of
   * its span and 20 m for render detail below level 6; null if not cached.
   */
  private dataHeightRange(t: TileKey): [number, number] | null {
    const d = this.paged(t)
      ? this.pages.peek(t)?.summary
      : (this.data.peek(dataTileFor(t)) ?? this.pages.peek(dataTileFor(t))?.summary);
    if (!d) return null;
    const lo = Math.max(0, d.minHeight);
    const hi = Math.max(0, d.maxHeight);
    const x = this.exaggeration;
    return [lo * x, (hi + 0.1 * (hi - lo) + 20) * x];
  }

  /**
   * A tile's lowest drawn point (m): the sea's level, or how far it has sunk at low tide. In steps
   * (`boundStep`): the bounds are kept per tile, and would be made anew each frame of an ebb.
   */
  private lowest(minHeight: number): number {
    return minHeight > 0 ? minHeight : -boundStep(this.water.low.sunk);
  }

  /** A tile's highest drawn point (m): the ground's, or the painted sea's at high tide. */
  private highest(maxHeight: number): number {
    return Math.max(boundStep(this.water.low.risen), maxHeight);
  }

  /** Whether the data a mesh of t reads is cached, without marking it used. */
  private hasData(t: TileKey): boolean {
    if (this.detailed(t)) {
      const d = dataTileFor(t);
      if (!this.sampleTiles.has(d)) return false;
      if (t.level > 0 && t.level <= MAX_BAKED_LEVEL && !this.pages.has(parentTile(t)!))
        return false;
      return !this.readsData(t) || this.data.has(d);
    }
    if (this.paged(t))
      return this.pages.has(t) && (t.level === 0 || this.pages.has(parentTile(t)!));
    if (!this.data.has(dataTileFor(t))) return false;
    return t.level === 0 || t.level > MAX_BAKED_LEVEL || this.data.has(parentTile(t)!);
  }

  /**
   * Physical terrain height (m, not exaggerated; ≤ 0 is sea) under a
   * direction, from the finest cached tile data and graded like the meshes,
   * or null if none is cached.
   */
  heightAt(dir: Readonly<Vec3d>): number | null {
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    directionToCubeFace(dir, uv);
    for (let level = MAX_BAKED_LEVEL; level >= 0; level--) {
      const size = 1 << level;
      const x = Math.min(size - 1, Math.floor(uv.u * size));
      const y = Math.min(size - 1, Math.floor(uv.v * size));
      const key = tileKey(uv.face, level, x, y);
      const data = this.data.get(key);
      if (!data) continue;
      const fx = (uv.u * size - x) * TILE_TEXELS;
      const fy = (uv.v * size - y) * TILE_TEXELS;
      const x0 = Math.min(TILE_TEXELS - 1, Math.floor(fx));
      const y0 = Math.min(TILE_TEXELS - 1, Math.floor(fy));
      const tx = fx - x0;
      const ty = fy - y0;
      const i = (y0 + TILE_BORDER) * TILE_STRIDE + x0 + TILE_BORDER;
      const h = data.height;
      const raw =
        (h[i]! * (1 - tx) + h[i + 1]! * tx) * (1 - ty) +
        (h[i + TILE_STRIDE]! * (1 - tx) + h[i + TILE_STRIDE + 1]! * tx) * ty;
      return this.world?.edits ? this.world.edits.apply(dir, raw) : raw;
    }
    return null;
  }

  /**
   * Displayed height (m, exaggerated, sea and lakes flat) of the finest surface
   * under a direction: the facets of the level-MAX_TILE_LEVEL mesh, 3 m apart (WP-2.14c), as
   * the CPU twin computes their vertices (render detail and edits included), so the walker's
   * feet are on the drawn ground. Asks for the data tile it needs; falls back to
   * `displayHeightAt` until it has loaded. The world's ground holds the fine relief whether it
   * is drawn or not (D-869); `drawn` asks for the ground as drawn, for what is placed on it.
   */
  displaySurfaceAt(dir: Readonly<Vec3d>, fetch = true, drawn = false): number | null {
    const opts = this.meshOptions(!drawn);
    if (!opts) return null;
    const t = tileForDirection(dir, MAX_TILE_LEVEL);
    const key = dataTileFor(t);
    const data = this.data.get(key);
    if (!data) {
      // Queries far from the camera (the sensors: line of sight, the ground map, the
      // elevation map) pass `fetch` false and take what is resident.
      if (fetch) this.requestDataTile(key, 1e6);
      return this.displayHeightAt(dir);
    }
    const k = tileKeyString(t) + (opts.fineRelief ? '' : '-');
    let f = this.facets.get(k);
    const lift = this.liftVersion;
    if (!f || f.data !== data || f.mode !== this.mode || f.lift !== lift) {
      if (this.facets.size >= 64) this.facets.clear();
      f = { data, mode: this.mode, lift, at: facetSampler(t, data, opts) };
      this.facets.set(k, f);
    }
    return f.at(dir) * this.exaggeration;
  }

  /**
   * The furlongs' lift under a direction (m, displayed height before exaggeration; WP-2.64a):
   * what the vertex stage adds to the finest level, unexaggerated, as `facetSampler` takes it.
   */
  private readonly finestLift = (d: Readonly<Vec3d>): number =>
    this.furlongs ? this.furlongs.liftAt(d) / Math.max(this.exaggeration, 1e-6) : 0;

  /**
   * The drawn ground before the edits (physical m) under a direction from the finest baked data
   * tile (Catmull-Rom, as the meshes read it), or null until it is resident (then it is asked
   * for): the slope the furlongs' strips run down (WP-2.64a).
   */
  private bakedGround(dir: Readonly<Vec3d>): number | null {
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    directionToCubeFace(dir, uv);
    const size = 1 << MAX_BAKED_LEVEL;
    const x = Math.min(size - 1, Math.floor(uv.u * size));
    const y = Math.min(size - 1, Math.floor(uv.v * size));
    const key = tileKey(uv.face, MAX_BAKED_LEVEL, x, y);
    const data = this.data.peek(key);
    if (!data) {
      this.requestDataTile(key, 1);
      return null;
    }
    return dataHeight(data, (uv.u * size - x) * TILE_TEXELS, (uv.v * size - y) * TILE_TEXELS);
  }

  /**
   * The true ground under a direction before and after the edits (physical m): the resident data
   * tile with the render detail at the finest level (the mesh's vertices sample this function),
   * and the one height function's edits over it; null where the data tile is not resident (it is
   * asked for). The edits' debug view reads it (WP-2.91, `?debug=edits`).
   */
  editSurfacesAt(dir: Readonly<Vec3d>): { base: number; final: number } | null {
    const opts = this.meshOptions(true);
    if (!opts) return null;
    const t = tileForDirection(dir, MAX_TILE_LEVEL);
    const key = dataTileFor(t);
    const data = this.data.get(key);
    if (!data) {
      this.requestDataTile(key, 1e6);
      return null;
    }
    const k = tileKeyString(t);
    let f = this.plainSurfaces.get(k);
    if (!f || f.data !== data) {
      if (this.plainSurfaces.size >= 256) this.plainSurfaces.clear();
      f = { data, at: surfaceSampler(t, MAX_TILE_LEVEL, data, { ...opts, edits: null }) };
      this.plainSurfaces.set(k, f);
    }
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    directionToCubeFace(dir, uv);
    const size = TILE_TEXELS * (1 << t.level);
    const base = f.at(uv.u * size - t.x * TILE_TEXELS, uv.v * size - t.y * TILE_TEXELS, dir);
    return { base, final: opts.edits ? opts.edits.apply(dir, base, f.at.high()) : base };
  }

  /**
   * The drawn surface under a direction (m, displayed): the finest facets (`displaySurfaceAt`)
   * plus the snow's depth the vertex stage lifts them by there (`snowDepthAt`), for the cameras'
   * clearance (WP-2.47). The ground and the walker's feet stay on `displaySurfaceAt` (D-251).
   */
  drawnSurfaceAt(dir: Readonly<Vec3d>): number | null {
    const g = this.displaySurfaceAt(dir, true, true);
    return g === null ? null : g + this.snowDepthAt(dir, g);
  }

  /**
   * The snow's depth (m) the vertex stage draws over the ground under a direction (WP-2.45's
   * `LandShading.snowDepth`, its CPU twin `snowDepthAt` of snowDepth.ts, WP-2.47), from the same
   * inputs: the climate texel, the habitability, the roads' lists, the biome's color at the
   * nearest data sample, the ground's height `ground` (displayed m; the finest facets' by
   * default), its normal from the facets a vertex apart, and the distance from the last frame's
   * eye. 0 where the terrain is not drawn as the shared grid (no lift), beyond the depth's
   * range, or until the data tile is resident. Five facet samples and two noise sums: cheap
   * enough for a few dozen calls a frame.
   */
  snowDepthAt(dir: Readonly<Vec3d>, ground?: number | null): number {
    const w = this.world;
    if (!w || !this.cut) return 0;
    const s = snowParamsOf(this.land, this.snowParams);
    if (!(s.enabled * s.depthScale > 0)) return 0;
    const R = w.radius;
    const u = this.snowScratch.up.copy(dir).normalize();
    const pos = this.snowScratch.pos;
    if (ground === undefined || ground === null) {
      // Far from the eye (an orbit view) by the coarse ground, before the facets are asked.
      pos.copy(u).scale(R + (this.displayHeightAt(u) ?? 0));
      if (pos.distanceTo(this.lastEye) > SNOW_DEPTH.range[1] + 500) return 0;
    }
    const g = ground ?? this.displaySurfaceAt(u, false, true);
    if (g === null) return 0;
    const x = this.exaggeration;
    pos.copy(u).scale(R + g);
    const distance = pos.distanceTo(this.lastEye);
    if (distance >= SNOW_DEPTH.range[1]) return 0;
    const height = g / x;
    if (height <= 0.5) return 0;
    // The normal from the facets a vertex to each side (true scale), as the smooth normal is.
    const { east, north } = localFrame(u);
    const step = vertexSpacing(MAX_TILE_LEVEL, R);
    const p = this.snowScratch.probe;
    const at = (e: number, n: number): number => {
      p.copy(u)
        .addScaled(east, e / R)
        .addScaled(north, n / R)
        .normalize();
      return (this.displaySurfaceAt(p, false, true) ?? g) / x;
    };
    const ge = (at(step, 0) - at(-step, 0)) / (2 * step);
    const gn = (at(0, step) - at(0, -step)) / (2 * step);
    const normal = this.snowScratch.normal
      .copy(u)
      .addScaled(east, -ge)
      .addScaled(north, -gn)
      .normalize();
    const infra = w.infra;
    return snowDepthAt(
      {
        distance,
        dir: u,
        height,
        normal,
        albedo: this.albedoAt(u, height),
        wrapped: [wrapWave(pos.x), wrapWave(pos.y), wrapWave(pos.z)],
        climate: this.climate.sampleAt(u, this.snowScratch.climate),
        hollow: this.hollowAt(u),
        settled: infra ? habitabilityAt(infra.habitability, infra.habitabilityResolution, u) : 0,
        roadGap: () => this.roadGapAt(u),
      },
      s,
    );
  }

  /** The finest tile's surface `hollowAt` read last. */
  private hollowOf: { key: string; data: TileData; version: number; at: SurfaceSampler } | null =
    null;

  /** How far the ground lies in a hollow at a direction, as the finest vertices hold it. */
  private hollowAt(dir: Readonly<Vec3d>): number {
    const opts = this.meshOptions();
    const t = tileForDirection(dir, MAX_TILE_LEVEL);
    const data = this.data.get(dataTileFor(t));
    if (!opts || !data) return 0;
    const key = tileKeyString(t);
    const o = this.hollowOf;
    if (!o || o.key !== key || o.data !== data || o.version !== this.liftVersion)
      this.hollowOf = {
        key,
        data,
        version: this.liftVersion,
        at: surfaceSampler(t, t.level, data, opts),
      };
    const uv = directionToCubeFace(dir);
    const n = 1 << t.level;
    return this.hollowOf!.at.hollow(
      (uv.u * n - t.x) * TILE_TEXELS,
      (uv.v * n - t.y) * TILE_TEXELS,
      dir,
    );
  }

  /** The eye of the last frame drawn (`update`): the snow's depth fades with distance from it. */
  private readonly lastEye = new Vec3d();
  /** Where the eye was when the settlements near it were looked up (`townsNear`). */
  private readonly townEye = new Vec3d(Infinity, 0, 0);
  /** The LandShading uniforms `snowDepthAt` reads, and its scratch. */
  private readonly snowParams: Partial<SnowParams> = {};
  private readonly snowScratch = {
    up: new Vec3d(),
    pos: new Vec3d(),
    probe: new Vec3d(),
    normal: new Vec3d(),
    climate: new Float32Array(4),
  };

  /**
   * The biome's color (linear) at the data sample nearest a direction, as the vertices take it
   * (`colorFor`), for the ice sheet's bed; mid gray until the data tile is resident.
   */
  private albedoAt(dir: Readonly<Vec3d>, height: number): [number, number, number] {
    const opts = this.meshOptions();
    const t = tileForDirection(dir, MAX_TILE_LEVEL);
    const data = this.data.get(dataTileFor(t));
    if (!opts || !data) return [0.2, 0.2, 0.2];
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    directionToCubeFace(dir, uv);
    const size = TILE_TEXELS * (1 << t.level);
    const [fx, fy] = mapSample(
      t,
      data.key,
      uv.u * size - t.x * TILE_TEXELS,
      uv.v * size - t.y * TILE_TEXELS,
    );
    const lim = TILE_TEXELS + TILE_BORDER - 1;
    const sx = Math.min(lim, Math.max(-TILE_BORDER, Math.round(fx)));
    const sy = Math.min(lim, Math.max(-TILE_BORDER, Math.round(fy)));
    const m = data.material[(sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER]!;
    const rgb = colorFor(opts.mode, height, m, t.level, false, opts.reliefScale);
    return [srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2])];
  }

  /**
   * Meters from a direction to the nearest road's edge (`RoadShading.gap` on the CPU), from the
   * list the finest meshes loop over; 1e6 with none.
   */
  private roadGapAt(dir: Readonly<Vec3d>): number {
    const roads = this.roads;
    const w = this.world;
    if (!roads || !w) return 1e6;
    const { start, count } = roads.rangeFor(tileForDirection(dir, MAX_TILE_LEVEL));
    const seg = roads.segments;
    let nearest = 1e6;
    for (let k = 0; k < count; k++) {
      const o = roads.lists[start + k]! * 8;
      const ax = seg[o]!;
      const ay = seg[o + 1]!;
      const az = seg[o + 2]!;
      const abx = seg[o + 4]! - ax;
      const aby = seg[o + 5]! - ay;
      const abz = seg[o + 6]! - az;
      const t = Math.min(
        1,
        Math.max(
          0,
          ((dir.x - ax) * abx + (dir.y - ay) * aby + (dir.z - az) * abz) /
            Math.max(abx * abx + aby * aby + abz * abz, 1e-20),
        ),
      );
      const d =
        Math.hypot(dir.x - ax - abx * t, dir.y - ay - aby * t, dir.z - az - abz * t) * w.radius;
      const wa = seg[o + 3]!;
      const code = Math.floor(Math.abs(wa) / SEGMENT_CODE_STRIDE);
      const half = Math.abs(wa + (seg[o + 7]! - wa) * t) - code * SEGMENT_CODE_STRIDE;
      nearest = Math.min(nearest, d - half);
    }
    return nearest;
  }

  /** The unedited surface's samplers of the finest tiles the edits' debug view read lately. */
  private readonly plainSurfaces = new Map<string, { data: TileData; at: SurfaceSampler }>();
  /**
   * Changes when the furlongs' lift does (WP-2.64a): the lift is in the facets, so what keeps them
   * follows the furlongs' table and the exaggeration, and the fine relief's scales (D-895); and
   * when a settlement's ground joins the edits (`TerrainEdits.version`).
   */
  get liftVersion(): number {
    const band = (this.world?.fineRelief?.version ?? 0) * 1e12;
    const settled = (this.world?.edits?.version ?? 0) * 1e6;
    return band + settled + (this.furlongs ? this.furlongs.version * 1e6 + this.exaggeration : 0);
  }
  /** The finest tiles' facet samplers the walker and the cameras stood on lately (displaySurfaceAt). */
  private readonly facets = new Map<
    string,
    { data: TileData; mode: TileViewMode; lift: number; at: (d: Readonly<Vec3d>) => number }
  >();

  /**
   * What stands on the ground under a direction: the forest density (0..1, the
   * data tile's, as the forest layer reads it) and whether it is water (sea or lake), or
   * null until the data tile is resident (it is asked for).
   */
  groundAt(dir: Readonly<Vec3d>): { forest: number; water: boolean } | null {
    const opts = this.meshOptions();
    if (!opts) return null;
    const t = tileForDirection(dir, MAX_TILE_LEVEL);
    const key = dataTileFor(t);
    const data = this.data.get(key);
    if (!data) {
      this.requestDataTile(key, 1e6);
      return null;
    }
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    directionToCubeFace(dir, uv);
    const size = TILE_TEXELS * (1 << t.level);
    const sx = uv.u * size - t.x * TILE_TEXELS;
    const sy = uv.v * size - t.y * TILE_TEXELS;
    const h = surfaceSampler(t, t.level, data, opts)(sx, sy, dir);
    const lake = lakeSampler(t, data)(sx, sy);
    const [fx, fy] = mapSample(t, data.key, sx, sy);
    const lim = TILE_TEXELS + TILE_BORDER - 1;
    const x = Math.min(lim, Math.max(-TILE_BORDER, Math.round(fx)));
    const y = Math.min(lim, Math.max(-TILE_BORDER, Math.round(fy)));
    const m = data.material[(y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER]!;
    return { forest: (m >>> 24) / 255, water: h <= 0 || lake > h };
  }

  /** Displayed height (m, exaggerated, sea flat at 0) under a direction, or null. */
  displayHeightAt(dir: Readonly<Vec3d>): number | null {
    const h = this.heightAt(dir);
    return h === null ? null : Math.max(0, h) * this.exaggeration;
  }

  /** For debugging: string keys of the meshes drawn last frame. */
  drawnKeys(): string[] {
    if (this.cut) return this.cutDrawn.map((l) => tileKeyString(l.tile));
    const out: string[] = [];
    for (const e of this.meshes.values()) if (e.value.visible) out.push(tileKeyString(e.tile));
    return out;
  }

  /** Whether the terrain is drawn as the CDLOD cut's shared grid (WP-2.13c). */
  get drawsCut(): boolean {
    return this.cut !== null;
  }

  /**
   * The shared grid's leaves drawn last frame (with the previous frame's morphs: the drawn
   * surface without the last step of the morph), for the benchmark's checks.
   */
  drawnLeaves(previous = false): readonly CutLeaf[] {
    return previous ? this.cutDrawnPrevious : this.cutDrawn;
  }

  /** A drawn leaf's lowest displayed height (m, before exaggeration), for the crack check. */
  leafMinHeight(t: TileKey): number | null {
    return this.slots.peek(t)?.minHeight ?? null;
  }

  /**
   * Draws `leaves` (with their morphs) in place of the cut's, until `restore` (the benchmark's
   * checks): what an earlier frame drew, from this frame's eye. Leaves without a slot are left out.
   */
  showLeaves(leaves: readonly CutLeaf[]): void {
    if (this.cut) this.writeTerrain(leaves, this.cut);
  }

  /** Each face's anchor for an eye: where the shared grid's vertices are drawn from (WP-2.13c). */
  placeFrames(eye: Readonly<Vec3d>): void {
    // The paint's frame moves with the anchors, so a picture drawn with last frame's leaves
    // from this eye (the benchmark's pop check) paints as this frame does.
    this.placePaint(eye);
    const c = this.cut;
    if (!c || !this.world) return;
    const fa = c.buffers.frames.array as Float32Array;
    faceFrames(eye, this.world.radius, WAVE_PERIOD).forEach((fr, f) => {
      fa.set(
        [fr.u, fr.v, 0, 0, fr.rel.x, fr.rel.y, fr.rel.z, 0, fr.wrap.x, fr.wrap.y, fr.wrap.z, 0],
        f * FRAME_VEC4S * 4,
      );
    });
    c.buffers.frames.needsUpdate = true;
  }

  /** The paint's frame for this eye, pivoting on the ground under it (D-244), from the cached data. */
  private placePaint(eye: Readonly<Vec3d>): void {
    if (!this.world) return;
    if (sagaStudy.compiled) this.placeDeepAir(eye);
    this.land.bloom.choose(eye, this.world.radius);
    const under = this.heightAt(eye);
    this.paint.setEye(
      eye,
      this.world.radius,
      under === null ? undefined : this.world.radius + Math.max(under, 0) * this.exaggeration,
    );
  }

  /**
   * The painted saga's deep air (WP-2.49's prototype): its fog pools below the mean ground
   * within 10 km of the eye, from the cached data (the center and rings at 2, 5 and 10 km;
   * the sea counts at its level).
   */
  private placeDeepAir(eye: Readonly<Vec3d>): void {
    const R = this.world!.radius;
    const up = new Vec3d().copy(eye).normalize();
    const east = new Vec3d(0, 1, 0).cross(up);
    if (east.length() < 1e-6) east.set(1, 0, 0);
    east.addScaled(up, -east.dot(up)).normalize();
    const north = new Vec3d().copy(up).cross(east);
    const q = new Vec3d();
    let sum = 0;
    let n = 0;
    const add = (d: Readonly<Vec3d>) => {
      const h = this.heightAt(d);
      if (h === null) return;
      sum += Math.max(h, 0);
      n++;
    };
    add(up);
    for (const r of [2000, 5000, 10_000])
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        add(
          q
            .copy(up)
            .addScaled(east, (r / R) * Math.sin(a))
            .addScaled(north, (r / R) * Math.cos(a))
            .normalize(),
        );
      }
    if (n > 0) this.lighting.atmosphere.deep.base.value = (sum / n) * this.exaggeration;
  }

  /**
   * The shared grid's terrain draws, for the benchmark's checks (empty while meshes draw it):
   * the leaves without a tunnel mouth and those with one (WP-2.14a).
   */
  get cutMeshes(): Mesh[] {
    return this.cut ? [this.cutTerrain, this.cutMouth] : [];
  }

  /** Every draw of the shared grid. */
  private cutDraws(): Mesh[] {
    return [this.cutTerrain, this.cutShell, this.cutDepth, this.cutMouth, this.cutMouthDepth];
  }

  /** The canopy shell's draw of the shared grid (null while meshes draw it). */
  get cutShellMesh(): Mesh | null {
    return this.cut ? this.cutShell : null;
  }

  /** The shared grid's state for a world: the slot pool and the instance and frame buffers. */
  private createCut(world: TerrainWorld): CutState {
    const device = world.synth.gpu.device;
    const capacity = Math.max(
      64,
      Math.min(
        this.pools.terrainSlots,
        Math.floor(device.limits.maxStorageBufferBindingSize / SLOT_BYTES),
      ),
    );
    const pool = device.createBuffer({
      label: 'terrain.slots',
      size: capacity * SLOT_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    // A stand-in array: three binds the pool's own buffer and never uploads this.
    const poolAttr = new StorageBufferAttribute(new Uint32Array(4), 1);
    this.adoptBuffer!(poolAttr, pool);
    const frames = new StorageBufferAttribute(new Float32Array(6 * FRAME_VEC4S * 4), 4);
    const instances = () =>
      new StorageBufferAttribute(new Float32Array(MAX_INSTANCES * INSTANCE_VEC4S * 4), 4);
    this.slots.budgetBytes = (capacity - 2 * BATCH) * SLOT_BYTES;
    this.fit = 1;
    return {
      device,
      pool,
      capacity,
      free: Array.from({ length: capacity }, (_, i) => capacity - 1 - i),
      buffers: { instances: instances(), frames, pool: poolAttr },
      mouthBuffers: { instances: instances(), frames, pool: poolAttr },
      shellBuffers: { instances: instances(), frames, pool: poolAttr },
    };
  }

  private disposeCut(): void {
    if (!this.cut) return;
    this.cut.pool.destroy();
    this.cut = null;
    this.cutDrawn = [];
    this.cutDrawnPrevious = [];
  }

  /**
   * Builds tile t's slot: from pages or by the detail kernel on the GPU, or on the CPU and
   * uploaded; with `wait` it joins `fresh` instead of the drawn slots.
   */
  private buildSlot(t: TileKey, c: CutState, wait = false): boolean {
    const w = this.world;
    if (!w || c.free.length === 0) return false;
    let entry: Pick<SlotEntry, 'minHeight' | 'maxHeight' | 'forestMax'>;
    let write: (slot: number) => void;
    if (this.detailed(t)) {
      const src = this.detailSources(t);
      const kernel = this.detailKernel;
      if (!src || !kernel) return false;
      // Until the kernel's summary is back: the parent's range, widened for the finer detail
      // and the edits, and a forest the shell assumes may be there.
      const parent = t.level > 0 ? this.slots.peek(parentTile(t)!) : undefined;
      const range = parent
        ? [parent.minHeight, parent.maxHeight]
        : (this.dataHeightRange(t)?.map((x) => x / this.exaggeration) ?? [0, 9000]);
      entry = {
        minHeight: Math.max(0, range[0]! - 50),
        maxHeight: range[1]! + 50,
        forestMax: parent?.forestMax ?? 1,
      };
      const lanes = this.lanesFor(t)
        ? canopyLanes(t, w.radius, this.meshOptions()!.canopyClear ?? null, (i, j) => {
            const [fx, fy] = mapSample(t, src.data!.key, i * 4, j * 4);
            const x = Math.min(TILE_TEXELS, Math.max(0, Math.round(fx)));
            const y = Math.min(TILE_TEXELS, Math.max(0, Math.round(fy)));
            return (
              src.data!.material[(y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER]! >>> 24 > 0
            );
          })
        : null;
      write = (slot) => {
        void kernel
          .build(
            t,
            {
              dataKey: dataTileFor(t),
              dataSlot: src.dataSlot,
              parentPage: src.parentPage,
              data: src.data,
            },
            c.pool,
            slot * SLOT_WORDS,
            lanes,
          )
          .then((sum) => {
            made.minHeight = sum.minHeight;
            made.maxHeight = sum.maxHeight;
            made.forestMax = sum.forestMax;
          });
      };
      this.stats.detailMeshes++;
    } else if (this.paged(t)) {
      const src = this.pageSources(t);
      if (!src || !this.kernel) return false;
      const own = src.own.summary;
      let minH = own.minHeight;
      let maxH = own.maxHeight;
      if (t.level > 0) {
        const [lo, hi] = src.parent.summary.quadrant[(t.y & 1) * 2 + (t.x & 1)]!;
        minH = Math.min(minH, lo);
        maxH = Math.max(maxH, hi);
      }
      entry = { minHeight: minH, maxHeight: maxH, forestMax: own.forestMax };
      write = (slot) =>
        this.kernel!.build(t, src.own.page, src.parent.page, c.pool, slot * SLOT_WORDS);
      this.stats.gpuMeshes++;
    } else {
      const src = this.sources(t);
      if (!src) return false;
      const m = buildTileMesh(t, src, { ...this.meshOptions()!, lakeShore: true });
      let forestMax = 0;
      for (let v = 0; v < m.forest.length; v++) forestMax = Math.max(forestMax, m.forest[v]!);
      if (t.level <= MAX_BAKED_LEVEL && !this.errors.has(tileNumber(t)))
        this.noteError(t, dataTileError(src.data));
      entry = {
        minHeight: m.minHeight,
        maxHeight: m.maxHeight,
        forestMax: this.mode === 'biome' ? forestMax : 0,
      };
      const data = packCutVertices(m);
      write = (slot) => c.device.queue.writeBuffer(c.pool, slot * SLOT_BYTES, data);
      this.stats.cpuMeshes++;
    }
    const slot = c.free.pop()!;
    const range = (r: { start: number; count: number } | null | undefined) => [
      r?.start ?? 0,
      r?.count ?? 0,
    ];
    const made: SlotEntry = {
      ...entry,
      slot,
      operators: w.edits?.stack.operatorCount ?? 0,
      stale: false,
      origin: tileSampleDirection(t, TILE_TEXELS / 2, TILE_TEXELS / 2).scale(w.radius),
      ranges: [
        ...range(this.planned ? this.planned.acquire(t) : this.rivers?.rangeFor(t)),
        ...range(this.roads?.rangeFor(t)),
        ...range(this.tunnels?.rangeFor(t)),
        ...range(this.lights?.rangeFor(t)),
        ...range(this.pathAll?.rangeFor(t)),
        this.riverSpacing(t),
      ],
    };
    write(slot);
    if (wait) this.fresh.set(tileKeyString(t), { tile: t, entry: made });
    else this.slots.set(t, made, SLOT_BYTES);
    return true;
  }

  /**
   * Writes the terrain's leaves into its two draws: those whose tile holds a tunnel mouth into
   * the draw that opens them, the rest into the draw without the discard (WP-2.14a). Returns
   * the leaves drawn.
   */
  private writeTerrain(leaves: readonly CutLeaf[], c: CutState): number {
    this.updateOpenings(leaves);
    const plain: CutLeaf[] = [];
    const mouths: CutLeaf[] = [];
    const tables = this.tunnels;
    for (const l of leaves) {
      const e = this.slots.peek(l.tile);
      // ranges: river, road, tunnel (start, count), light, path; the tunnel count is the
      // sixth. Only a leaf whose list holds an open opening pays for the discard (WP-2.35a).
      if (
        e &&
        tables &&
        e.ranges[5]! > 0 &&
        this.mouthHoles &&
        tables.anyOpen({ start: e.ranges[4]!, count: e.ranges[5]! })
      )
        mouths.push(l);
      else plain.push(l);
    }
    const n = this.writeInstances(plain, this.cutTerrain, c.buffers);
    const m = this.writeInstances(mouths, this.cutMouth, c.mouthBuffers);
    this.stats.mouthLeaves = m;
    // The lists' lengths (ranges: river, road, tunnel, light, path as start and count).
    const s = this.stats.lists;
    s.riverMax = s.roadMax = s.lightMax = s.riverMean = s.roadMean = s.lightMean = 0;
    let counted = 0;
    for (const l of leaves) {
      const e = this.slots.peek(l.tile);
      if (!e) continue;
      counted++;
      s.riverMax = Math.max(s.riverMax, e.ranges[1]!);
      s.roadMax = Math.max(s.roadMax, e.ranges[3]!);
      s.lightMax = Math.max(s.lightMax, e.ranges[7]!);
      s.riverMean += e.ranges[1]!;
      s.roadMean += e.ranges[3]!;
      s.lightMean += e.ranges[7]!;
    }
    if (counted) {
      s.riverMean /= counted;
      s.roadMean /= counted;
      s.lightMean /= counted;
    }
    return n + m;
  }

  /** Writes `leaves` into an instance buffer and sets the draw's count. */
  private writeInstances(leaves: readonly CutLeaf[], mesh: Mesh, buffers: CutBuffers): number {
    const attr = buffers.instances;
    const a = attr.array as Float32Array;
    const per = INSTANCE_VEC4S * 4;
    const { flood, risen } = this.water.low;
    const radius = this.world?.radius ?? 0;
    let k = 0;
    for (const leaf of leaves) {
      if (k >= MAX_INSTANCES) break;
      const e = this.slots.get(leaf.tile);
      if (!e) continue;
      const o = k * per;
      const t = leaf.tile;
      const coarser = leaf.coarser.reduce((m, x, i) => m | ((x ? 1 : 0) << i), 0);
      // The tide's rise ends some way off: tiles past it need not ask where it gets to.
      const near = LOW_SEA.range[1] + TILE_SEGMENTS * vertexSpacing(t.level, radius);
      const wet =
        flood &&
        risen > 0 &&
        e.minHeight < risen &&
        e.origin.distanceTo(this.lastEye) < near + risen
          ? flood.tile(t)
          : 0;
      a.set([t.face, t.level, t.x, t.y, e.slot, leaf.morph, coarser, wet], o);
      a.set(leaf.edges, o + 8);
      a.set(leaf.corners, o + 12);
      a.set(e.ranges, o + 16);
      k++;
    }
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, Math.max(1, k) * per);
    attr.needsUpdate = true;
    (mesh.geometry as InstancedBufferGeometry).instanceCount = k;
    mesh.visible = k > 0;
    return k;
  }

  /**
   * Asks for the data of every level over the ground under the eye at once, before all else in view:
   * the cut comes to a level only once the one above it is drawn, so that a new place took a round
   * trip to the GPU a level.
   */
  private requestUnder(v: LodView): void {
    const at = v.eye.clone().normalize();
    if (v.eye.length() - v.radius > UNDER.height) return;
    for (let level = 1; level <= MAX_BAKED_LEVEL; level++) {
      const under = tileForDirection(at, level);
      // The four of a parent come together: it splits once all are there.
      for (let k = 0; k < 4; k++) {
        const t = tileKey(under.face, level, (under.x & ~1) + (k & 1), (under.y & ~1) + (k >> 1));
        if (!this.slots.has(t) && !this.canBuild(t)) this.requestData(t, UNDER.priority - level);
      }
    }
  }

  /** The wanted tiles as they are built: the largest error first, and in a hurry the nearest. */
  private inOrder(v: LodView, wanted: CutResult['wanted']): CutResult['wanted'] {
    if (!this.hurried) return [...wanted].sort((a, b) => b.priority - a.priority);
    const at = v.eye.clone().normalize();
    const off = (t: TileKey) => {
      const { c, angle } = tileCap(t);
      return Math.max(0, c.distanceTo(at) - angle);
    };
    return wanted
      .map((w) => ({ w, off: off(w.tile) }))
      .sort((a, b) => a.off - b.off || b.w.priority - a.w.priority)
      .map(({ w }) => w);
  }

  /**
   * Whether the kernel of the fine tiles is still compiling, and they wait for it (`detailWaits`):
   * the ground is coarse until then, however long that takes.
   */
  get compiling(): boolean {
    return this.detailPending && this.detailWaits && this.cut !== null && this.mode === 'biome';
  }

  /** Notes how the ground within `NEAR` of the eye stands after the frame's cut. */
  private watchNear(v: LodView, r: CutResult): void {
    const at = v.eye.clone().normalize();
    const near = (t: TileKey): boolean => {
      const { c, angle } = tileCap(t);
      return c.distanceTo(at) < angle + NEAR / v.radius;
    };
    this.nearMissing =
      r.wanted.some((w) => near(w.tile) && !this.slots.has(w.tile)) ||
      (this.refreshing && [...this.slots.values()].some((s) => s.value.stale && near(s.tile)));
    // In a hurry a morph is at its end at once, and follows a body that moves under the cover.
    const morph = (l: CutLeaf) => (this.hurried ? '' : l.morph.toFixed(2));
    const drawn = r.draw
      .filter((l) => near(l.tile))
      .map((l) => `${tileKeyString(l.tile)} ${this.slots.peek(l.tile)?.slot} ${morph(l)}`)
      .sort()
      .join();
    const waits = this.nearMissing || r.waiting.some(near);
    this.nearStill = drawn === this.nearDrawn && !waits ? this.nearStill + 1 : 0;
    this.nearDrawn = drawn;
    this.nearAt.copy(at);
  }

  /**
   * Whether the ground drawn within `NEAR` of `d`, where the eye stood last frame, is what stays there: every
   * tile in at the level the view asks for, none on its way to new ground, and none changed for a
   * few frames.
   */
  standsAt(d: Readonly<Vec3d>): boolean {
    const w = this.world;
    if (!w || !this.data.peek(tileForDirection(d, MAX_BAKED_LEVEL))) return false;
    if (!this.cut) return true;
    return this.nearAt.distanceTo(d) * w.radius < NEAR && this.nearStill >= STILL;
  }

  /** The frame for the CDLOD cut: select, build slots, request data, write the instances. */
  private updateCut(view: TerrainView, v: LodView, c: CutState): void {
    this.slots.beginFrame();
    const x = this.exaggeration;
    const ready = (t: TileKey) => this.slots.has(t);
    // One pair for every answer: the cut and the look-ahead read it before they ask again.
    const pair = this.cutRange;
    const heightRange = (t: TileKey): [number, number] | null => {
      const e = this.slots.peek(t);
      if (!e) return null;
      pair[0] = this.lowest(e.minHeight) * x;
      pair[1] = this.highest(e.maxHeight) * x;
      return pair;
    };
    const nodeError = (t: TileKey) => this.nodeError(t);
    this.lodCut.rate = this.geomorph ? MORPH_RATE : Infinity;
    const lod =
      this.fit > 1 ? { ...this.lod, sseThreshold: this.lod.sseThreshold * this.fit } : this.lod;
    // Under a cover the view is a still one: it goes as far as its tiles allow in one frame.
    const dt = this.hurried ? 0 : (view.dt ?? 0);
    const r = this.lodCut.update(v, lod, ready, dt, heightRange, nodeError);
    // Build wanted slots whose data is cached, best first, within the frame's build budget.
    const lease = layerLease(this.builds, this.ownBuilds, this.buildBudgetMs, 'terrain');
    let waiting = 0;
    this.refreshSlots(lease, c);
    this.requestUnder(v);
    for (const w of this.inOrder(v, r.wanted)) {
      if (this.slots.has(w.tile) || this.fresh.has(tileKeyString(w.tile))) continue;
      if (this.canBuild(w.tile)) {
        if (lease.next()) this.buildSlot(w.tile, c, this.waitsForFresh(w.tile));
      } else {
        this.requestData(w.tile, w.priority);
        waiting++;
      }
    }
    this.renew(r.keep, ready, lease, (t) => this.buildSlot(t, c));
    lease.close();
    this.watchNear(v, r);
    this.requestPrefetch(v, view.velocity ?? null, heightRange, ready, lod);
    for (const k of r.keep) this.slots.get(k);
    if (this.pools.terrainYields || this.world?.synth.bigForms) {
      // A small pool, or a world whose big forms ask for many tiles (WP-2.155): the tiles that
      // wait for their siblings stay, and the selection coarsens where the cut outgrows it.
      for (const h of r.held) this.slots.get(h);
      const needed = r.keep.length + r.held.length + r.wanted.length + this.fresh.size;
      this.fit = fitSelection(this.fit, needed, c.capacity - 2 * BATCH);
    }
    // The roots' slots, before anything can be drawn.
    for (let f = 0; f < 6; f++) {
      const root = tileKey(f as CubeFace, 0, 0, 0);
      if (!this.slots.has(root)) {
        if (this.canBuild(root)) this.buildSlot(root, c);
        else this.requestData(root, Infinity);
      }
    }

    // The instances: the terrain, its depth twin and the canopy shell over forested leaves.
    const drawn = this.writeTerrain(r.draw, c);
    this.cutDrawn = r.draw;
    this.cutDrawnPrevious = r.drawPrevious;
    this.cutTerrain.renderOrder = this.terrainLast || this.prepass ? 1 : 0;
    this.cutMouth.renderOrder = this.cutTerrain.renderOrder;
    this.cutDepth.visible = this.prepass && this.cutTerrain.visible;
    this.cutMouthDepth.visible = this.prepass && this.cutMouth.visible;
    const shellOn = this.canopy.enabled.value > 0 && this.mode === 'biome';
    const range = this.canopy.range.value;
    const R = v.radius;
    const forested = shellOn
      ? r.draw.filter((l) => {
          const e = this.slots.peek(l.tile);
          if (!e || e.forestMax < CANOPY_THRESHOLD) return false;
          // More than half the tile's diagonal, plus room for its relief.
          const reach = ((Math.PI / 2) * R) / 2 ** l.tile.level + 200;
          return e.origin.distanceTo(view.eye) - reach <= range;
        })
      : [];
    const shells = this.writeInstances(forested, this.cutShell, c.shellBuffers);
    this.placeFrames(view.eye);

    this.loadBatch();
    this.queue.beginFrame();
    this.pageQueue.beginFrame();
    this.sampleQueue.beginFrame();
    // The slots that wait take room of the pool too.
    this.slots.budgetBytes = (c.capacity - 2 * BATCH - this.fresh.size) * SLOT_BYTES;
    this.slots.evict();
    this.pages.evict();
    this.sampleTiles.evict();
    this.data.evict((t) => t.level === BUBBLE_LEVEL && this.bubbleKeys.has(tileKeyString(t)));

    const s = this.stats;
    s.drawn = drawn;
    s.dataTiles = this.data.size;
    s.meshes = this.slots.size;
    s.generated = this.generated;
    s.pending = this.inFlight.size;
    s.pages = this.pages.size;
    s.samples = this.sampleTiles.size;
    s.deepest = r.draw.reduce((m, l) => Math.max(m, l.tile.level), 0);
    s.visited = r.visited;
    s.waiting = waiting;
    s.settling = r.settling;
    s.shells = shells;
    s.bubble = this.bubbleTiles.length;
    s.bubbleReady = this.bubbleTiles.filter((b) => this.data.has(b.tile)).length;
    s.ahead = this.aheadWanted.length;
    this.measureTriangles(r.draw, v);
  }

  /**
   * The drawn leaves' triangles by their size on screen (`stats.triangleSize`, WP-2.48): each
   * leaf's four corners at its mean height projected through the view, the quad's area in pixels
   * shared among its TILE_SEGMENTS² × 2 triangles. Leaves reaching behind the eye count as large.
   */
  private measureTriangles(leaves: readonly CutLeaf[], v: LodView): void {
    const out = this.stats.triangleSize;
    out.under1 = out.under4 = out.inView = 0;
    const right = new Vec3d().copy(v.forward).cross(v.up).normalize();
    const up = new Vec3d().copy(right).cross(v.forward).normalize();
    const f = v.viewportHeight / 2 / Math.tan(v.fovY / 2);
    const rel = new Vec3d();
    const xs = [0, 0, 0, 0];
    const ys = [0, 0, 0, 0];
    const per = TILE_SEGMENTS * TILE_SEGMENTS * 2;
    let total = 0;
    let small1 = 0;
    let small4 = 0;
    for (const l of leaves) {
      const e = this.slots.peek(l.tile);
      if (!e) continue;
      const r = v.radius + ((e.minHeight + e.maxHeight) / 2) * v.exaggeration;
      let behind = false;
      const corners = [
        [0, 0],
        [TILE_TEXELS, 0],
        [TILE_TEXELS, TILE_TEXELS],
        [0, TILE_TEXELS],
      ];
      for (let k = 0; k < 4; k++) {
        rel
          .copy(tileSampleDirection(l.tile, corners[k]![0]!, corners[k]![1]!))
          .scale(r)
          .sub(v.eye);
        const z = rel.dot(v.forward);
        if (z < 1) {
          behind = true;
          break;
        }
        xs[k] = (rel.dot(right) / z) * f;
        ys[k] = (rel.dot(up) / z) * f;
      }
      total += per;
      if (behind) continue;
      let area = 0;
      for (let k = 0; k < 4; k++) area += xs[k]! * ys[(k + 1) % 4]! - xs[(k + 1) % 4]! * ys[k]!;
      const each = Math.abs(area) / 2 / per;
      if (each < 1) small1 += per;
      if (each < 4) small4 += per;
    }
    out.inView = total;
    out.under1 = total ? small1 / total : 0;
    out.under4 = total ? small4 / total : 0;
  }

  dispose(): void {
    this.setWorld(null);
    this.material.dispose();
    this.shellMaterial.dispose();
    this.depthMaterial.dispose();
    this.mouthMaterial.dispose();
    this.mouthDepthMaterial.dispose();
    this.paint.dispose();
    this.land.rockPaint.dispose();
  }
}
