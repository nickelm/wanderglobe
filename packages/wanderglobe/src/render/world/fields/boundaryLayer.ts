/**
 * The fields' boundaries near the camera (WP-2.64c, D-769 to D-772): the wall kit's walls, hedges,
 * gates, stiles and cairns along the field boundaries (world/farmland/boundaries.ts), and the stone
 * faces of the stone-flagged terraces' risers (terraceFaces.ts).
 *
 * - **Chunks.** Level-11 tiles (about 380 m) within `range` of the eye are built a field cell at
 *   a time (`boundaryChunkSteps`, on the shared build budget) when their ground is resident, and
 *   kept while near; the cells' decisions are cached across chunks.
 * - **Drawing.** One instanced mesh per kit model (ten), plus one merged mesh of the terraces'
 *   faces: at most eleven draws. Each mesh's instances live in a pool that is never copied whole:
 *   a chunk's far blocks get a range of the far pools when it is built, and each of its squares
 *   (`BLOCKS`) a range of the near pools while the eye is within `nearRange` and a margin of what
 *   it holds; a range is written once and uploaded alone (`addUpdateRange`), and freed (zeroed)
 *   when it goes, at most `uploadMs` of it a frame. Instances hold their ends about their chunk's origin;
 *   each chunk has a slot in a uniform array that holds its origin less the eye (float64 first,
 *   every frame), so nothing is re-anchored as the eye moves (Rule 4). The vertex stage keeps a
 *   near instance within `nearRange` and a far block from there to `range`, shrinking into the
 *   ground over its last `fade` m, and folds the rest to a point.
 * - **On the drawn ground.** Each instance carries its two ends on the finest drawn surface (the
 *   one height function with its edits, as the bridges' footings read it) and is sheared between
 *   them in the vertex stage, its foot sunk under the lowest ground beneath it. A wall's height
 *   runs from the crest share at one end to the other's (`CREST`), its crest swells and dips
 *   along the line and the whole wall wavers a little sideways, all as functions of the line's
 *   length, so neighboring pieces join without a step.
 * - **Paint** (`boundaryPaint.ts`). Every surface is textured in the fragment stage along the
 *   line: the walls, stone stiles, rubble and cairns dry stone, the hedges' leaves the forest's
 *   leaf clusters at a hedge's scale (`bushTone`) lit as the cover's bushes are, the banks turf,
 *   the gates and timber stiles wood grain; each fades to its mean with the pixel's size.
 * - **Faces.** Each stone flight within `faceRange` is built a grid row at a time on the budget;
 *   the built faces are merged into one mesh when the set changes.
 *
 * Hidden above `maxAltitude` and while the terrain is exaggerated (the kit keeps its true size).
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  MeshBasicNodeMaterial,
  Vector4,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  atan,
  attribute,
  cross,
  dot,
  float,
  floor,
  Fn,
  int,
  length,
  max,
  mix,
  modelWorldMatrix,
  normalize,
  positionWorld,
  select,
  smoothstep,
  step,
  uniform,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { sceneArray } from '../../common/sceneUniforms';
import { placeCameraRelative } from '../../common/cameraRelative';
import { BuildScheduler, layerLease } from '../../common/buildScheduler';
import { cubeFaceUvToDirection as cubeCenter, directionToCubeFace } from '../../../core/coords';
import type { CubeFaceUv } from '../../../core/coords';
import {
  MAX_TILE_LEVEL,
  parseTileKey,
  TILE_TEXELS,
  tileForDirection,
  tileKeyString,
} from '../../../core/tiles';
import { FIELD_CELL } from '../../../world/canopy';
import type { WalkTiles } from '../infra/walkTiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { NO_LAKE } from '../../../world/gpu/tileSynth';
import { CANOPY_THRESHOLD } from '../../../world/canopy';
import type { BoundedCell } from '../../../world/farmland';
import type { TerraceFlight } from '../../../world/edits/terrace';
import { MATERIAL } from '../../../workers/materialKit';
import { libraryModel } from '../../common/models/threeModel';
import { materialTone } from '../../common/models/materialPaint';
import { soften } from '../../common/models/softForms';
import {
  dataTileFor,
  lakeSampler,
  mapSample,
  materialAt,
  surfaceSampler,
} from '../../common/terrain/tileMesh';
import type { MeshOptions } from '../../common/terrain/tileMesh';
import { castShadows } from '../lighting/objectShadow';
import { RAMP } from '../lighting/planetLighting';
import type { PlanetLighting } from '../lighting/planetLighting';
import { canopyLight } from '../forest/canopyPaint';
import { leanedNormal, pixelFootprint } from '../forest/forestPaint';
import { bushTone } from '../ground/coverPaint';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import {
  BOUNDARY_FLOATS,
  BOUNDARY_MODELS,
  boundaryChunkSteps,
  CHUNK_LEVEL,
  FAR_MODELS,
  KIT,
  KIT_LENGTH,
  SLOT_FLOAT,
} from './boundaryChunks';
import type { BoundaryChunk, BoundaryGround } from './boundaryChunks';
import { dryStone, lineNoise, turf, woodGrain } from './boundaryPaint';
import { terraceFace } from './terraceFaces';

import type { FaceGeometry, FaceSampler } from './terraceFaces';
import { GROUND_PROFILE } from '../../../profiles/ground';
import { dropMesh } from '../../common/dropMesh';

/**
 * The forest's density from which a boundary stops: the canopy's threshold less a margin, so
 * walls and hedges stay off a wood and its edge.
 */
const WOODED = CANOPY_THRESHOLD - 0.07;
/** The ground's albedo (linear) the bounce under the kit is lit from. */
const BOUNCE_GROUND = 0.45;
/** How far the kit's normals bend toward the vertical for its light (the cover's rocks' 0.45). */
const BEND = 0.45;
/** How far the eye moves before the chunks within reach are scanned again, m. */
const RESCAN_M = 40;
/** The chunks' slots in the offsets' uniform array. */
const SLOTS = 256;
/**
 * A square's near instances go up when the nearest of them may come within the near range and this
 * much (m), and down beyond the second.
 */
const BLOCK_MARGIN = [60, 120] as const;
/**
 * The far strip begins this much (m) within the near range. Each form goes by the middle of its own
 * piece, and a far block is four near ones long: where both ended on the range, up to half a block
 * of a line lay under neither.
 */
const FAR_LAP = 8;
/** The squares are weighed again each time the eye has moved this far (m). */
const PLACE_STEP_M = 4;
/** The kit's leaf clusters (m), a hedge's normal lean and its leaves' contrast. */
const HEDGE = {
  /** The foliage's lumps (m): they carry the hedge's shape, its hollows and most of the lean. */
  clump: 0.55,
  clumpContrast: 0.4,
  clumpLean: 0.22,
  /** How far the lumps' point wanders (m), so they never stand in rows. */
  clumpWarp: 0.22,
  /** The sprigs within them (m): a fine, soft speckle, warped so it never lines up. */
  sprig: 0.075,
  sprigContrast: 0.32,
  sprigLean: 0.22,
  warp: 0.06,
  fill: 0.35,
  hollow: 0.14,
  /** The leaves' normal turns this far to the one round the hedge's axis, this high (m). */
  round: 0.55,
  axis: 1.3,
  /** How far the leaves billow out and in (model m). */
  billow: 0.22,
} as const;
/** A wall's crest: its swell (m at two lengths along the line), the waver sideways (m). */
const CREST_SWELL = { long: [1.6, 0.04], short: [0.55, 0.016], rough: 2.5, waver: 0.05 } as const;
/** The tone along a line (a smooth swell, ± this, over this many m), instead of a per-piece tint. */
const LINE_TONE = { amount: 0.07, length: 5 } as const;

