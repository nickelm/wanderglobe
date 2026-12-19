/**
 * The fields' boundaries near the camera (WP-2.64c, D-769 to D-772): the wall kit's walls, hedges,
 * gates, stiles and cairns along the field boundaries (world/farmland/boundaries.ts), and the stone
 * faces of the stone-flagged terraces' risers (terraceFaces.ts).
 *
 * - **Chunks.** Level-11 tiles (about 380 m) within `range` of the eye are built once
 *   (`boundaryChunk`, on the shared build budget) when their ground is resident, and kept while
 *   near; the cells' decisions are cached across chunks.
 * - **Drawing.** One instanced mesh per kit model (ten), plus one merged mesh of the terraces'
 *   faces: at most eleven draws. When the eye has moved `reanchor` m or the chunks change, every
 *   chunk's instances within reach are copied into the meshes relative to an anchor at the eye
 *   (float64 first): the near kit within `nearRange`, the far strip's blocks from there to `range`,
 *   shrinking into the ground over its last `fade` m.
 * - **On the drawn ground.** Each instance carries its two ends on the finest drawn surface (the
 *   one height function with its edits, as the bridges' footings read it) and is sheared between
 *   them in the vertex stage, its foot sunk under the lowest ground beneath it.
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
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  attribute,
  cross,
  dot,
  float,
  Fn,
  length,
  max,
  modelWorldMatrix,
  normalize,
  positionWorld,
  smoothstep,
  step,
  uniform,
  varyingProperty,
  vec3,
  vec4,
} from 'three/tsl';
import { placeCameraRelative } from '../../common/cameraRelative';
import { BuildScheduler, layerLease } from '../../common/buildScheduler';
import { cubeFaceUvToDirection as cubeCenter, directionToCubeFace } from '../../../core/coords';
import type { CubeFaceUv } from '../../../core/coords';
import { MAX_TILE_LEVEL, TILE_TEXELS, tileForDirection, tileKeyString } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { NO_LAKE } from '../../../world/gpu/tileSynth';
import { FIELD_BOUNDARY } from '../../../world/farmland';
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
import type { PlanetLighting, RampClass } from '../lighting/planetLighting';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import {
  BOUNDARY_FLOATS,
  BOUNDARY_MODELS,
  boundaryChunk,
  CHUNK_LEVEL,
  FAR_MODELS,
  KIT_LENGTH,
} from './boundaryChunks';
import type { BoundaryChunk, BoundaryGround } from './boundaryChunks';
import { terraceFace } from './terraceFaces';

import type { FaceGeometry, FaceSampler } from './terraceFaces';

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

type V3 = Node<'vec3'>;

interface Built {
  chunk: BoundaryChunk;
  lastUsed: number;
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
  enabled: boolean = FIELD_BOUNDARY.enabled;
  /** The far strip reaches this far (m); the near kit `nearRange`. */
  range = 1500;
  nearRange = 450;
  /**
   * The stone faces of the terraces' risers within this distance (m), when `stoneFaces` is on. Off by
   * default (D-772): draped on the ramp they drew as jagged gray patches where the terrain's mesh
   * cut through them, the hard-edged look Niklas ruled out; `?terraceFaces=1` draws them.
   */
  faceRange = 1100;
  stoneFaces = false;
  /** The far strip shrinks into the ground over its last stretch (m). */
  readonly fade = uniform(200);
  private readonly rangeU = uniform(1500);
  maxAltitude = 2500;
  /** Instances are copied again when the eye has moved this far (m). */
  reanchor = 40;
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
    /** Of it, the copy into the meshes (ms), on the frames that copy. */
    copyMs: 0,
  };
  private readonly chunks = new Map<string, Built>();
  private readonly cells = new Map<string, BoundedCell | null>();
  private readonly meshes: Mesh[] = [];
  private faceMesh: Mesh | null = null;
  private readonly faces = new Map<TerraceFlight, FaceJob>();
  private facesDirty = false;
  private readonly material: MeshBasicNodeMaterial;
  private readonly faceMaterial: MeshBasicNodeMaterial;
  private readonly anchor = new Vec3d();
  private readonly faceAnchor = new Vec3d();
  private anchored = false;
  private dirty = false;
  private frame = 0;
  private lastWorld: unknown = null;
  private lastEdits: unknown = null;
  /** The chunks the last scan wanted, all built, and the eye's direction then. */
  private wanted = new Map<string, TileKey>();
  private lastRadial: Vec3d | null = null;
  private settled = false;

  constructor(
    private readonly terrain: TerrainRenderer,
    lighting: PlanetLighting,
  ) {
    // The bushes' wide wrap for the hedges and the stone alike: a wall's shaded side under a low
    // sun reads as shaded stone, never as a black band (the boulders' narrow wrap drew it so).
    this.material = this.kitMaterial(lighting, RAMP.bush);
    this.faceMaterial = this.facesMaterial(lighting);
    for (const id of BOUNDARY_MODELS) {
      const m = libraryModel(id);
      const g = new InstancedBufferGeometry();
      g.setAttribute('position', new BufferAttribute(m.position, 3));
      g.setAttribute('normal', new BufferAttribute(m.normal, 3));
      g.setAttribute('color', new BufferAttribute(m.color, 3));
      g.setAttribute('ao', new BufferAttribute(m.ao, 1));
      g.setAttribute('soft', new BufferAttribute(m.soft, 4));
      g.setAttribute('tint', new BufferAttribute(m.tint, 3));
      g.setAttribute('paint', new BufferAttribute(m.paint, 3));
      this.setInstances(g, new Float32Array(BOUNDARY_FLOATS), 0);
      const mesh = new Mesh(g, this.material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.userData.model = id;
      if (!FAR_MODELS.has(this.meshes.length)) castShadows(mesh, 'buildings');
      this.group.add(mesh);
      this.meshes.push(mesh);
    }
  }

  /** The kit's material: each model sheared between its instance's ends on the ground. */
  private kitMaterial(lighting: PlanetLighting, ramp: RampClass): MeshBasicNodeMaterial {
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
    const A = attribute('iA', 'vec3');
    const B = attribute('iB', 'vec3');
    const up = normalize(attribute('iUp', 'vec3'));
    const prm = attribute('iParams', 'vec4'); // height scale, thickness scale, sink, tint
    const axis = B.sub(A);
    const level = axis.sub(up.mul(dot(axis, up)));
    const runLength = max(length(level), 1e-3);
    const along = level.div(runLength);
    // +z to the right of +x with y up, as the specs are drawn.
    const side = normalize(cross(along, up));
    const mid = A.add(B).mul(0.5);
    const local = attribute('position', 'vec3');
    const apIn = varyingProperty('vec3', 'vFieldInscatter');
    const apTr = varyingProperty('vec3', 'vFieldTransmittance');
    m.positionNode = Fn(() => {
      // The far strip shrinks into the ground over the last of the range.
      const dist = modelWorldMatrix.mul(vec4(mid, 1)).xyz.length();
      const k = smoothstep(this.rangeU, this.rangeU.sub(this.fade), dist);
      // The foot: vertices at the model's base sink under the lowest ground.
      const foot = float(1).sub(step(0.03, local.y)).mul(prm.z);
      const p = mid
        .add(axis.mul(local.x.div(KIT_LENGTH)))
        .add(up.mul(local.y.mul(prm.x).mul(k).sub(foot)))
        .add(side.mul(local.z.mul(prm.y)));
      const ap = lighting.atmosphere.aerialPerspective(
        modelWorldMatrix.mul(vec4(p, 1)).xyz as V3,
        6,
      );
      apIn.assign(ap.inscatter);
      apTr.assign(ap.transmittance);
      return p;
    })();
    const soft = attribute('soft', 'vec4');
    const n0 = soften(attribute('normal', 'vec3') as V3, soft.xyz as V3);
    const sx = runLength.div(KIT_LENGTH);
    const normal = normalize(
      along
        .mul(n0.x.div(sx))
        .add(up.mul(n0.y.div(prm.x)))
        .add(side.mul(n0.z.div(prm.y))),
    ) as V3;
    const paint = attribute('paint', 'vec3');
    const flat = attribute('color', 'vec3').mul(attribute('ao', 'float')) as V3;
    const round = attribute('tint', 'vec3').mul(soft.w) as V3;
    const albedo = soften(flat, round)
      .mul(prm.w)
      .mul(materialTone(paint.z as Node<'float'>, paint.xy as Node<'vec2'>)) as V3;
    // The boulders' ramp, and the light the ground throws back onto faces turned from the sky,
    // as the cover's rocks take it: a wall's shaded side reads as shaded stone, never black.
    const groundLight = lighting.shadeDiffuse(
      vec3(BOUNCE_GROUND) as V3,
      up as V3,
      positionWorld as V3,
    );
    const bounce = albedo.mul(groundLight).mul(float(1).sub(dot(normal, up).mul(0.5)));
    // Lit through a normal bent toward the vertical, as the cover's rocks are: each face keeps
    // its own shade, but a side turned from a low sun reads as shaded stone, not as a hole.
    const bent = normalize(normal.add(up.mul(BEND))) as V3;
    const shaded = lighting
      .shadeDiffuse(albedo, bent, positionWorld as V3, undefined, ramp)
      .add(bounce) as V3;
    m.colorNode = lighting.applyAerial(shaded, apIn as V3, apTr as V3);
    return m;
  }

  /** The faces' material: the rock's paint on the riser, lit with the ground's smooth normal. */
  private facesMaterial(lighting: PlanetLighting): MeshBasicNodeMaterial {
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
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

  private setInstances(g: InstancedBufferGeometry, data: Float32Array, count: number): void {
    const buffer = new InstancedInterleavedBuffer(data, BOUNDARY_FLOATS);
    g.setAttribute('iA', new InterleavedBufferAttribute(buffer, 3, 0));
    g.setAttribute('iB', new InterleavedBufferAttribute(buffer, 3, 3));
    g.setAttribute('iUp', new InterleavedBufferAttribute(buffer, 3, 6));
    g.setAttribute('iParams', new InterleavedBufferAttribute(buffer, 4, 9));
    g.instanceCount = count;
  }

  update(eye: Readonly<Vec3d>, heightAboveGround: number): void {
    const t0 = performance.now();
    this.frame++;
    const world = this.terrain.currentWorld;
    const opts = this.terrain.meshOptions();
    const farm = world?.farmland ?? null;
    if (world !== this.lastWorld || (opts?.edits ?? null) !== this.lastEdits) {
      this.clear();
      this.lastWorld = world;
      this.lastEdits = opts?.edits ?? null;
    }
    const show =
      this.enabled &&
      world !== null &&
      opts !== null &&
      opts.mode === 'biome' &&
      heightAboveGround < this.maxAltitude &&
      this.terrain.exaggerationUniform.value === 1;
    this.group.visible = show;
    if (!show) {
      this.stats.ms = performance.now() - t0;
      return;
    }
    this.rangeU.value = this.range;
    const R = opts.radius;
    const radial = eye.clone().normalize();
    const lease = layerLease(this.builds, this.ownBuilds, this.buildBudgetMs, 'boundaries');
    let pending = 0;
    // The chunks within reach: scanned again only when the eye has moved or work is left.
    const still =
      this.settled &&
      this.lastRadial !== null &&
      radial.distanceTo(this.lastRadial) * R < RESCAN_M;
    const wanted = still ? this.wanted : new Map<string, TileKey>();
    if (farm && still) for (const s of wanted.keys()) this.chunks.get(s)!.lastUsed = this.frame;
    if (farm && !still) {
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
      const order = [...wanted.entries()].sort(
        (a, b) => tileDist(a[1], radial) - tileDist(b[1], radial),
      );
      let open = true;
      for (const [s, k] of order) {
        const b = this.chunks.get(s);
        if (b) {
          b.lastUsed = this.frame;
          continue;
        }
        if (!open || !lease.next()) {
          open = false;
          pending++;
          continue;
        }
        const chunk = boundaryChunk(k, farm, this.groundFor(opts), this.cells);
        if (!chunk) {
          pending++;
          continue;
        }
        this.chunks.set(s, { chunk, lastUsed: this.frame });
        this.dirty = true;
      }
    }
    for (const [s, b] of this.chunks)
      if (!wanted.has(s) && this.frame - b.lastUsed > 120) {
        this.chunks.delete(s);
        this.dirty = true;
      }
    // The stone faces.
    pending += this.buildFaces(radial, R, opts, lease);
    lease.close();
    if (!still) {
      this.wanted = wanted;
      this.lastRadial = radial;
    }
    this.settled = pending === 0 && farm !== null;
    this.stats.pending = pending;
    this.stats.chunks = this.chunks.size;
    if (this.cells.size > 200_000) this.cells.clear();
    // Copy into the meshes when the eye has moved or the chunks changed.
    const ground = this.anchorFor(radial, R);
    if (this.dirty || !this.anchored || ground.distanceTo(this.anchor) > this.reanchor) {
      const c0 = performance.now();
      this.anchor.copy(ground);
      this.anchored = true;
      this.dirty = false;
      this.assemble(eye);
      this.stats.copyMs = performance.now() - c0;
    }
    for (const m of this.meshes) {
      placeCameraRelative(m, this.anchor, eye);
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

  /** The eye's point on the sea-level sphere, raised to its drawn ground where known. */
  private anchorFor(radial: Readonly<Vec3d>, R: number): Vec3d {
    const g = this.terrain.displayHeightAt(radial) ?? 0;
    return radial.clone().scale(R + g);
  }

  /** Every chunk's instances within reach, into the meshes about the anchor. */
  private assemble(eye: Readonly<Vec3d>): void {
    const F = BOUNDARY_FLOATS;
    const near2 = this.nearRange * this.nearRange;
    const far2 = this.range * this.range;
    const counts = BOUNDARY_MODELS.map(() => 0);
    // First pass: counts; second: copy.
    const keep = (
      c: BoundaryChunk,
      model: number,
      i: number,
      ox: number,
      oy: number,
      oz: number,
    ) => {
      const d = c.data[model]!;
      const o = i * F;
      const mx = (d[o]! + d[o + 3]!) / 2 + ox;
      const my = (d[o + 1]! + d[o + 4]!) / 2 + oy;
      const mz = (d[o + 2]! + d[o + 5]!) / 2 + oz;
      const r2 = mx * mx + my * my + mz * mz;
      return FAR_MODELS.has(model) ? r2 >= near2 && r2 < far2 : r2 < near2;
    };
    const offsets = [...this.chunks.values()].map(
      (b) =>
        [
          b.chunk,
          b.chunk.origin.x - eye.x,
          b.chunk.origin.y - eye.y,
          b.chunk.origin.z - eye.z,
        ] as const,
    );
    for (const [c, ox, oy, oz] of offsets)
      for (let model = 0; model < BOUNDARY_MODELS.length; model++)
        for (let i = 0; i < c.counts[model]!; i++)
          if (keep(c, model, i, ox, oy, oz)) counts[model]!++;
    const arrays = counts.map((n) => new Float32Array(Math.max(1, n) * F));
    const at = BOUNDARY_MODELS.map(() => 0);
    const ax = this.anchor;
    for (const [c, ox, oy, oz] of offsets) {
      // From the chunk's origin to the anchor, in float64.
      const dx = c.origin.x - ax.x;
      const dy = c.origin.y - ax.y;
      const dz = c.origin.z - ax.z;
      for (let model = 0; model < BOUNDARY_MODELS.length; model++) {
        const d = c.data[model]!;
        const out = arrays[model]!;
        for (let i = 0; i < c.counts[model]!; i++) {
          if (!keep(c, model, i, ox, oy, oz)) continue;
          const o = i * F;
          const w = at[model]! * F;
          out[w] = d[o]! + dx;
          out[w + 1] = d[o + 1]! + dy;
          out[w + 2] = d[o + 2]! + dz;
          out[w + 3] = d[o + 3]! + dx;
          out[w + 4] = d[o + 4]! + dy;
          out[w + 5] = d[o + 5]! + dz;
          for (let q = 6; q < F; q++) out[w + q] = d[o + q]!;
          at[model]!++;
        }
      }
    }
    let near = 0;
    let far = 0;
    let marks = 0;
    let tris = 0;
    BOUNDARY_MODELS.forEach((id, model) => {
      const g = this.meshes[model]!.geometry as InstancedBufferGeometry;
      g.dispose();
      this.setInstances(g, arrays[model]!, counts[model]!);
      tris += counts[model]! * libraryModel(id).triangles;
      if (FAR_MODELS.has(model)) far += counts[model]!;
      else if (model >= 6) marks += counts[model]!;
      else near += counts[model]!;
    });
    this.stats.near = near;
    this.stats.far = far;
    this.stats.marks = marks;
    this.stats.instances = near + far + marks;
    this.stats.triangles = tris;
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
      this.group.remove(this.faceMesh);
      this.faceMesh.geometry.dispose();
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

  clear(): void {
    this.settled = false;
    this.lastRadial = null;
    this.chunks.clear();
    this.cells.clear();
    this.faces.clear();
    this.facesDirty = true;
    this.dirty = true;
  }

  dispose(): void {
    this.clear();
    for (const m of this.meshes) m.geometry.dispose();
    this.faceMesh?.geometry.dispose();
    this.material.dispose();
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
