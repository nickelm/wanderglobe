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
 *   the eye has moved FIELD_STEP, the patch shifts, keeps the nodes it already has where they
 *   are (`grassField.ts`) and computes the new ones, nearest first, FIELD_BUDGET_MS of them a
 *   frame at most and within the frame's shared build budget, so a rebuild never stalls a frame
 *   (D-275; the G14's frames over 10 ms of CPU were the old rebuilds). The whole patch is
 *   computed again only on a cause: a town planned or a site cleared near the eye (`refresh`),
 *   or the ground itself changed (`groundCauses`), or a town's plan came to or went from the
 *   patch unannounced (`townGone`); a node waiting for its data tile is asked again twice a
 *   second. A field none of that touches rests: nothing pending, no upload.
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
  Vector2,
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
  step,
  storage,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
  vertexIndex,
} from 'three/tsl';
import { BuildScheduler, layerLease } from '../../common/buildScheduler';
import type { BuildLease } from '../../common/buildScheduler';
import { kernelReady } from '../../common/drawingPipelines';
import { placeCameraRelative } from '../../common/cameraRelative';
import { cubeFaceUvToDirection } from '../../../core/coords';
import { MAX_TILE_LEVEL, tileForDirection } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { LAPSE_RATE } from '../../../world/climate';
import { NO_LAKE } from '../../../world/gpu/tileSynth';
import type { TileData } from '../../../world/gpu/tileSynth';
import { airVelocity } from '../../../world/weather/wind';
import { habitabilityAt } from '../../common/habitabilityTexture';
import { latticeHashNode } from '../../common/latticeHash';
import { earthElevationNode } from '../../common/seasons';
import { dataTileFor, lakeSampler } from '../../common/terrain/tileMesh';
import { TOWN_GREEN, TOWN_PARK } from '../city/cityLayer';
import { riverGap, riverStretches } from '../forest/forestLayer';
import type { RiverStretch } from '../forest/forestLayer';
import { FlowerLayer } from './flowerLayer';
import {
  FIELD_CELL,
  FIELD_MAX,
  FIELD_REANCHOR,
  FIELD_STEP,
  GrassField,
  NODE_DONE,
  NODE_MISSING,
} from './grassField';
import { CARPET_WATER, groundFacts, groundRootNode, ROOT_INPUTS } from './groundRoots';
import { coverClass } from '../infra/roadProfile';
import type { CoverClass } from '../infra/roadProfile';
import type { InfraScene } from '../infra/infraScene';
import type { WalkTiles } from '../infra/walkTiles';
import type { PlanetLighting } from '../lighting/planetLighting';
import { periodicValueNoise } from '../terrain/landShading';
import { paintWeights } from '../terrain/paintedGround';
import { wrapWave } from '../terrain/snowDepth';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import { PAINT_LAYER } from '../../../workers/paintKit';
import type { CoverAir } from './groundCoverLayer';
import { GROUND_PROFILE } from '../../../profiles/ground';
import { dropMesh } from '../../common/dropMesh';
import type { CullView } from '../../common/terrain/quadtree';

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

/** How far from a path's line the carpet keeps off it at most (m). */
const WALK_REACH = 2;
/**
 * The field's CPU time a frame at most (ms). Its nodes are items of the frame's shared build
 * budget besides (`buildScheduler.ts`, the lease `grass`): a node that is looked at again (a
 * cause, a data tile that was missing) waits for a frame with room, so that work does not come on
 * top of a frame the other layers' builds have filled. A node never computed is a hole in the
 * carpet and is computed within this time whatever the other layers spent, as it always was: a
 * walker's new rim would otherwise fall behind the shells' range while the builds are busy. The
 * scheduler then counts the layer as turned away and holds its share back in the next frame.
 */