/** What each model's groups are painted as (the kit's `kind` per vertex). */
const KIND = { stone: 0, rubble: 1, heap: 2, leaf: 3, bank: 4, rail: 5, post: 6 } as const;
const KIND_OF_GROUP: Record<string, number> = {
  stone: KIND.stone,
  cope: KIND.stone,
  rubble: KIND.rubble,
  heap: KIND.heap,
  leaf: KIND.leaf,
  'leaf-dark': KIND.leaf,
  'leaf-light': KIND.leaf,
  bank: KIND.bank,
  rail: KIND.rail,
  post: KIND.post,
};
/** Where a stone model's cope starts (model m); none on the others. */
const COPE: Partial<Record<(typeof BOUNDARY_MODELS)[number], number>> = {
  'field-wall': 0.9,
  'field-wall-worn': 0.9,
  'field-wall-tumbled': 0.9,
  'field-wall-far': 0.9,
  'field-stile': 0.83,
};
/** The models drawn along the lines (their crest and tone follow the line); the rest are marks. */
const LINE_MODELS = new Set<string>([
  'field-wall',
  'field-wall-worn',
  'field-wall-tumbled',
  'field-wall-far',
  'field-hedge',
  'field-hedge-far',
]);
/** The materials' families. */
type Family = 'stone' | 'hedge' | 'wood';
const FAMILY: Record<(typeof BOUNDARY_MODELS)[number], Family> = {
  'field-wall': 'stone',
  'field-wall-worn': 'stone',
  'field-wall-tumbled': 'stone',
  'field-wall-far': 'stone',
  'field-hedge': 'hedge',
  'field-hedge-far': 'hedge',
  'field-gate': 'wood',
  'field-stile': 'stone',
  'field-stile-timber': 'wood',
  'field-cairn': 'stone',
};

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/**
 * A hedge's leaf vertex (model m) pushed out from the hedge's axis by a billow along the line:
 * two lengths of the line's noise, mixed with the height so the swells are rounded lumps, each
 * side of the hedge its own; the far model's by less. The bank stays as it is.
 */
function billow(local: V3, s: F, kind: F, far: F): V3 {
  const out = vec3(0, local.y.sub(HEDGE.axis), local.z);
  const dir = out.div(max(length(out), 1e-3));
  const sideSalt = select(local.z.greaterThan(0), float(0), float(37));
  const n = lineNoise(s.div(1.1).add(local.y.mul(1.3)).add(sideSalt), 61)
    .mul(0.65)
    .add(lineNoise(s.div(0.45).sub(local.y.mul(2.1)).add(sideSalt), 62).mul(0.35));
  const amount = select(far.greaterThan(0.5), float(HEDGE.billow * 0.5), float(HEDGE.billow))
    .mul(select(kind.lessThan(KIND.bank - 0.5), float(1), float(0)))
    .mul(smoothstep(0.3, 0.8, local.y));
  return local.add(dir.mul(n.mul(amount))) as V3;
}

/**
 * A mesh's instances: a typed array that grows by doubling, ranges handed out first-fit and
 * freed by zeroing (a zero instance folds to a point), each write uploaded as its own range.
 */
class InstancePool {
  data: Float32Array;
  buffer: InstancedInterleavedBuffer;
  /** One past the last instance in use. */
  high = 0;
  used = 0;
  private free: { start: number; count: number }[] = [];
  /** Instances written this frame (stats). */
  written = 0;

  constructor(
    private readonly geometry: InstancedBufferGeometry,
    capacity: number,
  ) {
    this.data = new Float32Array(capacity * BOUNDARY_FLOATS);
    this.buffer = this.attach();
  }

  private attach(): InstancedInterleavedBuffer {
    const g = this.geometry;
    const buffer = new InstancedInterleavedBuffer(this.data, BOUNDARY_FLOATS);
    g.setAttribute('iA', new InterleavedBufferAttribute(buffer, 3, 0));
    g.setAttribute('iB', new InterleavedBufferAttribute(buffer, 3, 3));
    g.setAttribute('iUp', new InterleavedBufferAttribute(buffer, 3, 6));
    g.setAttribute('iParams', new InterleavedBufferAttribute(buffer, 4, 9));
    g.setAttribute('iLine', new InterleavedBufferAttribute(buffer, 4, 13));
    g.setAttribute('iSlot', new InterleavedBufferAttribute(buffer, 1, SLOT_FLOAT));
    g.instanceCount = this.high;
    return buffer;
  }

  get capacity(): number {
    return this.data.length / BOUNDARY_FLOATS;
  }

  /** Writes `n` instances from `src` (from instance `from`) into a new range, its slot set. */
  add(src: Float32Array, from: number, n: number, slot: number): number {
    const F = BOUNDARY_FLOATS;
    let start = -1;
    for (let k = 0; k < this.free.length; k++) {
      const f = this.free[k]!;
      if (f.count < n) continue;
      start = f.start;
      f.start += n;
      f.count -= n;
      if (f.count === 0) this.free.splice(k, 1);
      break;
    }
    if (start < 0) {
      if (this.high + n > this.capacity) this.grow(this.high + n);
      start = this.high;
      this.high += n;
      this.geometry.instanceCount = this.high;
    }
    this.data.set(src.subarray(from * F, (from + n) * F), start * F);
    for (let i = 0; i < n; i++) this.data[(start + i) * F + SLOT_FLOAT] = slot;
    this.touch(start, n);
    this.used += n;
    this.written += n;
    return start;
  }

  /** Frees a range: zeroed, so its instances fold to a point until the range is used again. */
  remove(start: number, n: number): void {
    const F = BOUNDARY_FLOATS;
    this.data.fill(0, start * F, (start + n) * F);
    this.touch(start, n);
    this.used -= n;
    this.written += n;
    // Into the sorted free list by bisection, merged with its neighbors only.
    const free = this.free;
    let lo = 0;
    let hi = free.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (free[mid]!.start < start) lo = mid + 1;
      else hi = mid;
    }
    const prev = free[lo - 1];
    const next = free[lo];
    if (prev && prev.start + prev.count === start) {
      prev.count += n;
      if (next && prev.start + prev.count === next.start) {
        prev.count += next.count;
        free.splice(lo, 1);
      }
    } else if (next && start + n === next.start) {
      next.start = start;
      next.count += n;
    } else free.splice(lo, 0, { start, count: n });
    // The top range goes back to the unused tail.
    const top = free[free.length - 1];
    if (top && top.start + top.count === this.high) {
      this.high = top.start;
      free.pop();
      this.geometry.instanceCount = this.high;
    }
  }

  clear(): void {
    this.data.fill(0, 0, this.high * BOUNDARY_FLOATS);
    this.touch(0, this.high);
    this.free = [];
    this.high = 0;
    this.used = 0;
    this.geometry.instanceCount = 0;
  }

  private touch(start: number, n: number): void {
    if (n <= 0) return;
    this.buffer.addUpdateRange(start * BOUNDARY_FLOATS, n * BOUNDARY_FLOATS);
    this.buffer.needsUpdate = true;
  }

  /** A larger array (twice, or what is needed): a whole upload, rare. */
  private grow(need: number): void {
    const old = this.data;
    this.data = new Float32Array(Math.max(need, this.capacity * 2) * BOUNDARY_FLOATS);
    this.data.set(old);
    this.geometry.dispose();
    this.buffer = this.attach();
  }
}

