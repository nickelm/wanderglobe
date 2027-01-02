/**
 * The grass carpet's layer as it was before its field kept its nodes in place (`grassLayer.ts` up
 * to 2027-01-01, whole and unchanged but for its imports' paths): the patch copied at every
 * shift, the shells' lattice meters as a vertex attribute, the nodes row by row in the buffers.
 * Kept for the tests alone: `gpu/grassSlots.test.ts` draws the same nodes through this layer's
 * materials and today's and holds the two pictures equal. When the carpet's picture is changed
 * on purpose (its materials, its roots' pass), that comparison has done its work: delete it and
 * this file with it. The text below is the old file's.
 */
/**
 * The grass carpet (WP-2.49, P-037): grass thick enough to hide the ground near the camera,
 * moving in the weather's wind. On by default since D-332 (2026-12-06), as the mix (G1 clumps
 * near, G2 shells beyond) with the kinds by climate; the study's other treatments stay for
 * comparison: `mode` 'off' builds nothing and draws nothing, and the render preview's `GRASS`
 * and `TREATMENTS`, the app's `?grass=` and the debug panel pick one; the benches switch it off
 * as the layer `grass` (`OFF=grass`, `?benchOff=grass`) and on as their trials. WP-2.33 (D-118)
 * is its eventual home, with a model per kind (D-306); this is the study's carpet, revised after
 * Niklas's review (2026-12-06; WP-2.49's Built note, _Fixes after review_).
 *
 * - **The field.** A patch round the eye's ground point on a 1 m lattice of the cube face, its
 *   nodes the ground's facts as the terrain's vertices hold them: the height on the finest
 *   facets (`displaySurfaceAt`, where the walker stands), the biome's color with the zone's
 *   shift, the forest's density, the landform's masks, the habitability, the slope, and what
 *   keeps grass off whatever the ground's look (water, roads, a planned town's streets and
 *   buildings; its greens and parks take grass). The lattice stays put as the eye moves: when
 *   the eye has moved FIELD_STEP, the patch shifts, keeps the nodes it already has and
 *   computes the new ones, nearest first, FIELD_BUDGET_MS of them a frame (and the whole patch
 *   again every FIELD_REFRESH seconds, for towns planned since), so a rebuild never stalls a
 *   frame (D-275; the G14's frames over 10 ms of CPU were the old rebuilds).
 * - **The roots on the GPU.** A compute pass evaluates every node as the terrain's fragment
 *   there does: `LandShading.surface` (moisture, farmland, forest, autumn, rock, ice, snow,
 *   wetness) and the painted kit, so the carpet takes the ground's own shaded albedo and
 *   approaching changes the ground's form, not its hue (P-037's painted saga, Vegetation). It
 *   also decides how much grows there, and of which kind, from the same covers: grass where
 *   the ground is painted grass (pasture included, no crop fields), none under snow or closed
 *   forest, a few tufts on rock, less on steep ground; and by climate low heather on cool, wet
 *   ground and sparse scrub on dry, bare ground (`kinds`, 1 on).
 * - **(G1) Clumps.** Instances of one clump of seven wide, blunt blades (42 triangles), placed
 *   on the GPU: one instance per cell of a lattice of the cube face at `spacing` round the
 *   field, its place jittered over the whole cell by a hash of the cell, kept by the field's
 *   density there, sized and shaped by its kind, shrinking into the ground over the last 30%
 *   of a range jittered per clump, so the hand-over to the shells has no circle. Dark at the
 *   base, light at the tip round the ground's albedo, lit with the ground's normal.
 * - **(G2) Shells.** The field's patch drawn SHELLS times, each layer a little higher, cut into
 *   blade sections from two jittered lattices at different scales and angles, so no row runs
 *   through them; the layers sink into the ground over the last third of their range while
 *   their shade turns to the ground's own, so the carpet ends in the painted ground without a
 *   line or a pattern of dots.
 * - **Flowers** (WP-2.160b). The same pass writes what flowers at each node (`bloom.ts`), and the
 *   heads stand in the carpet from it (`flowerLayer.ts`).
 * - **Wind.** The weather's air at the eye's ground point (`airVelocity`), across the ground;
 *   gusts roll over the meadow as waves along the wind at about half its speed (WIND_WAVE and
 *   a longer swell), each clump stirring slowly at its own phase. The phases advance on the
 *   CPU, so a change of wind changes the speed, never the place, of a wave.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  StorageBufferAttribute,
  Vector3,
} from 'three/webgpu';
import type { ComputeNode, Node, StorageBufferNode, WebGPURenderer } from 'three/webgpu';
import {
  attribute,
  clamp,
  cos,
  cross,
  Discard,
  dot,
  float,
  floor,
  Fn,
  fract,
  If,
  instanceIndex,
  int,
  length,
  max,
  min,
  mix,
  modelWorldMatrix,
  mx_cell_noise_vec3,
  normalize,
  positionWorld,
  pow,
  sin,
  select,
  smoothstep,
  storage,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
  vertexIndex,
} from 'three/tsl';
import { kernelReady } from '../src/render/common/drawingPipelines';
import { placeCameraRelative } from '../src/render/common/cameraRelative';
import { cubeFaceUvToDirection, directionToCubeFace } from '../src/core/coords';
import { MAX_TILE_LEVEL, tileForDirection } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import type { CubeFace } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import { LAPSE_RATE } from '../src/world/climate';
import { NO_LAKE } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { airVelocity } from '../src/world/weather/wind';
import { habitabilityAt } from '../src/render/common/habitabilityTexture';
import { latticeHashNode } from '../src/render/common/latticeHash';
import { earthElevationNode } from '../src/render/common/seasons';
import { dataTileFor, lakeSampler } from '../src/render/common/terrain/tileMesh';
import { TOWN_GREEN, TOWN_PARK } from '../src/render/world/city/cityLayer';
import { riverGap, riverStretches } from '../src/render/world/forest/forestLayer';
import type { RiverStretch } from '../src/render/world/forest/forestLayer';
import { FlowerLayer } from '../src/render/world/ground/flowerLayer';
import {
  CARPET_WATER,
  groundFacts,
  groundRootNode,
  ROOT_INPUTS,
} from '../src/render/world/ground/groundRoots';
import { coverClass } from '../src/render/world/infra/roadProfile';
import type { CoverClass } from '../src/render/world/infra/roadProfile';
import type { InfraScene } from '../src/render/world/infra/infraScene';
import type { WalkTiles } from '../src/render/world/infra/walkTiles';
import type { PlanetLighting } from '../src/render/world/lighting/planetLighting';
import { periodicValueNoise } from '../src/render/world/terrain/landShading';
import { paintWeights } from '../src/render/world/terrain/paintedGround';
import { wrapWave } from '../src/render/world/terrain/snowDepth';
import type { TerrainRenderer } from '../src/render/world/terrain/terrainRenderer';
import { PAINT_LAYER } from '../src/workers/paintKit';
import type { CoverAir } from '../src/render/world/ground/groundCoverLayer';
import { GROUND_PROFILE } from '../src/profiles/ground';
import { dropMesh } from '../src/render/common/dropMesh';
import type { CullView } from '../src/render/common/terrain/quadtree';

type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
type F = Node<'float'>;

export type GrassMode = 'off' | 'g1' | 'g1d' | 'g2' | 'mix';
export const GRASS_MODES: readonly GrassMode[] = ['off', 'g1', 'g1d', 'g2', 'mix'];

/** The level of the tiles the carpet gathers its river stretches by (the ground cover's). */
const RIVER_TILE_LEVEL = 9;
/**
 * The carpet by a river (D-357): none closer than `water` m to its water (the channel's
 * half-width, so none inside it), full from `bank` m out.
 */
export const CARPET_RIVER = { water: 0.5, bank: 2 } as const;

/** The share of a desert's sand that grows the carpet's scrub (D-358; half before it). */
export const CARPET_SAND = 0.15;

/** The carpet's share at `gap` m from a river's water (negative inside it). */
export function carpetRiverMask(gap: number): number {
  const t = Math.min(
    1,
    Math.max(0, (gap - CARPET_RIVER.water) / (CARPET_RIVER.bank - CARPET_RIVER.water)),
  );
  return t * t * (3 - 2 * t);
}
/** The treatment drawn by default (D-332): clumps near, shells beyond. */
export const DEFAULT_GRASS: GrassMode = 'mix';