export const FIELD_BUDGET_MS = 2;
/** The lease's name in the frame's shared build budget. */
const LEASE = 'grass';
/** The most nodes a field holds: the widest treatment's reach (62 m) each way. */
const NODES = FIELD_MAX * FIELD_MAX;
/**
 * The carpet's place in the frame's opaque draws: after the near houses and the ground cover (0)
 * and the mesh trees (from 0.1 and a thousandth a meter, `grownForest.ts`: under 0.5 within 400 m),
 * before the terrain where that is drawn last (1: with the depth pre-pass or `terrainLast`, the
 * default; without both the terrain is at 0 and the carpet is drawn over it). Three sorts the draws
 * of one order by their objects' distance, and the carpet's meshes lie at the field's anchor
 * under the eye, so at order 0 they were drawn ahead of nearly everything and no wall or trunk
 * could hide them. Clumps, shells and flowers are opaque, depth-tested and depth-writing, so the
 * picture is the same in any order.
 */
export const CARPET_ORDER = 0.5;
/** The blade lattices' period in the shells (lattice meters): float32 keeps the cells sharp. */
const FLAT_WRAP = 4096;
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
 * during a refresh of the whole patch or while nodes were pending waited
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

/** The field's per-node inputs, four floats each, as the compute pass reads them. */
const INPUTS = ROOT_INPUTS;
type InputName = (typeof INPUTS)[number];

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

/**
 * What a computed node's values come from besides its own place and its data tile (see
 * `GrassLayer.groundMoved`), as a list to compare with the last frame's.
 */
export function groundCauses(
  terrain: {
    readonly liftVersion: number;
    readonly exaggerationUniform: { value: number };
    readonly currentWorld: unknown;
  },
  opts: {
    reliefScale: number;
    detail: unknown;
    fineRelief?: unknown;
    edits?: { version: number; stack: { operatorCount: number } } | null;
    zoneShift?: unknown;
    bedSlopes?: unknown;
    finestLift?: unknown;
  },
  infra: unknown,
): unknown[] {
  return [
    terrain.currentWorld,
    terrain.liftVersion,
    terrain.exaggerationUniform.value,
    opts.reliefScale,
    opts.detail,
    opts.fineRelief ?? null,
    opts.edits ?? null,
    opts.edits?.version ?? 0,
    opts.edits?.stack.operatorCount ?? 0,
    opts.zoneShift ?? null,
    opts.bedSlopes ?? null,
    opts.finestLift ?? null,
    infra,
  ];
}