/** A built chunk and where its instances are. */
interface Built {
  chunk: BoundaryChunk;
  key: string;
  slot: number;
  lastUsed: number;
  /** Per far model, the range's start (−1 none or not yet). */
  far: number[];
  farUp: boolean;
  /** Per square, per near model, the range's start (−1 none); null while the square is down. */
  blocks: (number[] | null)[];
  /** Whether it takes the place of one that had squares up, which then go up at once. */
  instead: boolean;
  /** How many squares within the near range are not up yet: the far strip stands in for them. */
  missing: number;
  /** How many squares are up, and how far its instances reach from the origin (m). */
  up: number;
  reach: number;
}

interface FaceJob {
  flight: TerraceFlight;
  run: Generator<void, FaceGeometry | null | 'pending'> | null;
  geometry: FaceGeometry | null;
  done: boolean;
  /** Frame of the last 'pending': waits a few frames before trying again. */
  retry: number;
}

export class FieldBoundaryLayer {
  readonly group = new Group();
  enabled: boolean = GROUND_PROFILE.layers.fieldBoundaries.enabled;
  /** The far strip reaches this far (m); the near kit `nearRange`. */
  range = GROUND_PROFILE.layers.fieldBoundaries.range[1];
  nearRange = GROUND_PROFILE.layers.fieldBoundaries.bands!.near!;
  /**
   * The stone faces of the terraces' risers within this distance (m), when `stoneFaces` is on. Off by
   * default (D-772): draped on the ramp they drew as jagged gray patches where the terrain's mesh
   * cut through them, the hard-edged look Niklas ruled out; `?terraceFaces=1` draws them.
   */
  faceRange = GROUND_PROFILE.layers.terraceFaces.range[1];
  stoneFaces = GROUND_PROFILE.layers.terraceFaces.enabled;
  /** The far strip shrinks into the ground over its last stretch (m). */
  readonly fade = uniform(200);
  private readonly rangeU = uniform(GROUND_PROFILE.layers.fieldBoundaries.range[1]);
  private readonly nearU = uniform(GROUND_PROFILE.layers.fieldBoundaries.bands!.near!);
  maxAltitude = GROUND_PROFILE.layers.fieldBoundaries.ceiling!;
  /** The most main-thread time a frame spends writing instances into the pools (ms). */
  uploadMs = 0.3;
  /** The world view's shared build budget; null: one of its own, `buildBudgetMs`. */
  builds: BuildScheduler | null = null;
  private readonly ownBuilds = new BuildScheduler();
  buildBudgetMs = 3;
  readonly stats = {
    chunks: 0,
    pending: 0,
    instances: 0,
    near: 0,
    far: 0,
    marks: 0,
    triangles: 0,
    draws: 0,
    faces: 0,
    faceTriangles: 0,
    /** Main-thread time of the last frame's update, building included (ms). */
    ms: 0,
    /** Of it, the writes into the pools (ms), and the most any frame spent on them. */
    copyMs: 0,
    copyMaxMs: 0,
    /** Of it, the chunks' building on the build budget (ms). */
    buildMs: 0,
    /** Squares up, and instances written into the pools this frame. */
    blocks: 0,
    written: 0,
  };
  private readonly chunks = new Map<string, Built>();
  private readonly cells = new Map<string, BoundedCell | null>();
  private readonly meshes: Mesh[] = [];
  private readonly pools: InstancePool[] = [];
  private readonly offsets = sceneArray(
    Array.from({ length: SLOTS }, () => new Vector4()),
    'vec4',
  );
  private readonly freeSlots: number[] = [];
  private faceMesh: Mesh | null = null;
  private readonly faces = new Map<TerraceFlight, FaceJob>();
  private facesDirty = false;
  private readonly materials: MeshBasicNodeMaterial[] = [];
  private readonly faceMaterial: MeshBasicNodeMaterial;
  private readonly faceAnchor = new Vec3d();
  private frame = 0;
  private lastWorld: unknown = null;
  private lastEdits: unknown = null;
  private lastVersion = 0;
  /** The operators the edits' stack held then. */
  private lastOperators = 0;
  /** The chunks the last scan wanted and the eye's direction then. */
  private wanted = new Map<string, TileKey>();
  private order: [string, TileKey][] = [];
  private lastRadial: Vec3d | null = null;
  /** Where the squares were last weighed, whether a chunk came or went since, what was left. */
  private placedAt: Vec3d | null = null;
  private placeDirty = true;
  private placeLeft = 0;
  private settled = false;
  /** The chunk being built, a cell at a time, and chunks to try again later. */
  private job: { key: string; tile: TileKey; run: Generator<void, BoundaryChunk | null> } | null =
    null;
  private readonly retry = new Map<string, number>();