/** Each treatment: clumps' lattice spacing (m) and range (m), shells' range (m; 0 none). */
export const GRASS_TREATMENTS: Readonly<
  Record<Exclude<GrassMode, 'off'>, { spacing: number; clumps: number; shells: number }>
> = {
  // G1 at two densities: about 3.3 and 7 clumps per square meter.
  g1: { spacing: 0.55, clumps: 30, shells: 0 },
  g1d: { spacing: 0.38, clumps: 40, shells: 0 },
  // G2: shells alone.
  g2: { spacing: 0, clumps: 0, shells: 60 },
  // G1 near, G2 beyond: clumps to 20 m over shells to 60 m.
  mix: { spacing: 0.42, clumps: 20, shells: 60 },
};

/** The field's lattice (m) and how far the eye moves before the patch shifts (m). */
const FIELD_CELL = 1;
/** How far from a path's line the carpet keeps off it at most (m). */
const WALK_REACH = 2;
const FIELD_STEP = 4;
/** The field's CPU time a frame (ms), and how often the whole patch is computed again (s). */
export const FIELD_BUDGET_MS = 2;
const FIELD_REFRESH = 6;
/** The most nodes a field holds: the widest treatment's reach (62 m) each way. */
const FIELD_MAX = 2 * 62 + 1;
const NODES = FIELD_MAX * FIELD_MAX;
/** How often the roots are evaluated again with the field unchanged (s): wetness, season. */
const ROOT_EVERY = 0.25;
/** Shell layers and the shells' height (m). */
export const SHELLS = 12;
const SHELL_HEIGHT = 0.36;
/** Blade sections per meter in the shells' two lattices. */
const SHELL_CELLS = [7, 5.3] as const;
/** A clump's blades, segments per blade, its height (m) at scale 1. */
const BLADES = 7;
const SEGMENTS = 3;
const CLUMP_HEIGHT = 0.42;
/**
 * Wind: tip lean per m/s and its most; the gusts' wave lengths (m), the swell a multiple of the
 * wave so the two repeat together; the waves' speed as a share of the wind's plus a floor
 * (m/s); the clumps' own stir (rad/s).
 */
const LEAN_PER_SPEED = 0.05;
const MAX_LEAN = 0.8;
const WIND_WAVE = 14;
const WIND_SWELL = 3 * WIND_WAVE;
const WAVE_SPEED = [0.45, 0.4] as const;
const STIR = 1.7;

/**
 * The blades' shade at the base and at the tip round the ground's albedo (D-304: the carpet
 * takes the ground's color, and its visible mean stays near the ground's; WP-2.49's color check).
 * The tip contrast (`GrassLayer.contrast`, D-332) widens the ramp by TIP_CONTRAST_STEP per unit,
 * the roots darker and the tips lighter, and warms the tips by TIP_WARMTH per unit (red up, blue
 * down, toward straw): at 0 the study's ramp of 0.7 to 1.1, at 1 0.64 to 1.25.
 */
const BASE_SHADE = 0.7;
const TIP_SHADE = 1.1;
const TIP_CONTRAST_STEP = { base: -0.06, tip: 0.15 } as const;
const TIP_WARMTH = 0.05;
/** The tip contrast drawn by default (D-332), chosen from the sheet of 0, 1 and 2. */
export const TIP_CONTRAST = 1;
/** The kinds' shapes: height and width over a meadow clump's, and how much grows (0..1). */
const KIND = {
  meadow: { height: 1, width: 1 },
  heather: { height: 0.45, width: 1.35 },
  scrub: { height: 1.25, width: 1.7, density: 0.32 },
  tuft: { height: 0.8, width: 0.9, density: 0.07 },
  /**
   * The forest floor (WP-2.54a, D-344): low, broad tufts of moss and woodland grass in patches
   * under the closed canopy, in the floor's color, while the ground's `forestFloor` is on.
   */
  floor: { height: 0.5, width: 1.3, density: 0.6 },
} as const;
/** The floor's patches: value noise of `cell` m (wrapped), grown from `from` to `to` on it. */
const FLOOR_PATCH = { cell: 4, from: -0.3, to: 0.2 } as const;