/** A town's tester is made for this much round the patch (m), so that shifts can keep it. */
const TOWN_SPARE = 24;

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
    /**
     * The field's last upload: nodes written (an input each counted), their bytes and the ranges
     * they went in; `uploads` counts the uploads that wrote anything, `shifts` the patch's shifts.
     */
    uploadCells: 0,
    uploadBytes: 0,
    uploadRanges: 0,
    uploads: 0,
    shifts: 0,
  };
  /** The world view's shared build budget; null: the terrain's, or one of its own. */
  builds: BuildScheduler | null = null;
  private readonly ownBuilds = new BuildScheduler();
  /** How far the patch's center moves from its positions' anchor before they are rebased (m). */
  reanchor = FIELD_REANCHOR;
  /** The flowers in the carpet (WP-2.160b), a layer of its own in the profile. */
  readonly flowers: FlowerLayer;
  /** The anchor of the field the GPU's buffers hold. */
  private gpuAnchor: Vec3d | null = null;
  /** Nodes across the patch the shells' mesh was made for. */
  private shellNodes = 0;
  /** Where the blade lattices' wrap lay in the patch the shells' mesh was made for (`fitShells`). */
  private shellSeam = 0;
  /**
   * The inputs went whole and no pass has bound them since: until one has, they go whole again,
   * for a range written meanwhile would leave the rest unsent.
   */
  private wholeUnsent = true;
  private built: GrassMode = 'off';
  private materials: { clump: MeshBasicNodeMaterial; shell: MeshBasicNodeMaterial } | null = null;
  private clumps: Mesh | null = null;
  private shells: Mesh | null = null;
  private readonly clumpModel = clumpGeometry();
  private field: GrassField | null = null;
  private infra: InfraScene | null = null;
  private testers: {
    clear: ((d: Readonly<Vec3d>, extra?: number, cover?: CoverClass) => boolean) | null;
    town: ((d: Readonly<Vec3d>) => number) | null;
  } | null = null;
  /**
   * What grows has changed (a settlement planned, `refresh`): the whole patch is computed again,
   * from the center.
   */
  private startOver = false;
  /** What the ground's nodes were computed from (`groundCauses`). */
  private readonly causes: unknown[] = [];
  private rootsIn = 0;
  /** Seconds until the next look at what no caller tells of: missing data tiles, the town's tester. */
  private missingIn = 0;
  /** The weight this layer gave its lease in the shared scheduler's reserve. */
  private share: number | null = null;
  private dirty = false;
  private sinceUpload = 0;
  /** The town's tester as last made, where and how far round (`townTester`). */
  private townAt: {
    up: Vec3d;
    reach: number;
    make: GrassLayer['townGrass'];
    tester: ((d: Readonly<Vec3d>) => number) | null;
  } | null = null;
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
    // The field: nodes across, and the patch's first node modulo that (`slotNode`).
    n: uniform(1, 'int'),
    bx: uniform(0, 'int'),
    by: uniform(0, 'int'),
    /** The patch's first node in lattice meters, modulo FLAT_WRAP. */
    flat: uniform(new Vector2()),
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
      slot: (a, b) => this.slotNode(a, b),
      sway: (foot, up, phase) => this.sway(foot, up, phase),
    });
    this.flowers.order = CARPET_ORDER;
    this.group.add(this.flowers.group);
  }

  /**
   * Where patch node (a, b) lies in the field's buffers: a node keeps its slot while the patch
   * shifts (`GrassField`), so the patch's first node is at (`bx`, `by`) and the rest follow
   * modulo the patch's size.
   */
  private slotNode(a: Node<'int'>, b: Node<'int'>): Node<'int'> {
    const u = this.u;
    return a.add(u.bx).mod(u.n).add(b.add(u.by).mod(u.n).mul(u.n)) as unknown as Node<'int'>;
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
    const shifted = fresh || this.field!.center.distanceTo(ground) > FIELD_STEP;
    const moved = this.groundMoved(opts);
    // The field's work is the frame's, with the other layers' builds: an item for what must be
    // done now (a shift, a requeue, mowing), then one for every 16 nodes.
    const shared = this.builds ?? this.terrain.builds;
    if (shared) this.claimShare(shared);
    const lease = layerLease(shared, this.ownBuilds, FIELD_BUDGET_MS, LEASE);
    let asked = false;
    const must = () => {
      if (!asked) lease.next();
      asked = true;
    };
    if (shifted) {
      // A field computed whole is no item of the budget: it is not charged, and it is not what
      // the lease takes an item of the frames to come to cost.
      if (!fresh) must();
      // The patch's nodes stay where they are; on another face or at another size, a new field.
      if (fresh || !this.field!.shift(ground, reach, R, this.reanchor))
        this.field = new GrassField(ground, reach, R);
      this.setTesters(ground, reach, fresh);
      this.built = this.mode;
      this.fitShells(this.field!, t.shells);
      this.dirty = true;
      this.stats.shifts++;
    }
    const f = this.field!;
    this.missingIn -= dt;
    if (fresh) {
      // Everything is computed now, from what the ground is now.
      this.startOver = false;
    } else if (this.startOver || moved) {
      // A town planned or a site cleared near the eye, or the ground itself changed: the whole
      // patch again, in the background.
      must();
      const changed = this.startOver;
      if (changed) f.next = f.queue.length;
      this.startOver = false;
      this.requeue(f, () => true);
      if (changed) f.mown = 0;
    } else if (this.missingIn <= 0) {
      this.missingIn = 0.5;
      if (this.townGone(f)) {
        // Asked again in the next frame's branch above.
        this.startOver = true;
      } else if (f.pending === 0 && f.state.includes(NODE_MISSING)) {
        must();
        this.requeue(f, (k) => f.state[f.slotOf(k)] === NODE_MISSING);
      }
    }
    // A field with nothing computed yet (the first frame, a jump) is computed whole: it would
    // otherwise grow from the center over a few frames.
    const all = fresh;
    if (f.mown < f.n * f.n) must();
    this.mow(f, f0);
    this.computeNodes(f, R, all ? Infinity : FIELD_BUDGET_MS, f0, all ? null : lease);
    this.stats.pending = f.pending;
    this.sinceUpload++;
    let rooted = false;
    if (
      uploadDue({
        dirty: this.dirty,
        shifted,
        done: f.pending === 0,
        sinceUpload: this.sinceUpload,
      })
    )
      rooted = this.upload(f, shifted);
    lease.close();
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
        // The pass binds every input, which sends what was waiting.
        this.wholeUnsent = false;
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
    this.stats.bare = this.shells && !this.gpuAnchor ? 1 : 0;
    this.stats.clumpMs = 0;
    this.stats.triangles =
      (this.clumps?.visible ? this.stats.clumps * BLADES * SEGMENTS * 2 : 0) +
      (this.shells?.visible ? this.stats.shellTriangles : 0);
  }

  /** The ground or what stands on it has changed: the patch is computed again, in the background. */
  refresh(): void {
    this.startOver = true;
  }

  /**
   * What a computed node's values come from besides its own place and data tile, and what no
   * caller tells the carpet of: the ground's lift (the fine relief's stamps, the settlements'
   * and sites' ground joining the edits, the furlongs, the exaggeration: `liftVersion`), the
   * edits' operators, the mesh options' parts, the world and its infrastructure. True when one
   * of them is not what it was at the last call: then the whole patch is looked at again. Towns
   * and cleared sites come through `refresh`, a walk's lines through `dropNear`, the water rules
   * through their version, and a data tile that was missing through the nodes waiting for it.
   */
  private groundMoved(opts: NonNullable<ReturnType<TerrainRenderer['meshOptions']>>): boolean {
    const now = groundCauses(this.terrain, opts, this.infra);
    const was = this.causes;
    let moved = was.length !== now.length;
    for (let k = 0; k < now.length; k++) {
      if (!Object.is(was[k], now[k])) moved = true;
      was[k] = now[k];
    }
    was.length = now.length;
    return moved;
  }

  /**
   * Whether a town's plan has come to or gone from the patch with no word to the carpet: the
   * settlements switched off (`WorldScene.settings.layers`), whose streets then stay mown, or on.
   * A plan that joins the city layer near the eye comes through `refresh`.
   */
  private townGone(f: GrassField): boolean {
    if (!this.testers) return false;
    const now = this.townGrass?.(f.center.clone().normalize(), (f.n >> 1) * FIELD_CELL) ?? null;
    return (now === null) !== (this.testers.town === null);
  }

  /**
   * The layer's weight in the shared scheduler's reserve: what it can use of a frame's budget
   * against one other layer that was turned away. At an even share the scheduler would hold half
   * the budget back for a layer that stops itself at FIELD_BUDGET_MS. A weight another hand set
   * stays.
   */
  private claimShare(builds: BuildScheduler): void {
    const set = builds.weights.get(LEASE);
    if (set !== undefined && set !== this.share) return;
    const rest = builds.budgetMs - FIELD_BUDGET_MS;
    const share = rest > 0 ? Math.min(1, FIELD_BUDGET_MS / rest) : 1;
    if (set !== share) builds.weights.set(LEASE, share);
    this.share = share;
  }

  /** The testers for the patch round `ground`: roads and paving, a town's plan. */
  private setTesters(ground: Readonly<Vec3d>, reach: number, fresh = true): void {
    const up0 = ground.clone().normalize();
    this.testers = {
      clear: this.infra?.clearTester(up0, reach, true) ?? null,
      town: this.townTester(up0, reach, ground.length(), fresh),
    };
  }

  /**
   * A town's tester for the patch round `up0`. A shift of the patch keeps the one it has while
   * the patch still lies within what that one was made for (WP-2.312): a tester goes through a
   * plan's every house, street and block when it is made, and again for each cell of ground a
   * point first asks of it, and a walk through a village shifts the patch every 4 m. Made anew
   * (`fresh`) when the patch is looked at again: a town planned, the ground changed.
   */
  private townTester(
    up0: Readonly<Vec3d>,
    reach: number,
    radius: number,
    fresh: boolean,
  ): ((d: Readonly<Vec3d>) => number) | null {
    const kept = this.townAt;
    if (
      !fresh &&
      kept &&
      kept.make === this.townGrass &&
      kept.up.distanceTo(up0) * radius + reach <= kept.reach
    )
      return kept.tester;
    const make = this.townGrass;
    const wide = reach + TOWN_SPARE;
    const tester = make?.(up0, wide) ?? null;
    this.townAt = { up: up0.clone(), reach: wide, make, tester };
    return tester;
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

  /** Queues the nodes `which` picks again, nearest the center first (their values stay). */
  private requeue(f: GrassField, which: (k: number) => boolean): void {
    f.requeue(which);
    // Fresh testers: towns planned since the patch was made.
    this.setTesters(f.center, (f.n >> 1) * FIELD_CELL);
  }

  /** Takes the grass off streets, houses and paving planned since the patch was made. */
  private mow(f: GrassField, start: number): void {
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
      (k) => {
        const s = f.slotOf(k);
        return f.state[s] === NODE_DONE && up[s * 4 + 3]! > 0;
      },
      (k) => {
        const s = f.slotOf(k);
        d.set(up[s * 4]!, up[s * 4 + 1]!, up[s * 4 + 2]!);
        return town?.(d) === 0 || (clear?.(d, 0.5, tuft) ?? false);
      },
      (k) => {
        f.cut(f.slotOf(k));
        this.dirty = true;
      },
      () => performance.now() - start > FIELD_BUDGET_MS,
    );
  }

  /**
   * Computes queued nodes until `budget` ms have passed since `start`, and, with a lease, for as
   * long as the frame's shared budget has room for 16 more or the next node was never computed.
   */
  private computeNodes(
    f: GrassField,
    R: number,
    budget: number,
    start: number,
    lease: BuildLease | null,
  ): void {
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
    const { pos, up, slope, wrapped } = f.data;
    let count = 0;
    while (f.next < f.queue.length) {
      // The clock, and the frame's budget, every 16 nodes.
      if ((count++ & 15) === 0) {
        if (performance.now() - start > budget) break;
        if (lease && !lease.next() && !f.nextOwed) break;
      }
      const k = f.queue[f.next++]!;
      const a = k % f.n;
      const b = Math.floor(k / f.n);
      // The node's slot: it stays there while the node is in the patch.
      const s = f.slotOf(k);
      cubeFaceUvToDirection(f.face, (f.i0 + a) / f.scale, (f.j0 + b) / f.scale, d);
      this.dirty = true;
      f.begin(s);
      const h = this.terrain.displaySurfaceAt(d, true, true) ?? 0;
      const r = R + h;
      const px = d.x * r;
      const py = d.y * r;
      const pz = d.z * r;
      pos[s * 4] = px - f.anchor.x;
      pos[s * 4 + 1] = py - f.anchor.y;
      pos[s * 4 + 2] = pz - f.anchor.z;
      pos[s * 4 + 3] = h / exaggeration;
      up[s * 4] = d.x;
      up[s * 4 + 1] = d.y;
      up[s * 4 + 2] = d.z;
      up[s * 4 + 3] = 0;
      // The fourth, the steepness's change, is the field's (`GrassField.settle`).
      wrapped[s * 4] = wrapWave(px);
      wrapped[s * 4 + 1] = wrapWave(py);
      wrapped[s * 4 + 2] = wrapWave(pz);
      slope.fill(0, s * 4, s * 4 + 4);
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
        f.end(s, k, NODE_MISSING);
        continue;
      }
      if (h <= 0.05) {
        f.end(s, k, NODE_DONE);
        continue;
      }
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
        s,
      );
      // What keeps grass off whatever the ground's look: water, roads and paving, a town's
      // streets and buildings; a town's greens and parks grow it whatever the cell's forest or
      // fields, in the green the ground draws there (cityGround.ts).
      // Bare rubble grows none either (a talus fan).
      let g = 1 - fan;
      const tw = this.testers?.town ? this.testers.town(d) : 1;
      if (tw >= TOWN_GREEN) slope[s * 4 + 3] = tw >= TOWN_PARK ? 2 : 1;
      else g *= tw;
      const level = tile.lake(fx, fy);
      if (level > NO_LAKE / 2 && level > h - 0.1) g = 0;
      // A river's water and a short bank (D-357): none in the channel, thin at its edge.
      if (g > 0 && CARPET_WATER.rivers)
        g *= carpetRiverMask(riverGap(riversAt(d), d, R, h / exaggeration));
      if (g > 0 && this.testers?.clear?.(d, 0.5, tuft)) g = 0;
      up[s * 4 + 3] = g;
      f.end(s, k, NODE_DONE);
    }
  }

  /**
   * What the GPU does not hold of the field goes to it: the nodes that changed since the last
   * upload, as ranges of the inputs' buffers. Whether anything went.
   */
  private upload(f: GrassField, shifted: boolean): boolean {
    f.settle();
    this.dirty = false;
    this.sinceUpload = 0;
    const st = this.stats;
    st.uploadCells = st.uploadBytes = st.uploadRanges = 0;
    // Nodes computed again to the values they had: nothing to send, and no pass for it.
    if (!shifted && !f.unsent && !this.wholeUnsent && this.gpuAnchor) return false;
    const inputs = this.gpu.inputs;
    const arrays = Object.fromEntries(
      INPUTS.map((k) => [k, inputs[k].array as Float32Array]),
    ) as Record<InputName, Float32Array>;
    const sent = f.flush(
      arrays,
      (name, start, count) => {
        inputs[name].addUpdateRange(start, count);
        inputs[name].needsUpdate = true;
      },
      this.wholeUnsent,
    );
    if (sent.whole) {
      for (const name of INPUTS) {
        inputs[name].clearUpdateRanges();
        inputs[name].needsUpdate = true;
      }
      this.wholeUnsent = true;
    }
    st.uploadCells = sent.cells;
    st.uploadBytes = sent.bytes;
    st.uploadRanges = sent.ranges;
    st.uploads++;
    // Where the patch's nodes lie in the buffers, for the clumps, the shells and the flowers.
    this.u.n.value = f.n;
    this.u.count.value = f.n * f.n;
    this.u.bx.value = f.baseX;
    this.u.by.value = f.baseY;
    this.u.flat.value.set(
      (((f.i0 % FLAT_WRAP) + FLAT_WRAP) % FLAT_WRAP) * FIELD_CELL,
      (((f.j0 % FLAT_WRAP) + FLAT_WRAP) % FLAT_WRAP) * FIELD_CELL,
    );
    this.gpuAnchor = f.anchor.clone();
    return true;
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
    shell.setIndex([0, 1, 2]);
    clump.instanceCount = shell.instanceCount = 0;
    return [
      new Mesh(clump, this.materials.clump),
      new Mesh(shell, this.materials.shell),
      ...this.flowers.sample(renderer as WebGPURenderer),
    ];
  }

  /** The clumps: one instance per cell of the lattice at `spacing` round the field. */
  private fillClumps(f: GrassField, spacing: number, range: number): void {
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
      this.clumps.renderOrder = CARPET_ORDER;
      this.group.add(this.clumps);
    }
    this.clumps.visible = true;
    // The instances within the range (the GPU keeps those the density keeps).
    this.stats.clumps = Math.round(count * (Math.PI / 4));
  }

  /**
   * The shells: the field's patch as triangles, drawn SHELLS times. The mesh is the patch's, not
   * the ground's: a vertex is a patch node, which finds its place, its lattice meters and the
   * rest in the field's buffers (`shellMaterial`), so a shift of the patch leaves the mesh as
   * it is and it is made again only for a patch of another size, and where the blade lattices'
   * wrap (every FLAT_WRAP lattice meters) lies in the patch: a quad across it would smear the
   * blade cells, so the mesh has none there, and is made again when the wrap's place in the
   * patch moves (at the shifts of some 120 m in 4 km).
   */
  private fitShells(f: GrassField, range: number): void {
    const n = f.n;
    // The patch's column and row whose quads lie across the wrap; none: n.
    const across = (first: number) =>
      Math.min(n, FLAT_WRAP - 1 - (((first % FLAT_WRAP) + FLAT_WRAP) % FLAT_WRAP));
    const seamA = across(f.i0);
    const seamB = across(f.j0);
    const seam = seamA * (n + 1) + seamB;
    if (this.shells && range > 0 && this.shellNodes === n && this.shellSeam === seam) return;
    if (this.shells) {
      dropMesh(this.shells);
      this.shells = null;
    }
    this.stats.shellTriangles = 0;
    this.shellNodes = 0;
    if (range <= 0) return;
    const index = new Uint32Array(
      (n - 1 - (seamA < n - 1 ? 1 : 0)) * (n - 1 - (seamB < n - 1 ? 1 : 0)) * 6,
    );
    let q = 0;
    for (let b = 0; b < n - 1; b++)
      for (let a = 0; a < n - 1; a++) {
        if (a === seamA || b === seamB) continue;
        const k = b * n + a;
        index[q++] = k;
        index[q++] = k + n;
        index[q++] = k + 1;
        index[q++] = k + 1;
        index[q++] = k + n;
        index[q++] = k + n + 1;
      }
    const g = new InstancedBufferGeometry();
    // A vertex per node; its position comes from the field's buffer.
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * n * 3), 3));
    g.setIndex(new BufferAttribute(index, 1));
    g.instanceCount = SHELLS;
    this.stats.shellTriangles = (index.length / 3) * SHELLS;
    this.shells = new Mesh(g, this.materials!.shell);
    this.shells.frustumCulled = false;
    this.shells.renderOrder = CARPET_ORDER;
    this.shellNodes = n;
    this.shellSeam = seam;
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
      // The four nodes' slots (`slotNode`).
      const ia = int(a).toVar();
      const ib = int(b).toVar();
      const k00 = this.slotNode(ia, ib).toVar();
      const k10 = this.slotNode(ia.add(1), ib).toVar();
      const k01 = this.slotNode(ia, ib.add(1)).toVar();
      const k11 = this.slotNode(ia.add(1), ib.add(1)).toVar();
      const lerp = (node: StorageBufferNode<'vec4'>) => {
        const e = (k: Node<'int'>) => node.element(k) as unknown as V4;
        return mix(mix(e(k00), e(k10), s), mix(e(k01), e(k11), s), t) as V4;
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
    const flatV = varyingProperty('vec2', 'vShellFlat');
    m.positionNode = Fn(() => {
      // The vertex is a patch node: its slot in the buffers, its place in lattice meters.
      const v = int(vertexIndex);
      const na = v.mod(u.n).toVar();
      const nb = v.div(u.n).toVar();
      const k = this.slotNode(na, nb).toVar();
      // Lattice meters, wrapped so float32 keeps the blade cells sharp: whole numbers, exact,
      // what the mesh held as an attribute when it was built at every shift. The mesh has no
      // quad across the wrap (`fitShells`).
      const raw = vec2(float(na), float(nb)).mul(FIELD_CELL).add(u.flat).toVar();
      flatV.assign(raw.sub(step(FLAT_WRAP, raw).mul(FLAT_WRAP)));
      const up = normalize((buf.up.element(k) as unknown as V4).xyz).toVar();
      const A = buf.albedo.element(k) as unknown as V4;
      const K = buf.kind.element(k) as unknown as V4;
      const S = buf.slope.element(k) as unknown as V4;
      const p0 = (buf.pos.element(k) as unknown as V4).xyz.toVar();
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
      const flat = flatV;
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
    this.shellNodes = 0;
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