  constructor(
    private readonly terrain: TerrainRenderer,
    lighting: PlanetLighting,
  ) {
    for (let k = SLOTS - 1; k >= 0; k--) this.freeSlots.push(k);
    const byFamily = new Map<Family, MeshBasicNodeMaterial>();
    this.faceMaterial = this.facesMaterial(lighting);
    BOUNDARY_MODELS.forEach((id, index) => {
      const m = libraryModel(id);
      const g = new InstancedBufferGeometry();
      g.setAttribute('position', new BufferAttribute(m.position, 3));
      g.setAttribute('normal', new BufferAttribute(m.normal, 3));
      g.setAttribute('color', new BufferAttribute(m.color, 3));
      g.setAttribute('ao', new BufferAttribute(m.ao, 1));
      g.setAttribute('soft', new BufferAttribute(m.soft, 4));
      g.setAttribute('tint', new BufferAttribute(m.tint, 3));
      // Per vertex: what it is painted as, far or near, where its cope starts, along a line.
      const kit = new Float32Array(m.triangles * 3 * 4);
      for (let t = 0; t < m.triangles; t++) {
        const name = m.groupNames[m.group[t]!]!;
        const kind = KIND_OF_GROUP[name];
        if (kind === undefined) throw new Error(`boundaries: ${id}: group "${name}" has no paint`);
        for (let v = 0; v < 3; v++) {
          const o = (t * 3 + v) * 4;
          kit[o] = kind;
          kit[o + 1] = FAR_MODELS.has(index) ? 1 : 0;
          kit[o + 2] = COPE[id] ?? 99;
          kit[o + 3] = LINE_MODELS.has(id) ? 1 : 0;
        }
      }
      g.setAttribute('kit', new BufferAttribute(kit, 4));
      const family = FAMILY[id];
      let material = byFamily.get(family);
      if (!material) {
        material = this.kitMaterial(lighting, family);
        byFamily.set(family, material);
        this.materials.push(material);
      }
      const near = id === 'field-hedge' || id === 'field-wall' ? 4096 : 1024;
      this.pools.push(new InstancePool(g, FAR_MODELS.has(index) ? 4096 : near));
      const mesh = new Mesh(g, material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.userData.model = id;
      if (!FAR_MODELS.has(index)) castShadows(mesh, 'buildings');
      this.group.add(mesh);
      this.meshes.push(mesh);
    });
  }

  /**
   * The kit's material for a family of models: each sheared between its instance's ends on the
   * ground, its chunk's offset from the eye added, and painted along its line.
   */
  private kitMaterial(lighting: PlanetLighting, family: Family): MeshBasicNodeMaterial {
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
    m.name = `field ${family}`;
    const slot = attribute('iSlot', 'float');
    const place = this.offsets.element(int(max(slot, 0))) as unknown as Node<'vec4'>;
    const offset = place.xyz as unknown as V3;
    const A = attribute('iA', 'vec3').add(offset);
    const B = attribute('iB', 'vec3').add(offset);
    const up = normalize(attribute('iUp', 'vec3'));
    const prm = attribute('iParams', 'vec4'); // height scale, thickness scale, sink, tint
    const ln = attribute('iLine', 'vec4'); // s0, s1, crest at A, crest at B
    const kit = attribute('kit', 'vec4'); // kind, far, cope (model m), along a line
    const axis = B.sub(A);
    const level = axis.sub(up.mul(dot(axis, up)));
    const runLength = max(length(level), 1e-3);
    const along = level.div(runLength);
    // +z to the right of +x with y up, as the specs are drawn.
    const side = normalize(cross(along, up));
    const mid = A.add(B).mul(0.5);
    const local = attribute('position', 'vec3');
    const t = local.x.div(KIT_LENGTH).add(0.5);
    const crest = mix(ln.z, ln.w, t);
    const sAt = mix(ln.x, ln.y, t);
    const onLine = kit.w;
    const apIn = varyingProperty('vec3', 'vFieldInscatter');
    const apTr = varyingProperty('vec3', 'vFieldTransmittance');
    const vLine = varyingProperty('vec3', 'vFieldLine');
    const vCope = varyingProperty('float', 'vFieldCope');
    const vTone = varyingProperty('float', 'vFieldTone');
    const noise1 = (x: F, salt: number) => lineNoise(x, salt);
    // A wall's crest: its share at this end, swelling along the line, rougher where it is worn.
    const swell = (y: F): F => {
      const band = smoothstep(0.55, 1.0, y.div(KIT.wall.height));
      const rough = float(1).add(float(1).sub(crest).mul(CREST_SWELL.rough));
      return noise1(sAt.div(CREST_SWELL.long[0]), 51)
        .mul(CREST_SWELL.long[1])
        .add(noise1(sAt.div(CREST_SWELL.short[0]), 52).mul(CREST_SWELL.short[1]))
        .mul(rough)
        .mul(band)
        .mul(family === 'stone' ? 1 : 0) as F;
    };
    const heightAt = (y: F): F =>
      y
        .mul(mix(float(1), crest, onLine))
        .add(swell(y).mul(onLine))
        .mul(prm.x) as F;
    m.positionNode = Fn(() => {
      const dist = length(mid);
      // Near instances within the near range, far blocks from there (and `w` m within it) to the
      // range; the far strip shrinks into the ground over the last of it. Freed instances (no
      // height) fold away.
      const far = kit.y.greaterThan(0.5);
      const keep = select(
        far,
        dist.greaterThanEqual(this.nearU.sub(place.w)).and(dist.lessThan(this.rangeU)),
        dist.lessThan(this.nearU),
      ).and(prm.x.greaterThan(0));
      const k = smoothstep(this.rangeU, this.rangeU.sub(this.fade), dist);
      // A hedge's leaves billow out and in along the line, each side its own way.
      const pos = (
        family === 'hedge' ? billow(local as V3, sAt, kit.x as F, kit.y as F) : local
      ) as V3;
      // The foot: vertices at the model's base sink under the lowest ground.
      const foot = float(1).sub(step(0.03, pos.y)).mul(prm.z);
      const y = heightAt(pos.y as F)
        .mul(k)
        .sub(foot);
      const waver = noise1(sAt.div(4.5).add(5), 53)
        .mul(CREST_SWELL.waver)
        .mul(onLine)
        .mul(family === 'stone' ? 1 : 0);
      const p = mid
        .add(axis.mul(local.x.div(KIT_LENGTH)))
        .add(up.mul(y))
        .add(side.mul(pos.z.mul(prm.y).add(waver)));
      const ap = lighting.atmosphere.aerialPerspective(
        modelWorldMatrix.mul(vec4(mid, 1)).xyz as V3,
        6,
      );
      apIn.assign(ap.inscatter);
      apTr.assign(ap.transmittance);
      vLine.assign(vec3(sAt, y, pos.z.mul(prm.y)));
      vCope.assign(heightAt(kit.z as F).mul(k));
      vTone.assign(
        select(
          onLine.greaterThan(0.5),
          noise1(sAt.div(LINE_TONE.length), 54).mul(LINE_TONE.amount).add(1),
          prm.w,
        ),
      );
      return select(keep, p, mid);
    })();
    // What the fragment stage reads, each through one varying (WebGPU allows 16).
    const soft = attribute('soft', 'vec4');
    const n0 = soften(attribute('normal', 'vec3') as V3, soft.xyz as V3);
    const sx = runLength.div(KIT_LENGTH);
    const vNormal = varying(
      along
        .mul(n0.x.div(sx))
        .add(up.mul(n0.y.div(prm.x.mul(mix(float(1), crest, onLine)))))
        .add(side.mul(n0.z.div(prm.y))),
      'vFieldNormal',
    );
    const vAlong = varying(along, 'vFieldAlong');
    const vUp = varying(up, 'vFieldUp');
    const flat = attribute('color', 'vec3').mul(attribute('ao', 'float')) as V3;
    const round = attribute('tint', 'vec3').mul(soft.w) as V3;
    const vBase = varying(soften(flat, round), 'vFieldBase');
    const vObj = varying(vec4(local, kit.x), 'vFieldObject');
    const vCap = varying(vec2(ln.x, abs(n0.x)), 'vFieldCap');
    m.colorNode = Fn(() => {
      const normal = normalize(vNormal) as V3;
      const alongF = normalize(vAlong) as V3;
      const upF = normalize(vUp) as V3;
      const sideF = normalize(cross(alongF, upF)) as V3;
      const base = vBase.mul(vTone) as V3;
      const fp = pixelFootprint(length(positionWorld) as F);
      const kind = vObj.w;
      const obj = vObj.xyz;
      const s0 = vCap.x as F;
      const groundLight = lighting.shadeDiffuse(
        vec3(BOUNCE_GROUND) as V3,
        upF,
        positionWorld as V3,
      );
      const u = vLine.x as F;
      const v = vLine.y as F;
      const z = vLine.z as F;
      if (family === 'hedge') {
        // Leaves: the forest's clusters at a hedge's scale, dark in the hollows and low down;
        // the bank: turf. Lit as the cover's bushes are.
        const p = vec3(u, v, z) as V3;
        const drift = vec3(
          lineNoise(u.mul(1.7).add(v.mul(2.3)), 74),
          lineNoise(u.mul(1.3).sub(z.mul(2.9)), 75),
          lineNoise(v.mul(1.9).add(z.mul(1.1)), 76),
        )
          .sub(0.5)
          .mul(HEDGE.clumpWarp * 2);
        const clump = bushTone(p.add(drift) as V3, fp, HEDGE.clump);
        // The sprigs' point wanders by a few cm with the line's noise, so their cells never
        // stand in rows like scales.
        const warp = vec3(
          lineNoise(v.mul(7.3).add(z.mul(5.1)), 71),
          lineNoise(u.mul(6.7).add(z.mul(4.3)), 72),
          lineNoise(u.mul(5.9).add(v.mul(6.1)), 73),
        )
          .sub(0.5)
          .mul(HEDGE.warp * 2);
        const sprig = bushTone(p.add(warp) as V3, fp, HEDGE.sprig);
        const isLeaf = kind.lessThan(KIND.bank - 0.5);
        const hollow = float(1).sub(smoothstep(0.4, 1, clump.s).mul(HEDGE.hollow));
        // The leaves light as one long rounded mass round the hedge's axis, not lump by lump.
        const radial = normalize(sideF.mul(z).add(upF.mul(v.sub(HEDGE.axis))));
        const rounded = normalize(
          mix(normal, radial, select(isLeaf, float(HEDGE.round), float(0))),
        );
        const low = smoothstep(0.3, 1.3, v).mul(0.28).add(0.72);
        const leafy = base
          .mul(mix(float(1), clump.tone, HEDGE.clumpContrast))
          .mul(mix(float(1), sprig.tone, HEDGE.sprigContrast))
          .mul(hollow)
          .mul(low) as V3;
        const leaf = {
          lean: clump.lean.mul(HEDGE.clumpLean).add(sprig.lean.mul(HEDGE.sprigLean)),
          s: clump.s,
        };
        const grass = base.mul(turf(vec3(u, v, z) as V3, fp)) as V3;
        const albedo = select(isLeaf, leafy, grass) as V3;
        const clumped = leanedNormal(
          rounded as V3,
          leaf.lean.mul(select(isLeaf, float(1), float(0))) as V3,
          alongF,
          upF,
          sideF,
        );
        const at = lighting.at(positionWorld as V3, clumped);
        const lit = canopyLight(
          lighting,
          albedo,
          clumped,
          positionWorld as V3,
          at,
          normalize(positionWorld.negate()) as V3,
          HEDGE.fill,
          leaf.s,
          select(isLeaf, float(1), float(0)) as F,
        ).add(albedo.mul(groundLight).mul(float(1).sub(dot(clumped, upF)).mul(0.5))) as V3;
        return lighting.applyAerial(lit, apIn as V3, apTr as V3);
      }
      let albedo: V3;
      let lean: V3;
      if (family === 'stone') {
        // Dry stone along the line; the end caps (facing along it) across it; the cairn round
        // its middle; spilled stones across both.
        const cap = vCap.y.greaterThan(0.7);
        const heap = kind.greaterThan(KIND.heap - 0.5);
        const rubble = kind.greaterThan(KIND.rubble - 0.5).and(heap.not());
        const uu = select(
          heap,
          atan(obj.z, obj.x).mul(0.9).add(s0),
          select(rubble, u.add(z.mul(0.5)), select(cap, z.add(s0), u)),
        ) as F;
        const st = dryStone(uu, v, fp, vCope as F);
        albedo = base.mul(st.tone) as V3;
        lean = alongF.mul(st.lean.x).add(upF.mul(st.lean.y)) as V3;
      } else {
        // Wood grain along each member: the rails along x, the posts up.
        const isRail = kind.lessThan(KIND.post - 0.5);
        const alongM = select(isRail, obj.x, obj.y) as F;
        const across = select(isRail, obj.y.add(obj.z), obj.x.add(obj.z)) as F;
        const member = select(isRail, floor(obj.y.mul(4)), floor(obj.x.mul(2).add(10))) as F;
        albedo = base.mul(woodGrain(alongM, across, member.add(s0), fp)) as V3;
        lean = vec3(0, 0, 0) as V3;
      }
      const bounce = albedo.mul(groundLight).mul(float(1).sub(dot(normal, upF).mul(0.5)));
      // Lit through a normal bent toward the vertical, as the cover's rocks are, the stones'
      // edges leaning it out: each face keeps its own shade, a side turned from a low sun reads
      // as shaded stone, not as a hole.
      const bent = normalize(normal.add(lean).add(upF.mul(BEND))) as V3;
      const shaded = lighting
        .shadeDiffuse(albedo, bent, positionWorld as V3, undefined, RAMP.bush)
        .add(bounce) as V3;
      return lighting.applyAerial(shaded, apIn as V3, apTr as V3);
    })();
    return m;
  }

  /** The faces' material: the rock's paint on the riser, lit with the ground's smooth normal. */
  private facesMaterial(lighting: PlanetLighting): MeshBasicNodeMaterial {
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
    m.name = 'terrace faces';
    // Over the ground by a little; the depth offset keeps the face in front of its riser.
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -2;
    const local = attribute('position', 'vec3');
    const apIn = varyingProperty('vec3', 'vFaceInscatter');
    const apTr = varyingProperty('vec3', 'vFaceTransmittance');
    m.positionNode = Fn(() => {
      const ap = lighting.atmosphere.aerialPerspective(
        modelWorldMatrix.mul(vec4(local, 1)).xyz as V3,
        6,
      );
      apIn.assign(ap.inscatter);
      apTr.assign(ap.transmittance);
      return local;
    })();
    const paint = attribute('paint', 'vec3');
    const albedo = attribute('color', 'vec3').mul(
      materialTone(paint.z as Node<'float'>, paint.xy as Node<'vec2'>),
    ) as V3;
    const normal = normalize(attribute('normal', 'vec3')) as V3;
    const shaded = lighting.shadeDiffuse(
      albedo,
      normal,
      positionWorld as V3,
      undefined,
      RAMP.boulder,
    );
    m.colorNode = lighting.applyAerial(shaded, apIn as V3, apTr as V3);
    return m;
  }

  update(eye: Readonly<Vec3d>, heightAboveGround: number): void {
    const t0 = performance.now();
    this.frame++;
    const world = this.terrain.currentWorld;
    const opts = this.terrain.meshOptions();
    const farm = world?.farmland ?? null;
    const edits = opts?.edits ?? null;
    const version = edits?.version ?? 0;
    const other = world !== this.lastWorld || edits !== this.lastEdits;
    if (other || version !== this.lastVersion) {
      // A settlement's ground joined the edits: only the chunks it reaches are another's.
      const { lastOperators } = this;
      if (other || !edits) this.clear();
      else {
        this.renew((t) => edits.stack.reachedSince(t, lastOperators, MAX_TILE_LEVEL));
        this.faces.clear();
        this.facesDirty = true;
      }
      this.lastWorld = world;
      this.lastEdits = edits;
      this.lastVersion = version;
      this.lastOperators = edits?.stack.operatorCount ?? 0;
    }
    const show =
      this.enabled &&
      world !== null &&
      opts !== null &&
      opts.mode === 'biome' &&
      heightAboveGround < this.maxAltitude &&
      this.terrain.exaggerationUniform.value === 1;
    this.group.visible = show;
    this.stats.copyMs = 0;
    this.stats.buildMs = 0;
    this.stats.written = 0;
    if (!show) {
      this.stats.ms = performance.now() - t0;
      return;
    }
    this.rangeU.value = this.range;
    this.nearU.value = this.nearRange;
    const R = opts.radius;
    const radial = eye.clone().normalize();
    const lease = layerLease(this.builds, this.ownBuilds, this.buildBudgetMs, 'boundaries');
    let pending = 0;
    // The chunks within reach: scanned again only when the eye has moved or work is left.
    const still =
      this.settled && this.lastRadial !== null && radial.distanceTo(this.lastRadial) * R < RESCAN_M;
    if (farm && !still) {
      const wanted = new Map<string, TileKey>();
      const side = ((Math.PI / 2) * R) / (1 << CHUNK_LEVEL);
      const reach = this.range + side;
      const { east, north } = frameOf(radial);
      const stepM = side / 2;
      const n = Math.ceil(reach / stepM);
      const d = new Vec3d();
      for (let j = -n; j <= n; j++)
        for (let i = -n; i <= n; i++) {
          if ((i * i + j * j) * stepM * stepM > reach * reach) continue;
          d.copy(radial)
            .addScaled(east, (i * stepM) / R)
            .addScaled(north, (j * stepM) / R)
            .normalize();
          const k = tileForDirection(d, CHUNK_LEVEL);
          wanted.set(tileKeyString(k), k);
        }
      // Nearest first.
      this.order = [...wanted.entries()]
        .map((e) => ({ e, d: tileDist(e[1], radial) }))
        .sort((a, b) => a.d - b.d)
        .map((x) => x.e);
      this.wanted = wanted;
      this.lastRadial = radial;
    }
    if (farm) {
      for (const s of this.wanted.keys()) {
        const b = this.chunks.get(s);
        if (b) b.lastUsed = this.frame;
      }
      // Build the nearest chunks not built, a cell at a time on the budget (nothing to do while
      // the eye is still and every chunk is built).
      const b0 = performance.now();
      const ground = still && !this.job ? null : this.groundFor(opts);
      let at = 0;
      while (ground && lease.next()) {
        if (!this.job) {
          while (at < this.order.length) {
            const [s, k] = this.order[at++]!;
            if ((this.chunks.has(s) && !this.stale.has(s)) || (this.retry.get(s) ?? 0) > this.frame)
              continue;
            this.job = { key: s, tile: k, run: boundaryChunkSteps(k, farm, ground, this.cells) };
            break;
          }
          if (!this.job) break;
        }
        const r = this.job.run.next();
        if (!r.done) continue;
        const { key } = this.job;
        this.job = null;
        if (!r.value) {
          this.retry.set(key, this.frame + 10);
          continue;
        }
        this.adopt(key, r.value);
      }
      this.stats.buildMs = performance.now() - b0;
      if (ground)
        for (const [s] of this.order) if (!this.chunks.has(s) || this.stale.has(s)) pending++;
    }
    // Chunks long out of reach go, their ranges freed.
    for (const [s, b] of this.chunks)
      if (!this.wanted.has(s) && this.frame - b.lastUsed > 120) this.drop(s, b);
    // The stone faces.
    pending += this.buildFaces(radial, R, opts, lease);
    lease.close();
    // Each chunk's offset from the eye (float64 first), and its squares up or down as the eye
    // comes and goes, within the frame's upload time; what is left waits for the next frames.
    const left = this.place(eye);
    this.settled = pending === 0 && farm !== null;
    this.stats.pending = pending + left;
    this.stats.chunks = this.chunks.size;
    if (this.cells.size > 200_000) this.cells.clear();
    for (const m of this.meshes) {
      m.position.set(0, 0, 0);
      m.visible = (m.geometry as InstancedBufferGeometry).instanceCount > 0;
    }
    if (this.facesDirty) this.mergeFaces(radial, R);
    if (this.faceMesh) placeCameraRelative(this.faceMesh, this.faceAnchor, eye);
    let draws = 0;
    for (const m of this.meshes) if (m.visible) draws++;
    if (this.faceMesh?.visible) draws++;
    this.stats.draws = draws;
    this.stats.ms = performance.now() - t0;
  }

  /** A built chunk takes a slot; its far blocks go up when it is next placed, this same frame. */
  private adopt(key: string, chunk: BoundaryChunk): void {
    const was = this.chunks.get(key);
    const instead = (was?.up ?? 0) > 0;
    if (was) this.drop(key, was);
    if (this.freeSlots.length === 0) {
      // The least recently used chunk out of reach gives its slot up.
      let worst: [string, Built] | null = null;
      for (const e of this.chunks)
        if (!this.wanted.has(e[0]) && (!worst || e[1].lastUsed < worst[1].lastUsed)) worst = e;
      if (!worst) return;
      this.drop(worst[0], worst[1]);
    }
    const slot = this.freeSlots.pop()!;
    this.chunks.set(key, {
      chunk,
      key,
      slot,
      lastUsed: this.frame,
      far: BOUNDARY_MODELS.map(() => -1),
      farUp: false,
      blocks: chunk.blocks.map(() => null),
      instead,
      missing: 0,
      up: 0,
      reach: Math.max(0, ...chunk.blocks.map((bk) => bk.center.length() + bk.reach)),
    });
    this.placeDirty = true;
  }

  /** A chunk goes: its ranges freed, its slot given back. */
  private drop(key: string, b: Built): void {
    const c0 = performance.now();
    for (const [model, start] of b.far.entries())
      if (start >= 0) this.pools[model]!.remove(start, b.chunk.counts[model]!);
    b.blocks.forEach((r, k) => {
      if (r) this.blockDown(b, k);
    });
    (this.offsets.array as Vector4[])[b.slot]!.set(0, 0, 0, 0);
    this.freeSlots.push(b.slot);
    this.chunks.delete(key);
    this.stale.delete(key);
    this.placeDirty = true;
    this.stats.copyMs += performance.now() - c0;
  }

  private blockDown(b: Built, k: number): void {
    const r = b.blocks[k]!;
    const bk = b.chunk.blocks[k]!;
    for (let model = 0; model < r.length; model++)
      if (r[model]! >= 0) this.pools[model]!.remove(r[model]!, bk.count[model]!);
    b.blocks[k] = null;
    b.up--;
  }

  private blockUp(b: Built, k: number): void {
    const bk = b.chunk.blocks[k]!;
    b.blocks[k] = bk.count.map((n, model) =>
      n > 0 && !FAR_MODELS.has(model)
        ? this.pools[model]!.add(b.chunk.data[model]!, bk.start[model]!, n, b.slot)
        : -1,
    );
    b.up++;
  }

  private farUp(b: Built): void {
    b.far = b.chunk.counts.map((n, model) =>
      n > 0 && FAR_MODELS.has(model)
        ? this.pools[model]!.add(b.chunk.data[model]!, 0, n, b.slot)
        : -1,
    );
    b.farUp = true;
  }

  /**
   * The chunks' offsets from the eye, and their ranges up and down: far blocks once built, a
   * square's near instances within the near range and its margin, nearest first, while the
   * frame's upload time lasts; squares beyond the second margin go at once. Returns how many
   * uploads are left for later frames.
   */
  private place(eye: Readonly<Vec3d>): number {
    const c0 = performance.now();
    const v = this.offsets.array as Vector4[];
    const near = this.nearRange;
    const o = new Vec3d();
    for (const b of this.chunks.values()) {
      o.copy(b.chunk.origin).sub(eye);
      const at = v[b.slot]!;
      at.set(o.x, o.y, o.z, at.w);
    }
    // The squares are weighed again only when the eye has moved a few meters, a chunk has come
    // or gone, or uploads are left over: a still eye costs the offsets alone.
    if (
      !this.placeDirty &&
      this.placeLeft === 0 &&
      this.placedAt !== null &&
      eye.distanceTo(this.placedAt) < PLACE_STEP_M
    )
      return 0;
    this.placeDirty = false;
    this.placedAt = new Vec3d().copy(eye);
    const up: { b: Built; k: number; d: number }[] = [];
    for (const b of this.chunks.values()) {
      if (!b.farUp) this.farUp(b);
      b.missing = 0;
      o.copy(b.chunk.origin).sub(eye);
      const od = o.length();
      // A chunk wholly beyond the squares' reach takes them all down; one wholly within it with
      // every square up has nothing to weigh.
      if (od - b.reach > near + BLOCK_MARGIN[1]) {
        if (b.up > 0)
          for (let k = 0; k < b.blocks.length; k++) if (b.blocks[k]) this.blockDown(b, k);
        continue;
      }
      if (b.up === b.blocks.length && od + b.reach < near + BLOCK_MARGIN[0]) continue;
      const blocks = b.chunk.blocks;
      for (let k = 0; k < blocks.length; k++) {
        const { center: c, reach } = blocks[k]!;
        const x = o.x + c.x;
        const y = o.y + c.y;
        const z = o.z + c.z;
        const d = Math.sqrt(x * x + y * y + z * z) - reach;
        if (b.blocks[k] && d > near + BLOCK_MARGIN[1]) this.blockDown(b, k);
        else if (!b.blocks[k] && d < near + BLOCK_MARGIN[0]) {
          up.push({ b, k, d });
          if (d < near) b.missing++;
        }
      }
    }
    up.sort((a, b) => Number(b.b.instead) - Number(a.b.instead) || a.d - b.d);
    let left = up.length;
    // What a chunk built anew had up goes up at once, in place of the old one's; then at least one
    // upload a frame, and as many as the frame's upload time allows.
    const u0 = performance.now();
    let budgeted = 0;
    for (const { b, k, d } of up) {
      if (!b.instead && budgeted++ > 0 && performance.now() - u0 > this.uploadMs) break;
      left--;
      this.blockUp(b, k);
      if (d < near) b.missing--;
    }
    // Where a square within the near range still waits, its chunk's far strip stands in for it.
    for (const b of this.chunks.values()) {
      b.instead = false;
      v[b.slot]!.w = b.missing > 0 ? near : FAR_LAP;
    }
    // The counts.
    let nearN = 0;
    let farN = 0;
    let marks = 0;
    let tris = 0;
    let written = 0;
    let blocks = 0;
    for (const b of this.chunks.values()) for (const r of b.blocks) if (r) blocks++;
    BOUNDARY_MODELS.forEach((id, model) => {
      const p = this.pools[model]!;
      tris += p.used * libraryModel(id).triangles;
      if (FAR_MODELS.has(model)) farN += p.used;
      else if (model >= 6) marks += p.used;
      else nearN += p.used;
      written += p.written;
      p.written = 0;
    });
    this.stats.near = nearN;
    this.stats.far = farN;
    this.stats.marks = marks;
    this.stats.instances = nearN + farN + marks;
    this.stats.triangles = tris;
    this.stats.blocks = blocks;
    this.stats.written += written;
    const ms = performance.now() - c0;
    this.stats.copyMs += ms;
    this.stats.copyMaxMs = Math.max(this.stats.copyMaxMs, this.stats.copyMs);
    this.placeLeft = left;
    return left;
  }

  /** The eye's point on the sea-level sphere, raised to its drawn ground where known. */
  private anchorFor(radial: Readonly<Vec3d>, R: number): Vec3d {
    const g = this.terrain.displayHeightAt(radial) ?? 0;
    return radial.clone().scale(R + g);
  }

  /**
   * The drawn ground at the finest level under a direction (the edits included, as the bridges'
   * footings read it): null on the sea and under a lake, undefined while its data is not resident
   * (it is asked for).
   */
  private groundFor(opts: MeshOptions): BoundaryGround {
    type S = {
      ground: ReturnType<typeof surfaceSampler>;
      lake: (sx: number, sy: number) => number;
      /** The forest's density 0..1 at a tile sample (the data's material word). */
      forest: (sx: number, sy: number) => number;
      t: TileKey;
    } | null;
    const samplers = new Map<string, S>();
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    return (d) => {
      const t = tileForDirection(d, MAX_TILE_LEVEL);
      const key = tileKeyString(t);
      let s = samplers.get(key);
      if (s === undefined) {
        const data = this.terrain.dataTile(dataTileFor(t));
        if (!data) {
          this.terrain.requestDataTile(dataTileFor(t), 1);
          s = null;
        } else {
          const [ox, oy] = mapSample(t, data.key, 0, 0);
          const scale = 2 ** (data.key.level - t.level);
          s = {
            ground: surfaceSampler(t, t.level, data, opts),
            lake: lakeSampler(t, data),
            forest: (sx, sy) => (materialAt(data, ox + sx * scale, oy + sy * scale) >>> 24) / 255,
            t,
          };
        }
        samplers.set(key, s);
      }
      if (!s) return undefined;
      directionToCubeFace(d, uv);
      const size = TILE_TEXELS * (1 << t.level);
      const sx = uv.u * size - t.x * TILE_TEXELS;
      const sy = uv.v * size - t.y * TILE_TEXELS;
      const h = s.ground(sx, sy, d);
      if (h <= 0.3) return null;
      const l = s.lake(sx, sy);
      if (l > NO_LAKE / 2 && l > h - 0.2) return null;
      // In a wood (and at its edge) no field is bounded: the trees stand there.
      if (s.forest(sx, sy) >= WOODED) return null;
      return h;
    };
  }

  /** The faces' sampler: the ground before the edits, its high band and the drawn ground. */
  private faceSampler(opts: MeshOptions): FaceSampler {
    type S = { plain: ReturnType<typeof surfaceSampler> } | null;
    const samplers = new Map<string, S>();
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    const plainOpts = { ...opts, edits: null };
    return (d) => {
      const t = tileForDirection(d, MAX_TILE_LEVEL);
      const key = tileKeyString(t);
      let s = samplers.get(key);
      if (s === undefined) {
        const data = this.terrain.dataTile(dataTileFor(t));
        if (!data) {
          this.terrain.requestDataTile(dataTileFor(t), 1);
          s = null;
        } else s = { plain: surfaceSampler(t, t.level, data, plainOpts) };
        samplers.set(key, s);
      }
      if (!s) return undefined;
      directionToCubeFace(d, uv);
      const size = TILE_TEXELS * (1 << t.level);
      const base = s.plain(uv.u * size - t.x * TILE_TEXELS, uv.v * size - t.y * TILE_TEXELS, d);
      if (base <= 0.3) return null;
      const hi = s.plain.high();
      const final = opts.edits ? opts.edits.apply(d, base, hi) : base;
      return { base, hi, final };
    };
  }

  /** Builds the stone faces within reach on the budget; the count still to build. */
  private buildFaces(
    radial: Readonly<Vec3d>,
    R: number,
    opts: MeshOptions,
    lease: ReturnType<typeof layerLease>,
  ): number {
    const flights = this.stoneFaces ? (opts.edits?.terraces ?? []) : [];
    const cos = Math.cos((this.faceRange + 300) / R);
    const near = new Set<TerraceFlight>();
    for (const f of flights) if (f.stone && f.center.dot(radial) >= cos) near.add(f);
    for (const [f, job] of this.faces)
      if (!near.has(f)) {
        this.faces.delete(f);
        if (job.geometry) this.facesDirty = true;
      }
    let pending = 0;
    let sampler: FaceSampler | null = null;
    // Nearest first.
    const order = [...near].sort((a, b) => b.center.dot(radial) - a.center.dot(radial));
    for (const f of order) {
      let job = this.faces.get(f);
      if (!job)
        this.faces.set(f, (job = { flight: f, run: null, geometry: null, done: false, retry: 0 }));
      if (job.done) continue;
      pending++;
      if (this.frame < job.retry) continue;
      sampler ??= this.faceSampler(opts);
      job.run ??= terraceFace(f, R, sampler, MATERIAL.none);
      while (lease.next()) {
        const r = job.run.next();
        if (!r.done) continue;
        job.run = null;
        if (r.value === 'pending') {
          job.retry = this.frame + 10;
          break;
        }
        job.done = true;
        job.geometry = r.value;
        if (r.value) this.facesDirty = true;
        pending--;
        break;
      }
      if (!job.done && job.run === null && job.retry <= this.frame) break;
      if (lease.over()) break;
    }
    let faces = 0;
    let tris = 0;
    for (const j of this.faces.values())
      if (j.geometry) {
        faces++;
        tris += j.geometry.triangles;
      }
    this.stats.faces = faces;
    this.stats.faceTriangles = tris;
    return pending;
  }

  /** The built faces merged into one mesh about the eye's ground point. */
  private mergeFaces(radial: Readonly<Vec3d>, R: number): void {
    this.facesDirty = false;
    if (this.faceMesh) {
      dropMesh(this.faceMesh);
      this.faceMesh = null;
    }
    const geos = [...this.faces.values()]
      .map((j) => j.geometry)
      .filter((g): g is FaceGeometry => !!g);
    const tris = geos.reduce((s, g) => s + g.triangles, 0);
    if (tris === 0) return;
    this.faceAnchor.copy(this.anchorFor(radial, R));
    const position = new Float32Array(tris * 9);
    const normal = new Float32Array(tris * 9);
    const color = new Float32Array(tris * 9);
    const paint = new Float32Array(tris * 9);
    let o = 0;
    for (const g of geos) {
      const dx = g.origin.x - this.faceAnchor.x;
      const dy = g.origin.y - this.faceAnchor.y;
      const dz = g.origin.z - this.faceAnchor.z;
      for (let k = 0; k < g.triangles * 3; k++) {
        position[(o + k) * 3] = g.position[k * 3]! + dx;
        position[(o + k) * 3 + 1] = g.position[k * 3 + 1]! + dy;
        position[(o + k) * 3 + 2] = g.position[k * 3 + 2]! + dz;
      }
      normal.set(g.normal, o * 3);
      color.set(g.color, o * 3);
      paint.set(g.paint, o * 3);
      o += g.triangles * 3;
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(position, 3));
    geo.setAttribute('normal', new BufferAttribute(normal, 3));
    geo.setAttribute('color', new BufferAttribute(color, 3));
    geo.setAttribute('paint', new BufferAttribute(paint, 3));
    const mesh = new Mesh(geo, this.faceMaterial);
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.faceMesh = mesh;
  }

  /** The chunks built before their ground or their paths changed: drawn until their new ones are in. */
  private readonly stale = new Set<string>();

  /** Builds the chunks with a field that a walk added to the world may cross anew. */
  dropNear(walks: WalkTiles): void {
    this.renew((t) => walks.touches(t, FIELD_CELL));
  }

  private renew(touched: (t: TileKey) => boolean): void {
    this.job = null;
    this.cells.clear();
    this.retry.clear();
    this.settled = false;
    for (const key of this.chunks.keys()) if (touched(parseTileKey(key))) this.stale.add(key);
  }

  clear(): void {
    this.settled = false;
    this.lastRadial = null;
    this.job = null;
    this.retry.clear();
    this.wanted = new Map();
    this.order = [];
    for (const b of this.chunks.values()) this.freeSlots.push(b.slot);
    this.chunks.clear();
    this.stale.clear();
    for (const p of this.pools) p.clear();
    this.cells.clear();
    this.faces.clear();
    this.facesDirty = true;
  }

  /**
   * Lets go of what the layer built (WP-2.138, a layer switched off): the chunks, the pools'
   * instances and their GPU buffers, the terraces' faces. The pools keep their models; three
   * uploads their buffers again when they are next drawn.
   */
  release(): void {
    this.clear();
    for (const m of this.meshes) {
      m.visible = false;
      m.geometry.dispose();
    }
    if (this.faceMesh) {
      dropMesh(this.faceMesh);
      this.faceMesh = null;
    }
  }

  dispose(): void {
    this.clear();
    for (const m of this.meshes) m.geometry.dispose();
    if (this.faceMesh) dropMesh(this.faceMesh);
    for (const m of this.materials) m.dispose();
    this.faceMaterial.dispose();
  }
}

function frameOf(up: Readonly<Vec3d>): { east: Vec3d; north: Vec3d } {
  const east = new Vec3d(0, 1, 0).cross(up);
  if (east.length() < 1e-6) east.set(1, 0, 0);
  east.normalize();
  return { east, north: new Vec3d(up.x, up.y, up.z).cross(east) };
}

/** Angular distance proxy of a tile's middle from a unit direction. */
function tileDist(t: TileKey, d: Readonly<Vec3d>): number {
  const c = tileCenter(t);
  return -c.dot(d);
}

const centers = new Map<string, Vec3d>();
function tileCenter(t: TileKey): Vec3d {
  const k = tileKeyString(t);
  let c = centers.get(k);
  if (!c) {
    const size = 1 << t.level;
    c = cubeCenter(t.face, (t.x + 0.5) / size, (t.y + 0.5) / size);
    if (centers.size > 4096) centers.clear();
    centers.set(k, c);
  }
  return c;
}