/** A small integer hash to 0..1, for the clump model's blades. */
function hash2(i: number, j: number, k: number): number {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(k, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** The clump model: BLADES wide, blunt blades, each SEGMENTS quads tall, leaning out. */
export function clumpGeometry(): BufferGeometry {
  const pos: number[] = [];
  const tip: number[] = [];
  const tone: number[] = [];
  for (let b = 0; b < BLADES; b++) {
    const yaw = (b / BLADES) * 2 * Math.PI + hash2(b, 1, 7) * 0.7;
    const out = [Math.cos(yaw), Math.sin(yaw)];
    const side = [-out[1]!, out[0]!];
    const root = 0.03 + 0.08 * hash2(b, 2, 7);
    const lean = 0.18 + 0.3 * hash2(b, 3, 7);
    const tall = CLUMP_HEIGHT * (0.7 + 0.3 * hash2(b, 4, 7)) * (b === 0 ? 1.1 : 1);
    const width = 0.075 + 0.03 * hash2(b, 5, 7);
    const t0 = hash2(b, 6, 7);
    const row = (k: number) => {
      const t = k / SEGMENTS;
      const reach = root + lean * tall * t ** 1.6;
      // Wide to the tip, then blunt: the last row narrows to just over half.
      const w = width * (k === SEGMENTS ? 0.55 : 1 - 0.15 * t);
      const cx = out[0]! * reach;
      const cz = out[1]! * reach;
      const y = tall * t * (1 - 0.18 * t * lean);
      return {
        a: [cx - side[0]! * w * 0.5, y, cz - side[1]! * w * 0.5],
        b: [cx + side[0]! * w * 0.5, y, cz + side[1]! * w * 0.5],
        t,
      };
    };
    for (let k = 0; k < SEGMENTS; k++) {
      const r0 = row(k);
      const r1 = row(k + 1);
      for (const [p, t] of [
        [r0.a, r0.t],
        [r0.b, r0.t],
        [r1.b, r1.t],
        [r0.a, r0.t],
        [r1.b, r1.t],
        [r1.a, r1.t],
      ] as const) {
        pos.push(...(p as number[]));
        tip.push(t as number);
        tone.push(t0);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('bladeT', new BufferAttribute(new Float32Array(tip), 1));
  g.setAttribute('bladeTone', new BufferAttribute(new Float32Array(tone), 1));
  return g;
}

/** Frames between uploads while the field's nodes are being computed. */
const UPLOAD_EVERY = 4;

/**
 * Whether the field goes to the GPU this frame (WP-2.79, D-365): when it has changed and its
 * queue is done, every UPLOAD_EVERY frames while nodes are being computed, and always on the
 * frame it shifted. A shift moves the patch's anchor and lattice, and the meshes are placed at
 * the new anchor and the clumps index the new lattice on that same frame; until 2.79 a shift
 * during a refresh of the whole patch (every FIELD_REFRESH s) or while nodes were pending waited
 * up to three frames for its upload, and on those frames the clumps read the old patch's nodes
 * shifted by a step and the shells' new mesh had no positions: the carpet blinked out.
 */
export function uploadDue(s: {
  dirty: boolean;
  shifted: boolean;
  done: boolean;
  sinceUpload: number;
}): boolean {
  return s.dirty && (s.shifted || s.done || s.sinceUpload >= UPLOAD_EVERY);
}

/** A node's state: not yet computed (no grass), computed, or waiting for its data tile. */
const DONE = 1;
const MISSING = 2;

/** The field's per-node inputs, four floats each, as the compute pass reads them. */
const INPUTS = ROOT_INPUTS;
type InputName = (typeof INPUTS)[number];

/** The field round the eye: nodes on the cube face's 1 m lattice. */
interface Field {
  face: CubeFace;
  /** Lattice index of node (0, 0) and nodes across. */
  i0: number;
  j0: number;
  n: number;
  /** Nodes per unit of the face's uv. */
  scale: number;
  /** The ground point the positions are relative to. */
  anchor: Vec3d;
  /**
   * Per node, four floats each: position relative to the anchor and raw height; up and the
   * grass the ground's look does not decide (0..1); the biome's color (linear) and the forest's
   * density; aridity, glaciation, farmable and habitability; the slope (m per m) and 1 on a
   * town's green, 2 on a park; the position modulo the wave period and the steepness's change per meter
   * there (for the covers' edges, as the terrain's derivatives give them).
   */
  data: Record<InputName, Float32Array>;
  /** Per node: PENDING, DONE or MISSING. */
  state: Uint8Array;
  /** Nodes to compute, nearest the center first, and the next to take. */
  queue: Int32Array;
  next: number;
  /** The next node to mow after a change (`mowNext`); n² when there is nothing to mow. */
  mown: number;
}

/**
 * The next of a patch's nodes, row by row from `from`, where grass stands that may not: where a
 * town was planned since the patch was made, its paving and houses lose their grass before the
 * whole patch is computed again, which takes many more frames (a ring of blades stood on a square
 * meanwhile). Calls `cut` for each such node and stops when `spent` says so, asked every 16 nodes;
 * returns where to go on.
 */
export function mowNext(
  from: number,
  nodes: number,
  grows: (k: number) => boolean,
  bare: (k: number) => boolean,
  cut: (k: number) => void,
  spent: () => boolean,
): number {
  let k = from;
  for (let tried = 0; k < nodes; k++) {
    if (!grows(k)) continue;
    if ((tried++ & 15) === 0 && spent()) break;
    if (bare(k)) cut(k);
  }
  return k;
}

export class GrassLayer {
  readonly group = new Group();
  /** The treatment drawn; 'off' draws nothing. The mix by default (D-332). */
  mode: GrassMode = DEFAULT_GRASS;
  /**
   * The profile's switch (WP-2.138, `settings.layers.grass`): off, nothing is built or drawn and
   * `release` has let go of the meshes.
   */
  enabled = GROUND_PROFILE.layers.grass.enabled;
  /** The treatments' ranges times this: the profile's range over the default's (1). */
  rangeScale = 1;
  /** Above this height over the ground the carpet is not drawn (m; the profile's ceiling). */
  maxAltitude = GROUND_PROFILE.layers.grass.ceiling!;
  /** The carpet's kinds by climate (heather, scrub, tufts on rock): 1 on, 0 grass alone. */
  readonly kinds = uniform(1);
  /** The blades' tip contrast: 0 the study's ramp, 1 the default (D-332); see TIP_CONTRAST. */
  readonly contrast = uniform(TIP_CONTRAST);
  readonly stats = {
    clumps: 0,
    shellTriangles: 0,
    fieldMs: 0,
    clumpMs: 0,
    triangles: 0,
    pending: 0,
    computes: 0,
    /**
     * The field's sync with the GPU this frame (WP-2.79): `lag`, how far (m) the anchor the
     * meshes are placed at lies from the anchor the GPU's nodes are relative to, and `bare`, 1
     * while the shells' mesh has no positions; both 0 when the carpet draws what it holds.
     */
    lag: 0,
    bare: 0,
  };
  /** The flowers in the carpet (WP-2.160b), a layer of its own in the profile. */
  readonly flowers: FlowerLayer;
  /** The anchor of the field the GPU's buffers hold, and whether the shells' mesh has them. */
  private gpuAnchor: Vec3d | null = null;
  private shellsFilled = false;
  private built: GrassMode = 'off';
  private materials: { clump: MeshBasicNodeMaterial; shell: MeshBasicNodeMaterial } | null = null;
  private clumps: Mesh | null = null;
  private shells: Mesh | null = null;
  private readonly clumpModel = clumpGeometry();
  private field: Field | null = null;
  private infra: InfraScene | null = null;
  private testers: {
    clear: ((d: Readonly<Vec3d>, extra?: number, cover?: CoverClass) => boolean) | null;
    town: ((d: Readonly<Vec3d>) => number) | null;
  } | null = null;
  private refreshIn = FIELD_REFRESH;
  /** What grows has changed (a settlement planned): the refresh starts over at the center. */
  private startOver = false;
  private rootsIn = 0;
  private missingIn = 0;
  private dirty = false;
  private sinceUpload = 0;
  /** A planned town's grass at a direction (the city layer's `grassTester`). */
  townGrass:
    ((center: Readonly<Vec3d>, reach: number) => ((d: Readonly<Vec3d>) => number) | null) | null =
    null;
  /** The field's inputs and the roots' results on the GPU. */
  private readonly gpu = {
    inputs: Object.fromEntries(
      INPUTS.map((k) => [k, new StorageBufferAttribute(new Float32Array(NODES * 4), 4)]),
    ) as Record<InputName, StorageBufferAttribute>,
    /** Per node: the ground's shaded albedo and how much grows (clumps). */
    albedo: new StorageBufferAttribute(new Float32Array(NODES * 4), 4),
    /**
     * Per node: the kind's height and width, the shells' density, the scrub's share; and after
     * all of those, per node, what flowers there: how densely, which (`packSorts`), the grass's
     * height round it. One buffer, for the pass has the eight that a stage may bind.
     */
    kind: new StorageBufferAttribute(new Float32Array(NODES * 2 * 4), 4),
  };
  private kernel: ComputeNode | null = null;
  private readonly u = {
    // Wind.
    wind: uniform(new Vector3()),
    wave: uniform(0),
    swell: uniform(0),
    stir: uniform(0),
    along: uniform(0),
    range: uniform(30),
    shellRange: uniform(60),
    // The field.
    n: uniform(1, 'int'),
    count: uniform(0, 'uint'),
    /** The anchor relative to the eye (m), for the roots' paint and distance. */
    offset: uniform(new Vector3()),
    radius: uniform(1e6),
    // The clumps' lattice.
    cn: uniform(1, 'uint'),
    per: uniform(1),
    off: uniform(new Vector3()),
    lattice: uniform(new Vector3()),
  };

  constructor(
    private readonly terrain: TerrainRenderer,
    private readonly lighting: PlanetLighting,
  ) {
    this.flowers = new FlowerLayer(lighting, terrain.land.bloom);
    this.flowers.setGround({
      pos: this.gpu.inputs.pos,
      slope: this.gpu.inputs.slope,
      albedo: this.gpu.albedo,
      kind: this.gpu.kind,
      nodes: NODES,
      n: this.u.n as unknown as Node<'int'>,
      sway: (foot, up, phase) => this.sway(foot, up, phase),
    });
    this.group.add(this.flowers.group);
  }

  setInfrastructure(scene: InfraScene | null): void {
    this.infra = scene;
    this.field = null;
  }

  /**
   * Looks again at the carpet's nodes near the lines a walk added to the world, on the budget of the
   * frames to come; the rest stands as it is.
   */
  dropNear(walks: WalkTiles): void {
    const f = this.field;
    if (!f) return;
    const near = walks.nodes(f.face, f.scale, f.i0, f.j0, f.n, WALK_REACH / FIELD_CELL);
    if (near.size > 0) this.requeue(f, (k) => near.has(k));
  }

  /** Builds and places the carpet round `eye`. Call once per frame after the terrain. */
  /** The water rules' version the field was built under. */
  private waterVersion = CARPET_WATER.version;

  update(
    eye: Readonly<Vec3d>,
    heightAboveGround: number,
    air?: CoverAir,
    renderer?: { compute(node: ComputeNode): unknown },
    view?: CullView,
  ): void {
    const opts = this.terrain.meshOptions();
    const show =
      this.enabled &&
      this.mode !== 'off' &&
      opts !== null &&
      opts.mode === 'biome' &&
      heightAboveGround < this.maxAltitude;
    this.group.visible = show;
    if (!show) {
      // Hidden: nothing drawn, and the field is built afresh when it shows again.
      this.built = 'off';
      this.field = null;
      this.stats.clumps = 0;
      this.stats.triangles = 0;
      return;
    }
    const f0 = performance.now();
    this.materials ??= { clump: this.clumpMaterial(), shell: this.shellMaterial() };
    this.kernel ??= this.rootKernel();
    const t0 = GRASS_TREATMENTS[this.mode as Exclude<GrassMode, 'off'>];
    // The profile's range (WP-2.138): the treatment's own at a scale of 1.
    const s = this.rangeScale;
    const t = s === 1 ? t0 : { ...t0, clumps: t0.clumps * s, shells: t0.shells * s };
    const R = opts.radius;
    this.u.radius.value = R;
    const ground = eye
      .clone()
      .normalize()
      .scale(eye.length() - Math.max(0, heightAboveGround));
    const reach = Math.max(t.clumps, t.shells) + 2;
    const dt = air?.dt ?? 0;
    // The field: shift it when the eye has moved, then compute its nodes within the budget.
    // The water rules switched (D-357, D-358): the field afresh.
    const fresh =
      this.built !== this.mode || !this.field || this.waterVersion !== CARPET_WATER.version;
    this.waterVersion = CARPET_WATER.version;
    const shifted = fresh || this.field!.anchor.distanceTo(ground) > FIELD_STEP;
    if (shifted) {
      this.field = this.shiftField(fresh ? null : this.field, ground, reach, R);
      this.built = this.mode;
      this.fillShells(t.shells);
      this.dirty = true;
    }
    const f = this.field!;
    this.refreshIn -= dt;
    this.missingIn -= dt;
    if (this.refreshIn <= 0) {
      // Towns planned and data tiles arrived since: the whole patch again, in the background.
      this.refreshIn = FIELD_REFRESH;
      const changed = this.startOver;
      if (changed) f.next = f.queue.length;
      this.startOver = false;
      this.requeue(f, () => true);
      if (changed) f.mown = 0;
    } else if (this.missingIn <= 0 && f.next >= f.queue.length) {
      this.missingIn = 0.5;
      this.requeue(f, (k) => f.state[k] === MISSING);
    }
    // A field with nothing computed yet (the first frame, a jump) is computed whole: it would
    // otherwise grow from the center over a few frames.
    const all = fresh;
    this.mow(f, f0);
    this.computeNodes(f, R, all ? Infinity : FIELD_BUDGET_MS, f0);
    this.stats.pending = f.queue.length - f.next;
    this.sinceUpload++;
    let rooted = false;
    if (
      uploadDue({
        dirty: this.dirty,
        shifted,
        done: f.next >= f.queue.length,
        sinceUpload: this.sinceUpload,
      })
    ) {
      this.upload(f);
      rooted = true;
    }
    this.stats.fieldMs = performance.now() - f0;
    this.fillClumps(f, t.spacing, t.clumps);
    // The roots on the GPU: after every upload, and now and then for the wetness and season.
    this.rootsIn -= dt;
    const offset = f.anchor.clone().sub(eye);
    this.u.offset.value.set(offset.x, offset.y, offset.z);
    if (renderer && (rooted || this.rootsIn <= 0)) {
      if (kernelReady(renderer, this.kernel)) {
        this.rootsIn = ROOT_EVERY;
        void renderer.compute(this.kernel);
        this.stats.computes++;
      } else this.rootsIn = 0;
    }
    // Before its first pass the carpet has no place to stand.
    if (renderer && this.stats.computes === 0) this.group.visible = false;
    this.u.range.value = t.clumps;
    this.u.shellRange.value = t.shells;
    this.updateAir(ground, f.anchor, R, dt, air);
    for (const m of [this.clumps, this.shells]) if (m) placeCameraRelative(m, f.anchor, eye);
    if (renderer && this.stats.computes > 0)
      this.flowers.update(eye, f, view, renderer as WebGPURenderer);
    this.stats.lag = this.gpuAnchor ? this.gpuAnchor.distanceTo(f.anchor) : 0;
    this.stats.bare = this.shells && !this.shellsFilled ? 1 : 0;
    this.stats.clumpMs = 0;
    this.stats.triangles =
      (this.clumps?.visible ? this.stats.clumps * BLADES * SEGMENTS * 2 : 0) +
      (this.shells?.visible ? this.stats.shellTriangles : 0);
  }

  /** The ground or what stands on it has changed: the patch is computed again, in the background. */
  refresh(): void {
    this.refreshIn = 0;
    this.startOver = true;
  }

  private updateAir(ground: Vec3d, anchor: Vec3d, R: number, dt: number, a?: CoverAir): void {
    const w = airVelocity(a?.view ?? null, ground, R, a?.gameTime ?? 0, 0.5, new Vec3d());
    this.u.wind.value.set(w.x, w.y, w.z);
    // The breeze across the ground and the waves' phases, advanced here so a change of wind
    // changes their speed and never jumps them.
    const up = ground.clone().normalize();
    const across = w.clone().addScaled(up, -w.dot(up));
    const speed = across.length();
    const c = WAVE_SPEED[0] * speed + WAVE_SPEED[1];
    this.u.wave.value = (this.u.wave.value + (dt * 2 * Math.PI * c) / WIND_WAVE) % (2 * Math.PI);
    this.u.swell.value =
      (this.u.swell.value + (dt * 2 * Math.PI * 0.7 * c) / WIND_SWELL) % (2 * Math.PI);
    this.u.stir.value = (this.u.stir.value + dt * STIR) % (2 * Math.PI * 64);
    // The anchor's place along the wind, modulo the swell (which the wave divides), in float64.
    const along = speed > 1e-3 ? anchor.dot(across) / speed : 0;
    this.u.along.value = ((along % WIND_SWELL) + WIND_SWELL) % WIND_SWELL;
  }

  /**
   * The field round `ground`: a new patch whose nodes take what `old` holds at the same lattice
   * points (positions moved to the new anchor) and queue the rest, nearest the center first.
   */
  private shiftField(old: Field | null, ground: Vec3d, reach: number, R: number): Field {
    const up0 = ground.clone().normalize();
    const uv = directionToCubeFace(up0);
    const scale = ((Math.PI / 2) * R) / FIELD_CELL;
    const n = Math.min(FIELD_MAX, 2 * Math.ceil(reach / FIELD_CELL) + 1);
    const i0 = Math.floor(uv.u * scale) - (n >> 1);
    const j0 = Math.floor(uv.v * scale) - (n >> 1);
    const data = Object.fromEntries(INPUTS.map((k) => [k, new Float32Array(n * n * 4)])) as Record<
      InputName,
      Float32Array
    >;
    const state = new Uint8Array(n * n);
    const anchor = ground.clone();
    const keep = old && old.face === uv.face && old.n === n ? old : null;
    const dx = keep ? keep.anchor.x - anchor.x : 0;
    const dy = keep ? keep.anchor.y - anchor.y : 0;
    const dz = keep ? keep.anchor.z - anchor.z : 0;
    const todo: number[] = [];
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++) {
        const k = b * n + a;
        const oa = keep ? a + i0 - keep.i0 : -1;
        const ob = keep ? b + j0 - keep.j0 : -1;
        if (keep && oa >= 0 && ob >= 0 && oa < n && ob < n && keep.state[ob * n + oa] === DONE) {
          const o = ob * n + oa;
          for (const name of INPUTS)
            data[name].set(keep.data[name].subarray(o * 4, o * 4 + 4), k * 4);
          data.pos[k * 4] = data.pos[k * 4]! + dx;
          data.pos[k * 4 + 1] = data.pos[k * 4 + 1]! + dy;
          data.pos[k * 4 + 2] = data.pos[k * 4 + 2]! + dz;
          state[k] = DONE;
        } else todo.push(k);
      }
    const c = n >> 1;
    todo.sort((p, q) => {
      const ax = (p % n) - c;
      const ay = Math.floor(p / n) - c;
      const bx = (q % n) - c;
      const by = Math.floor(q / n) - c;
      return ax * ax + ay * ay - (bx * bx + by * by);
    });
    // The testers for the patch: roads and paving, a town's plan.
    this.testers = {
      clear: this.infra?.clearTester(up0, reach, true) ?? null,
      town: this.townGrass?.(up0, reach) ?? null,
    };
    return {
      face: uv.face,
      i0,
      j0,
      n,
      scale,
      anchor,
      data,
      state,
      queue: Int32Array.from(todo),
      next: 0,
      // A shift while mowing: the rows not reached yet are somewhere else in the new patch.
      mown: keep && keep.mown < n * n ? 0 : n * n,
    };
  }

  /** Queues the nodes `which` picks again, nearest the center first (their values stay). */
  private requeue(f: Field, which: (k: number) => boolean): void {
    const rest = Array.from(f.queue.subarray(f.next));
    const c = f.n >> 1;
    const more: number[] = [];
    for (let k = 0; k < f.n * f.n; k++) if (which(k)) more.push(k);
    more.sort((p, q) => {
      const ax = (p % f.n) - c;
      const ay = Math.floor(p / f.n) - c;
      const bx = (q % f.n) - c;
      const by = Math.floor(q / f.n) - c;
      return ax * ax + ay * ay - (bx * bx + by * by);
    });
    const set = new Set(rest);
    f.queue = Int32Array.from([...rest, ...more.filter((k) => !set.has(k))]);
    f.next = 0;
    // Fresh testers: towns planned since the patch was made.
    const up0 = f.anchor.clone().normalize();
    const reach = (f.n >> 1) * FIELD_CELL;
    this.testers = {
      clear: this.infra?.clearTester(up0, reach, true) ?? null,
      town: this.townGrass?.(up0, reach) ?? null,
    };
  }

  /** Takes the grass off streets, houses and paving planned since the patch was made. */
  private mow(f: Field, start: number): void {
    const nodes = f.n * f.n;
    if (f.mown >= nodes) return;
    const town = this.testers?.town;
    const clear = this.testers?.clear;
    const { up } = f.data;
    const d = new Vec3d();
    const tuft = coverClass('cover-tuft');
    f.mown = mowNext(
      f.mown,
      nodes,
      (k) => f.state[k] === DONE && up[k * 4 + 3]! > 0,
      (k) => {
        d.set(up[k * 4]!, up[k * 4 + 1]!, up[k * 4 + 2]!);
        return town?.(d) === 0 || (clear?.(d, 0.5, tuft) ?? false);
      },
      (k) => {
        up[k * 4 + 3] = 0;
        this.dirty = true;
      },
      () => performance.now() - start > FIELD_BUDGET_MS,
    );
  }

  /** Computes queued nodes until `budget` ms have passed since `start`. */
  private computeNodes(f: Field, R: number, budget: number, start: number): void {
    const opts = this.terrain.meshOptions()!;
    const exaggeration = this.terrain.exaggerationUniform.value || 1;
    const tiles = new Map<
      number,
      {
        t: TileKey;
        data: TileData;
        lake: (sx: number, sy: number) => number;
        grade: ((d: Readonly<Vec3d>, h: number) => number) | null;
      }
    >();
    // River stretches by level-9 tile, to keep the carpet out of their water (D-357).
    const world = this.terrain.currentWorld;
    const rivers = new Map<number, readonly RiverStretch[]>();
    const riversAt = (dir: Readonly<Vec3d>): readonly RiverStretch[] => {
      if (!world?.rivers) return [];
      const rk = tileForDirection(dir, RIVER_TILE_LEVEL);
      const rid = (rk.face * 1024 + rk.x) * 1024 + rk.y;
      let list = rivers.get(rid);
      if (!list) rivers.set(rid, (list = riverStretches(world.rivers, rk, R)));
      return list;
    };
    const d = new Vec3d();
    const tuft = coverClass('cover-tuft');
    let count = 0;
    while (f.next < f.queue.length) {
      // The clock every 16 nodes.
      if ((count++ & 15) === 0 && performance.now() - start > budget) break;
      const k = f.queue[f.next++]!;
      const a = k % f.n;
      const b = Math.floor(k / f.n);
      cubeFaceUvToDirection(f.face as CubeFace, (f.i0 + a) / f.scale, (f.j0 + b) / f.scale, d);
      this.dirty = true;
      const { pos, up, slope, wrapped } = f.data;
      const h = this.terrain.displaySurfaceAt(d, true, true) ?? 0;
      const r = R + h;
      const px = d.x * r;
      const py = d.y * r;
      const pz = d.z * r;
      pos.set([px - f.anchor.x, py - f.anchor.y, pz - f.anchor.z, h / exaggeration], k * 4);
      up.set([d.x, d.y, d.z, 0], k * 4);
      wrapped.set([wrapWave(px), wrapWave(py), wrapWave(pz), 0], k * 4);
      slope.set([0, 0, 0, 0], k * 4);
      // The ground's facts at the node, as the finest tiles' vertices take them.
      const t = tileForDirection(d, MAX_TILE_LEVEL);
      const dk = dataTileFor(t);
      const id = ((dk.face * 32 + dk.level) * 4096 + dk.x) * 4096 + dk.y;
      let tile = tiles.get(id);
      if (!tile) {
        const data = this.terrain.dataTile(dk);
        if (data)
          tiles.set(
            id,
            (tile = {
              t: dk,
              data,
              lake: lakeSampler(dk, data),
              grade: opts.edits?.forTile(t) ?? null,
            }),
          );
        else this.terrain.requestDataTile(dk, 1);
      }
      if (!tile) {
        f.state[k] = MISSING;
        continue;
      }
      f.state[k] = DONE;
      if (h <= 0.05) continue;
      const hab = this.infra
        ? habitabilityAt(this.infra.habitability, this.infra.habitabilityResolution, d)
        : 0;
      const { fx, fy, fan } = groundFacts(
        d,
        h,
        { t, dk: tile.t, data: tile.data, grade: tile.grade },
        opts,
        R,
        hab,
        f.data,
        k,
      );
      // What keeps grass off whatever the ground's look: water, roads and paving, a town's
      // streets and buildings; a town's greens and parks grow it whatever the cell's forest or
      // fields, in the green the ground draws there (cityGround.ts).
      // Bare rubble grows none either (a talus fan).
      let g = 1 - fan;
      const tw = this.testers?.town ? this.testers.town(d) : 1;
      if (tw >= TOWN_GREEN) slope[k * 4 + 3] = tw >= TOWN_PARK ? 2 : 1;
      else g *= tw;
      const level = tile.lake(fx, fy);
      if (level > NO_LAKE / 2 && level > h - 0.1) g = 0;
      // A river's water and a short bank (D-357): none in the channel, thin at its edge.
      if (g > 0 && CARPET_WATER.rivers)
        g *= carpetRiverMask(riverGap(riversAt(d), d, R, h / exaggeration));
      if (g > 0 && this.testers?.clear?.(d, 0.5, tuft)) g = 0;
      up[k * 4 + 3] = g;
    }
  }

  /** The steepness's change, then every input to the GPU. */
  private upload(f: Field): void {
    const n = f.n;
    const { pos, up, slope } = f.data;
    // The steepness's change per meter, over two nodes each way, for the rock's and the snow's
    // ring of scree and thin snow (the terrain's fragments take it from their derivatives).
    const { wrapped } = f.data;
    const steep = (k: number) => Math.hypot(slope[k * 4]!, slope[k * 4 + 1]!, slope[k * 4 + 2]!);
    const dist = (p: number, q: number) =>
      Math.max(
        Math.hypot(
          pos[p * 4]! - pos[q * 4]!,
          pos[p * 4 + 1]! - pos[q * 4 + 1]!,
          pos[p * 4 + 2]! - pos[q * 4 + 2]!,
        ),
        1e-3,
      );
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++) {
        const k = b * n + a;
        const a0 = Math.max(0, a - 2);
        const a1 = Math.min(n - 1, a + 2);
        const b0 = Math.max(0, b - 2);
        const b1 = Math.min(n - 1, b + 2);
        const p0 = b * n + a0;
        const p1 = b * n + a1;
        const q0 = b0 * n + a;
        const q1 = b1 * n + a;
        const cu = a1 > a0 ? Math.abs(steep(p1) - steep(p0)) / dist(p1, p0) : 0;
        const cv = b1 > b0 ? Math.abs(steep(q1) - steep(q0)) / dist(q1, q0) : 0;
        wrapped[k * 4 + 3] = Math.hypot(cu, cv);
      }
    // Nodes not computed yet grow nothing.
    for (let k = 0; k < n * n; k++) if (f.state[k] !== DONE) up[k * 4 + 3] = 0;
    for (const name of INPUTS) {
      const attr = this.gpu.inputs[name];
      (attr.array as Float32Array).set(f.data[name]);
      attr.needsUpdate = true;
    }
    this.u.n.value = n;
    this.u.count.value = n * n;
    if (this.shells) {
      const p = this.shells.geometry.getAttribute('position') as BufferAttribute;
      for (let k = 0; k < n * n; k++) {
        p.array[k * 3] = pos[k * 4]!;
        p.array[k * 3 + 1] = pos[k * 4 + 1]!;
        p.array[k * 3 + 2] = pos[k * 4 + 2]!;
      }
      p.needsUpdate = true;
    }
    this.dirty = false;
    this.sinceUpload = 0;
    this.gpuAnchor = f.anchor.clone();
    this.shellsFilled = true;
  }

  /**
   * The roots' compute pass: per node, the ground's albedo as the terrain's fragment there
   * shades it (land shading and the painted kit), how much grows and of which kind.
   */
  private rootKernel(): ComputeNode {
    const land = this.terrain.land;
    const L = this.lighting;
    const u = this.u;
    const read = (name: InputName) =>
      storage(
        this.gpu.inputs[name],
        'vec4',
        NODES,
      ).toReadOnly() as unknown as StorageBufferNode<'vec4'>;
    const inputs = Object.fromEntries(INPUTS.map((k) => [k, read(k)])) as Record<
      InputName,
      StorageBufferNode<'vec4'>
    >;
    const outAlbedo = storage(this.gpu.albedo, 'vec4', NODES);
    const outKind = storage(this.gpu.kind, 'vec4', NODES * 2);
    return Fn(() => {
      const k = instanceIndex;
      If(k.lessThan(u.count), () => {
        const at = (name: InputName) => inputs[name].element(k) as unknown as V4;
        const { P, U, Lf, S, W, clim, g, green, cover, albedo, shore } = groundRootNode(
          this.terrain,
          L,
          at,
          u.offset as unknown as V3,
          u.radius as unknown as F,
        );
        // How much grows: from the paint's covers, as the ground is painted there.
        const w = paintWeights(cover);
        const meadow = w[PAINT_LAYER.grass]!;
        const bare = w[PAINT_LAYER.dirt]!;
        const sand = w[PAINT_LAYER.sand]!;
        const rock = w[PAINT_LAYER.granite]!.add(w[PAINT_LAYER.sandstone]!);
        // The kinds by climate: heather where the year is cool and wet, scrub on dry, bare
        // ground short of the sand sea, tufts on rock.
        const annual = clim.x.sub(
          earthElevationNode(P.w as F, clim.w, land.reliefScale).mul(LAPSE_RATE),
        );
        const heath = smoothstep(9, 4, annual)
          .mul(smoothstep(0.3, 0.5, clim.z))
          .mul(this.kinds)
          .toVar();
        const dryness = smoothstep(0.22, 0.42, Lf.x)
          .mul(smoothstep(0.92, 0.75, Lf.x))
          .mul(this.kinds);
        const lawn = meadow.mul(float(1).sub(heath)).toVar();
        const heather = meadow.add(bare.mul(0.6)).mul(heath).toVar();
        // Sand grows scrub only in a desert, away from the coast (D-358): none on a beach.
        const beach = smoothstep(150, 40, shore).mul(smoothstep(10, 3, P.w));
        // Sand's scrub sparse (`CARPET_SAND`), where before it took half of the sand's share.
        const desertSand = select(
          CARPET_WATER.shore.greaterThan(0.5),
          sand
            .mul(smoothstep(0.45, 0.75, Lf.x))
            .mul(float(1).sub(beach))
            .mul(CARPET_SAND),
          sand.mul(0.5),
        );
        const scrub = bare
          .add(desertSand)
          .mul(dryness)
          .mul(float(1).sub(heath))
          .mul(KIND.scrub.density)
          .toVar();
        const tuft = rock.mul(KIND.tuft.density).mul(this.kinds).toVar();
        // The forest floor's tufts under the closed canopy, in patches (0 with the floor off).
        const floorTufts = w[PAINT_LAYER.forest]!.mul(KIND.floor.density)
          .mul(
            smoothstep(
              FLOOR_PATCH.from,
              FLOOR_PATCH.to,
              periodicValueNoise(W.xyz as V3, FLOOR_PATCH.cell),
            ),
          )
          .mul(land.forestFloor)
          .toVar();
        // Off under snow and ice, thinner on steep ground; what the ground's look does not
        // decide (water, roads, a town) over all; a town's green full, but for those.
        const steep = length(S.xyz);
        const keep = float(1)
          .sub(smoothstep(0.05, 0.35, g.snowy))
          .mul(smoothstep(1.1, 0.7, steep))
          .mul(U.w)
          .toVar();
        const total = max(lawn.add(heather).add(scrub).add(tuft).add(floorTufts), 1e-4).toVar();
        const shape = (pick: (k: (typeof KIND)[keyof typeof KIND]) => number) =>
          lawn
            .mul(pick(KIND.meadow))
            .add(heather.mul(pick(KIND.heather)))
            .add(scrub.mul(pick(KIND.scrub)))
            .add(tuft.mul(pick(KIND.tuft)))
            .add(floorTufts.mul(pick(KIND.floor)))
            .div(total);
        const density = mix(min(total, 1).mul(keep), U.w, float(green));
        const shells = mix(min(lawn.add(heather).add(floorTufts), 1).mul(keep), U.w, float(green));
        outAlbedo.element(k).assign(vec4(albedo, density));
        // What flowers here, where the grass may stand: a town's greens are mown.
        const tall = mix(
          shape((s) => s.height),
          float(1),
          float(green),
        ).mul(mix(0.55, 1, min(density.mul(1.3), 1)));
        outKind
          .element(k.add(NODES))
          .assign(vec4(g.flowers.mul(keep).mul(mix(1, 0.3, float(green))), g.sorts, tall, 0));
        outKind.element(k).assign(
          vec4(
            mix(
              shape((s) => s.height),
              float(1),
              float(green),
            ),
            mix(
              shape((s) => s.width),
              float(1),
              float(green),
            ),
            shells,
            scrub.div(total).mul(float(1).sub(float(green))),
          ),
        );
      });
    })()
      .compute(NODES, [64])
      .setName('grass');
  }

  /** Has the roots' pass and the carpet's two meshes ready ahead, as `ForestLayer.sample`. */
  sample(renderer: { compute(node: ComputeNode): unknown }): Mesh[] {
    if (!this.enabled || this.mode === 'off') return [];
    this.materials ??= { clump: this.clumpMaterial(), shell: this.shellMaterial() };
    kernelReady(renderer, (this.kernel ??= this.rootKernel()));
    const clump = new InstancedBufferGeometry();
    for (const name of ['position', 'bladeT', 'bladeTone'])
      clump.setAttribute(name, this.clumpModel.getAttribute(name));
    const shell = new InstancedBufferGeometry();
    shell.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
    shell.setAttribute('gFlat', new BufferAttribute(new Float32Array(6), 2));
    shell.setIndex([0, 1, 2]);
    clump.instanceCount = shell.instanceCount = 0;
    return [
      new Mesh(clump, this.materials.clump),
      new Mesh(shell, this.materials.shell),
      ...this.flowers.sample(renderer as WebGPURenderer),
    ];
  }

  /** The clumps: one instance per cell of the lattice at `spacing` round the field. */
  private fillClumps(f: Field, spacing: number, range: number): void {
    if (spacing <= 0 || range <= 0) {
      if (this.clumps) this.clumps.visible = false;
      this.stats.clumps = 0;
      return;
    }
    const per = FIELD_CELL / spacing;
    // The lattice's cells round the field's center, within the range.
    const center = f.i0 + (f.n >> 1);
    const middle = f.j0 + (f.n >> 1);
    const half = Math.ceil(range * per);
    const ci0 = Math.floor(center * per) - half;
    const cj0 = Math.floor(middle * per) - half;
    const cn = 2 * half + 1;
    this.u.cn.value = cn;
    this.u.per.value = per;
    // Field coordinates of cell 0: (ci0 + i + jitter) / per − i0.
    this.u.off.value.set(ci0 - f.i0 * per, cj0 - f.j0 * per, 0);
    // The cells' hash keys, kept exact in float32 by a period of 4096 cells.
    this.u.lattice.value.set(((ci0 % 4096) + 4096) % 4096, ((cj0 % 4096) + 4096) % 4096, 0);
    const count = cn * cn;
    if (!this.clumps || (this.clumps.geometry as InstancedBufferGeometry).instanceCount !== count) {
      if (this.clumps) dropMesh(this.clumps);
      const g = new InstancedBufferGeometry();
      for (const name of ['position', 'bladeT', 'bladeTone'])
        g.setAttribute(name, this.clumpModel.getAttribute(name));
      g.instanceCount = count;
      this.clumps = new Mesh(g, this.materials!.clump);
      this.clumps.frustumCulled = false;
      this.group.add(this.clumps);
    }
    this.clumps.visible = true;
    // The instances within the range (the GPU keeps those the density keeps).
    this.stats.clumps = Math.round(count * (Math.PI / 4));
  }

  /** The shells: the field's patch as triangles, drawn SHELLS times. */
  private fillShells(range: number): void {
    const f = this.field!;
    if (this.shells) {
      dropMesh(this.shells);
      this.shells = null;
    }
    this.stats.shellTriangles = 0;
    this.shellsFilled = false;
    if (range <= 0) return;
    const n = f.n;
    const flat = new Float32Array(n * n * 2);
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++) {
        // Lattice meters, wrapped so float32 keeps the blade cells sharp.
        flat[(b * n + a) * 2] = ((((f.i0 + a) % 4096) + 4096) % 4096) * FIELD_CELL;
        flat[(b * n + a) * 2 + 1] = ((((f.j0 + b) % 4096) + 4096) % 4096) * FIELD_CELL;
      }
    const index: number[] = [];
    for (let b = 0; b < n - 1; b++)
      for (let a = 0; a < n - 1; a++) {
        const k = b * n + a;
        // A quad across the lattice's wrap would smear the blade cells.
        if (flat[(k + 1) * 2]! < flat[k * 2]! || flat[(k + n) * 2 + 1]! < flat[k * 2 + 1]!)
          continue;
        index.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
      }
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * n * 3), 3));
    g.setAttribute('gFlat', new BufferAttribute(flat, 2));
    g.setIndex(index);
    g.instanceCount = SHELLS;
    this.stats.shellTriangles = (index.length / 3) * SHELLS;
    this.shells = new Mesh(g, this.materials!.shell);
    this.shells.frustumCulled = false;
    this.group.add(this.shells);
  }

  /** The wind's sway at a ground point: lean (m per m of height) along the breeze, and its drop. */
  private sway(foot: V3, up: V3, phase: F): { along: V3; lean: F } {
    const u = this.u;
    const breeze = u.wind.sub(up.mul(dot(u.wind, up)));
    const speed = length(breeze);
    const dir = breeze.div(max(speed, 1e-3));
    const x = dot(foot, dir).add(u.along);
    // Gusts roll along the wind: a wave and a slower swell, their phases from the CPU.
    const waves = sin(x.mul((2 * Math.PI) / WIND_WAVE).sub(u.wave))
      .mul(0.22)
      .add(sin(x.mul((2 * Math.PI) / WIND_SWELL).sub(u.swell)).mul(0.18))
      .add(0.7);
    const gust = speed.mul(waves);
    // Each clump stirs slowly at its own phase.
    const stir = sin(u.stir.add(phase.mul(2 * Math.PI))).mul(min(gust, 12).mul(0.008).add(0.015));
    const lean = min(gust.mul(LEAN_PER_SPEED), MAX_LEAN).add(stir);
    return { along: dir as V3, lean: lean as F };
  }

  /** Read-only views of the field's buffers for the materials. */
  private nodes() {
    const ro = (a: StorageBufferAttribute) =>
      storage(a, 'vec4', a.count).toReadOnly() as unknown as StorageBufferNode<'vec4'>;
    return {
      pos: ro(this.gpu.inputs.pos),
      up: ro(this.gpu.inputs.up),
      slope: ro(this.gpu.inputs.slope),
      albedo: ro(this.gpu.albedo),
      kind: ro(this.gpu.kind),
    };
  }

  private clumpMaterial(): MeshBasicNodeMaterial {
    const L = this.lighting;
    const u = this.u;
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
    m.name = 'grass clumps';
    const buf = this.nodes();
    const local = attribute('position', 'vec3');
    const tipT = attribute('bladeT', 'float');
    const apIn = varyingProperty('vec3', 'vGrassInscatter');
    const apTr = varyingProperty('vec3', 'vGrassTransmittance');
    const albedoV = varyingProperty('vec3', 'vGrassAlbedo');
    const normalV = varyingProperty('vec3', 'vGrassNormal');
    const upV = varyingProperty('vec3', 'vGrassUp');
    const toneV = varyingProperty('float', 'vGrassTone');
    m.positionNode = Fn(() => {
      // The instance's cell of the lattice and its place in it, jittered over the whole cell.
      const i = instanceIndex.mod(u.cn);
      const j = instanceIndex.div(u.cn);
      const fi = float(i);
      const fj = float(j);
      const hash = (k: number) =>
        latticeHashNode(vec3(u.lattice.x.add(fi), u.lattice.y.add(fj), k) as V3);
      const fx = fi.add(hash(1)).add(u.off.x).div(u.per).toVar();
      const fy = fj.add(hash(2)).add(u.off.y).div(u.per).toVar();
      // The field's nodes round it, bilinear.
      const n = u.n;
      const inside = fx
        .greaterThanEqual(0)
        .and(fy.greaterThanEqual(0))
        .and(fx.lessThan(float(n.sub(1))))
        .and(fy.lessThan(float(n.sub(1))));
      const a = clamp(floor(fx), 0, float(n.sub(2)));
      const b = clamp(floor(fy), 0, float(n.sub(2)));
      const s = fx.sub(a);
      const t = fy.sub(b);
      const k00 = int(b).mul(n).add(int(a)).toVar();
      const lerp = (node: StorageBufferNode<'vec4'>) => {
        const e = (k: Node<'int'>) => node.element(k) as unknown as V4;
        return mix(
          mix(e(k00), e(k00.add(1)), s),
          mix(e(k00.add(n)), e(k00.add(n).add(1)), s),
          t,
        ) as V4;
      };
      const P = lerp(buf.pos).toVar();
      const U = lerp(buf.up).toVar();
      const S = lerp(buf.slope).toVar();
      const A = lerp(buf.albedo).toVar();
      const K = lerp(buf.kind).toVar();
      const up = normalize(U.xyz).toVar();
      const base = P.xyz;
      const dist = modelWorldMatrix.mul(vec4(base, 1)).xyz.length();
      // Kept by the density, sized by it; shrinking into the ground over the last 30% of a
      // range jittered per clump.
      const range = u.range.mul(mix(0.82, 1, hash(8)));
      const fade = clamp(range.sub(dist).div(range.mul(0.3)), 0, 1);
      const density = A.w;
      const keep = float(hash(3).lessThan(density.mul(1.15))).mul(float(inside));
      const scale = mix(0.8, 1.25, hash(4))
        .mul(mix(0.55, 1, min(density.mul(1.3), 1)))
        .mul(fade.mul(fade).mul(fade.mul(-2).add(3)))
        .mul(keep);
      const angle = hash(5).mul(2 * Math.PI);
      const t0 = normalize(cross(up, vec3(0.0001, 1, 0.0002)));
      const t1 = cross(up, t0);
      const ax = t0.mul(cos(angle)).add(t1.mul(sin(angle)));
      const az = t0.mul(sin(angle)).sub(t1.mul(cos(angle)));
      const wide = K.y.mul(scale);
      const tall = K.x.mul(scale);
      const { along, lean } = this.sway(base as V3, up as V3, hash(6) as F);
      const height = tall.mul(CLUMP_HEIGHT);
      const w = tipT.mul(tipT);
      const bend = along
        .mul(lean.mul(height).mul(w))
        .sub(up.mul(lean.mul(lean).mul(0.5).mul(height).mul(w)));
      const p = base
        .add(
          ax
            .mul(local.x.mul(wide))
            .add(up.mul(local.y.mul(tall)))
            .add(az.mul(local.z.mul(wide))),
        )
        .add(bend);
      const ap = L.atmosphere.aerialPerspective(modelWorldMatrix.mul(vec4(p, 1)).xyz as V3, 3);
      apIn.assign(ap.inscatter);
      apTr.assign(ap.transmittance);
      // Scrub's tips go a little toward sage, at the ground's own value.
      const luma = dot(A.xyz, vec3(0.2126, 0.7152, 0.0722));
      albedoV.assign(mix(A.xyz, vec3(0.9, 1.02, 0.86).mul(luma), K.w.mul(0.35)));
      normalV.assign(normalize(up.sub(S.xyz)));
      upV.assign(up);
      toneV.assign(mix(0.92, 1.08, hash(7)));
      return p;
    })();
    const tone = mix(0.94, 1.06, attribute('bladeTone', 'float')).mul(toneV);
    const shade = this.bladeShade(tipT as F);
    m.colorNode = Fn(() => {
      const albedo = (albedoV as V3).mul(tone).mul(shade) as V3;
      // The ground's normal: the carpet lights as the ground does (P-037).
      const groundNormal = normalize(normalV) as V3;
      const at = L.at(positionWorld as V3, groundNormal);
      const lit = L.shadeDiffuse(albedo, groundNormal, positionWorld as V3, at);
      // Light through the blades with the sun behind them, most at the tips.
      const toEye = normalize(positionWorld.negate());
      const through = max(dot(toEye.negate(), L.sunDirection), 0)
        .mul(max(dot(upV, L.sunDirection), 0))
        .mul(tipT)
        .mul(0.25);
      // In the shadows of mountains and objects alike (`terrainLit`, WP-2.78).
      const glow = albedo.mul(L.sunlightAt(at.p, at.terrainLit)).mul(through);
      return L.applyAerial(lit.add(glow) as V3, apIn as V3, apTr as V3);
    })();
    return m;
  }

  /**
   * A blade's shade at height `h` (0 root, 1 tip) round the ground's albedo, per channel: the
   * ramp widened by the tip contrast and the tips warmed (D-332).
   */
  private bladeShade(h: F): V3 {
    const c = this.contrast;
    const t = pow(h, 0.8);
    const base = c.mul(TIP_CONTRAST_STEP.base).add(BASE_SHADE);
    const tip = c.mul(TIP_CONTRAST_STEP.tip).add(TIP_SHADE);
    const warm = c.mul(TIP_WARMTH).mul(t);
    return vec3(warm.add(1), warm.mul(0.3).add(1), warm.negate().add(1)).mul(
      mix(base, tip, t),
    ) as V3;
  }

  private shellMaterial(): MeshBasicNodeMaterial {
    const L = this.lighting;
    const u = this.u;
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
    m.name = 'grass shells';
    const buf = this.nodes();
    const layerV = varyingProperty('float', 'vShellLayer');
    const fadeV = varyingProperty('float', 'vShellFade');
    const densityV = varyingProperty('float', 'vShellDensity');
    const liftV = varyingProperty('float', 'vShellLift');
    const albedoV = varyingProperty('vec3', 'vShellAlbedo');
    const normalV = varyingProperty('vec3', 'vShellNormal');
    const apIn = varyingProperty('vec3', 'vShellInscatter');
    const apTr = varyingProperty('vec3', 'vShellTransmittance');
    m.positionNode = Fn(() => {
      const k = int(vertexIndex);
      const up = normalize((buf.up.element(k) as unknown as V4).xyz).toVar();
      const A = buf.albedo.element(k) as unknown as V4;
      const K = buf.kind.element(k) as unknown as V4;
      const S = buf.slope.element(k) as unknown as V4;
      const p0 = attribute('position', 'vec3');
      const dist = modelWorldMatrix.mul(vec4(p0, 1)).xyz.length();
      const range = u.shellRange;
      // The layers sink into the ground over the last third of the range.
      const fade = clamp(range.sub(dist).div(range.mul(0.33)), 0, 1);
      const layer = float(instanceIndex).add(1).div(SHELLS);
      const density = K.z;
      const lift = layer
        .mul(SHELL_HEIGHT)
        .mul(K.x)
        .mul(fade)
        .mul(min(density.mul(1.4), 1));
      layerV.assign(layer);
      fadeV.assign(fade);
      densityV.assign(density);
      liftV.assign(lift);
      albedoV.assign(A.xyz);
      normalV.assign(normalize(up.sub(S.xyz)));
      const { along, lean } = this.sway(p0 as V3, up as V3, float(0) as F);
      const w = layer.mul(layer);
      const p = p0.add(up.mul(lift)).add(along.mul(lean.mul(SHELL_HEIGHT).mul(w).mul(fade)));
      const ap = L.atmosphere.aerialPerspective(modelWorldMatrix.mul(vec4(p, 1)).xyz as V3, 3);
      apIn.assign(ap.inscatter);
      apTr.assign(ap.transmittance);
      return p;
    })();
    m.colorNode = Fn(() => {
      const layer = layerV;
      const flat = attribute('gFlat', 'vec2');
      // Two lattices of blade sections, each jittered per cell, at different scales and
      // angles: the union has no rows.
      const blade = (cells: number, turn: number, salt: number) => {
        const c0 = vec2(
          flat.x.mul(Math.cos(turn)).sub(flat.y.mul(Math.sin(turn))),
          flat.x.mul(Math.sin(turn)).add(flat.y.mul(Math.cos(turn))),
        ).mul(cells);
        const cell = floor(c0);
        const r = mx_cell_noise_vec3(vec3(cell, salt));
        const r2 = mx_cell_noise_vec3(vec3(cell, salt + 0.5));
        const a = r.x.mul(Math.PI);
        const dir = vec2(cos(a), sin(a));
        // The section's center anywhere in its cell but near its edges.
        const f = fract(c0).sub(r2.xy.mul(0.6).add(0.2));
        // A wide, blunt blade's section: an ellipse narrowing with height.
        const q = vec2(dot(f, dir), dot(f, vec2(dir.y.negate(), dir.x)));
        const d = length(q.mul(vec2(1, 2.2)));
        const tall = mix(0.45, 1, r.y);
        const present = r2.z.lessThan(densityV.mul(1.3));
        const hit = d
          .lessThan(float(0.42).mul(float(1).sub(layer.mul(0.4))))
          .and(layer.lessThanEqual(tall))
          .and(present);
        return { hit, tall, tone: r.z };
      };
      const b1 = blade(SHELL_CELLS[0], 0, 0.5);
      const b2 = blade(SHELL_CELLS[1], 0.61, 7.5);
      // Flattened layers keep off the ground they would fight with.
      If(b1.hit.or(b2.hit).not().or(liftV.lessThan(0.012)), () => {
        Discard();
      });
      const tall = mix(b2.tall, b1.tall, float(b1.hit));
      const tone = mix(b2.tone, b1.tone, float(b1.hit));
      const h = clamp(layer.div(max(tall, 1e-3)), 0, 1);
      // The shade turns to the ground's own as the layers sink at the range's end.
      const shade = mix(vec3(1, 1, 1), this.bladeShade(h as F).mul(mix(0.92, 1.08, tone)), fadeV);
      const albedo = (albedoV as V3).mul(shade) as V3;
      const lit = L.shadeDiffuse(albedo, normalize(normalV) as V3, positionWorld as V3);
      return L.applyAerial(lit, apIn as V3, apTr as V3);
    })();
    return m;
  }

  /**
   * Lets go of what the carpet built (WP-2.138, a layer switched off): the field and the clumps'
   * and shells' meshes; the next frame it shows builds them afresh.
   */
  release(): void {
    this.built = 'off';
    this.field = null;
    this.gpuAnchor = null;
    this.shellsFilled = false;
    for (const mesh of [this.clumps, this.shells]) {
      if (mesh) dropMesh(mesh);
    }
    this.clumps = null;
    this.shells = null;
    this.flowers.release();
    this.stats.clumps = 0;
    this.stats.shellTriangles = 0;
    this.stats.triangles = 0;
  }

  dispose(): void {
    for (const mesh of [this.clumps, this.shells]) if (mesh) dropMesh(mesh);
    this.materials?.clump.dispose();
    this.materials?.shell.dispose();
    this.clumpModel.dispose();
    this.flowers.dispose();
  }
}
