/**
 * The flowers near the camera (WP-2.160b): heads on the grass carpet, placed by the GPU from the
 * carpet's own field where the bloom (`bloom.ts`) says so. Farther out the same bloom colors the
 * ground (`LandShading.surface`).
 *
 * - **Placed.** A compute pass each frame goes over the cells of a lattice of the cube face,
 *   `SPACING` m wide, round the field: a cell holds a bunch of `HEADS` flowers of one sort where a
 *   hash falls under the bloom's density at a node beside it. Bunches outside the view or the range
 *   are left out there, so what is drawn is what is seen: the pass counts them into the arguments
 *   of one indirect draw, and a meadow without flowers draws nothing.
 * - **Drawn.** A head is its painted picture (`flowerAtlas.ts`) on a fan of four triangles, its rim
 *   cupped or hanging, turned up and toward the eye, more so the farther it stands, so that a
 *   meadow seen from its edge is of flowers and not of lines; spikes stand upright. A stem is one
 *   triangle. 25 triangles a bunch.
 * - **With the grass.** A head stands at its sort's share of the grass's height round it and leans
 *   in the same gusts. From `THIN_FROM` m on fewer and larger heads stand, and over the last quarter
 *   of the range they shrink into the carpet, whose color has turned to theirs by then.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  IndirectStorageBufferAttribute,
  Mesh,
  MeshBasicNodeMaterial,
  StorageBufferAttribute,
  Vector2,
  Vector3,
  Vector4,
} from 'three/webgpu';
import type { ComputeNode, Node, StorageBufferNode, WebGPURenderer } from 'three/webgpu';
import {
  abs,
  atomicAdd,
  atomicStore,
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
  fwidth,
  If,
  instanceIndex,
  int,
  length,
  max,
  min,
  mix,
  modelWorldMatrix,
  normalize,
  positionWorld,
  select,
  sin,
  smoothstep,
  sqrt,
  step,
  storage,
  texture,
  uniform,
  uniformArray,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { FLOWER_COLUMNS, FLOWER_ROWS } from '../../../workers/flowerPaint';
import type { Vec3d } from '../../../core/vec3d';
import { placeCameraRelative } from '../../common/cameraRelative';
import { kernelReady } from '../../common/drawingPipelines';
import { dropMesh } from '../../common/dropMesh';
import { latticeHashNode } from '../../common/latticeHash';
import { bentNode } from './passerBend';
import { TALL_GRASS } from './passers';
import type { CullView } from '../../common/terrain/quadtree';
import { GROUND_PROFILE } from '../../../profiles/ground';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { BloomField, BloomSpot } from './bloom';
import { flowerTexture } from './flowerAtlas';
import { FLOWER_SORTS } from '../../../world/placement/flowerSorts';

type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
type F = Node<'float'>;

/** The bunches' lattice (m), the flowers of one, and how far apart they stand in it (m). */
const SPACING = 0.4;
export const HEADS = 5;
const BUNCH = 0.26;
/** From where fewer, larger heads stand (m), the share left at the range's end, and their size. */
const THIN_FROM = 5;
const THIN_TO = 0.12;
const FAR_SIZE = 1.8;
/** The share of the range over which they shrink into the carpet at its end. */
const FADE = 0.26;
/** The stems are drawn within (m). */
const STEMS = 16;
/** The cells of the widest lattice: the profile's range each way. */
const HALF_MAX = Math.ceil(GROUND_PROFILE.layers.flowers.range[1] / SPACING);
const CELLS = (2 * HALF_MAX + 1) ** 2;
/** Vertices of a head: a fan of four triangles and the stem's one. */
const HEAD_VERTICES = 15;
export const BUNCH_TRIANGLES = (HEADS * HEAD_VERTICES) / 3;
/** What a pass writes for a bunch: its foot and size; the stem's color, its sort and height; the
 * ground's slope and its hash. */
const PER_BUNCH = 3;
/** A tuft of the carpet at its full height (m): `CLUMP_HEIGHT` with its tallest blade. */
const GRASS_TIP = 0.42;

/** What the flowers read of the carpet they stand in (`GrassLayer`). */
export interface FlowerGround {
  /** The field's nodes: position and raw height, slope, the ground's albedo, and per node after
   * `nodes` of the carpet's own the bloom: density, its sorts packed, the grass's height. */
  readonly pos: StorageBufferAttribute;
  readonly slope: StorageBufferAttribute;
  readonly albedo: StorageBufferAttribute;
  readonly kind: StorageBufferAttribute;
  readonly nodes: number;
  /** Nodes across the field. */
  readonly n: Node<'int'>;
  /**
   * Where the field's node (a, b) lies in the buffers; without it, row by row (b n + a). The
   * carpet's nodes keep their slots while its patch shifts (`GrassField`).
   */
  slot?(a: Node<'int'>, b: Node<'int'>): Node<'int'>;
  /** The wind's sway at a ground point (the carpet's). */
  sway(foot: V3, up: V3, phase: F): { along: V3; lean: F };
}

/** Where the field lies this frame. */
export interface FlowerField {
  readonly i0: number;
  readonly j0: number;
  readonly n: number;
  /** What its positions are relative to (planet-centered, m). */
  readonly anchor: Vec3d;
  /** The ground point it lies round, where that is not the anchor: the flowers' up. */
  readonly center?: Vec3d;
}

/** The heads' corners: a fan round the middle for each, and its stem. */
function bunchGeometry(): BufferGeometry {
  const corner: number[] = [];
  const part: number[] = [];
  const fan = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const;
  for (let h = 0; h < HEADS; h++) {
    for (let k = 0; k < 4; k++)
      for (const [x, y] of [[0, 0] as const, fan[k]!, fan[(k + 1) % 4]!]) {
        corner.push(x, y, 0);
        part.push(h, 0);
      }
    for (const [x, y] of [
      [-1, 0],
      [1, 0],
      [0, 1],
    ] as const) {
      corner.push(x, y, 0);
      part.push(h, 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(corner), 3));
  g.setAttribute('flower', new BufferAttribute(new Float32Array(part), 2));
  return g;
}

export class FlowerLayer {
  readonly group = new Group();
  /** The profile's switch (`settings.layers.flowers`); the ground's color has `BloomField.strength`. */
  enabled = GROUND_PROFILE.layers.flowers.enabled;
  /** How far heads are drawn (m), the profile's range at most. */
  range = GROUND_PROFILE.layers.flowers.range[1];
  /** The mesh's place in the frame's opaque draws (the carpet's, `CARPET_ORDER`). */
  order = 0;
  readonly stats = {
    /** Bunches drawn, as `count` last read them, and their triangles. */
    bunches: 0,
    triangles: 0,
  };
  private ground: FlowerGround | null = null;
  private mesh: Mesh | null = null;
  private material: MeshBasicNodeMaterial | null = null;
  private kernels: readonly [ComputeNode, ComputeNode] | null = null;
  private held: StorageBufferAttribute | null = null;
  /** The draw's arguments: vertices, instances, first vertex, first instance. */
  private readonly args = new IndirectStorageBufferAttribute(
    new Uint32Array([HEADS * HEAD_VERTICES, 0, 0, 0]),
    1,
  );
  private placed = false;
  private readonly u = {
    /** The lattice: cells across, cell 0 in the field's nodes, its hash key. */
    cn: uniform(1, 'uint'),
    off: uniform(new Vector2()),
    key: uniform(new Vector2()),
    range: uniform(58),
    /** The anchor relative to the eye, the up there, and the view: forward, right, up, and the
     * tangents of its half angles. */
    offset: uniform(new Vector3()),
    up: uniform(new Vector3(0, 1, 0)),
    forward: uniform(new Vector3()),
    right: uniform(new Vector3()),
    over: uniform(new Vector3()),
    wide: uniform(new Vector2(1e6, 1e6)),
  };

  constructor(
    private readonly lighting: PlanetLighting,
    private readonly bloom: BloomField,
  ) {}

  /**
   * A place that flowers more than its meadow (an old ruin's court), by a key of its own; null
   * takes it away. It shows as heads near the camera and as the ground's color from afar.
   */
  setSpot(key: string, spot: BloomSpot | null): void {
    this.bloom.setSpot(key, spot);
  }

  /** The carpet the flowers stand in. */
  setGround(ground: FlowerGround): void {
    this.ground = ground;
  }

  /** Places and draws the flowers of `field` round the eye: each frame, after the carpet's own. */
  update(
    eye: Readonly<Vec3d>,
    field: FlowerField,
    view: CullView | undefined,
    renderer: WebGPURenderer,
  ): void {
    this.group.visible = false;
    if (!this.enabled || !this.ground) return;
    const half = Math.min(HALF_MAX, Math.ceil(this.range / SPACING));
    const per = 1 / SPACING;
    const ci = Math.floor((field.i0 + (field.n >> 1)) * per) - half;
    const cj = Math.floor((field.j0 + (field.n >> 1)) * per) - half;
    const { u } = this;
    u.cn.value = 2 * half + 1;
    u.off.value.set(ci - field.i0 * per, cj - field.j0 * per);
    u.key.value.set(((ci % 4096) + 4096) % 4096, ((cj % 4096) + 4096) % 4096);
    u.range.value = Math.min(this.range, half * SPACING);
    const o = field.anchor.clone().sub(eye);
    u.offset.value.set(o.x, o.y, o.z);
    const up = (field.center ?? field.anchor).clone().normalize();
    u.up.value.set(up.x, up.y, up.z);
    if (view) {
      const right = view.forward.clone().cross(view.up).normalize();
      const over = right.clone().cross(view.forward);
      const tall = Math.tan(view.fovY / 2);
      u.forward.value.set(view.forward.x, view.forward.y, view.forward.z);
      u.right.value.set(right.x, right.y, right.z);
      u.over.value.set(over.x, over.y, over.z);
      u.wide.value.set(tall * view.aspect, tall);
    } else u.wide.value.set(0, 0);
    const mesh = this.build(renderer);
    const [clear, place] = this.kernels!;
    // Both, or the draw would take one pass's count for another's bunches.
    const ready = [clear, place].map((k) => kernelReady(renderer, k));
    if (ready.every(Boolean)) {
      void renderer.compute([clear, place]);
      this.placed = true;
    }
    if (!this.placed) return;
    placeCameraRelative(mesh, field.anchor, eye);
    this.group.visible = true;
  }

  /** What has to be there before a first draw: the mesh, its material and the passes. */
  private build(renderer: WebGPURenderer): Mesh {
    this.held ??= new StorageBufferAttribute(new Float32Array(CELLS * PER_BUNCH * 4), 4);
    this.material ??= this.makeMaterial(renderer.samples > 1);
    this.kernels ??= this.makeKernels();
    if (!this.mesh) {
      const g = bunchGeometry();
      g.setIndirect(this.args);
      this.mesh = new Mesh(g, this.material);
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = this.order;
      this.group.add(this.mesh);
    }
    return this.mesh;
  }

  /** Has the passes and the mesh ready ahead, as `GrassLayer.sample`. */
  sample(renderer: WebGPURenderer): Mesh[] {
    if (!this.enabled || !this.ground) return [];
    this.build(renderer);
    for (const k of this.kernels!) kernelReady(renderer, k);
    const g = bunchGeometry();
    g.setDrawRange(0, 3);
    return [new Mesh(g, this.material!)];
  }

  /** Reads back how many bunches the last pass placed (the tools' and the tests' count). */
  async count(renderer: WebGPURenderer): Promise<number> {
    if (!this.placed) return 0;
    const a = new Uint32Array(await renderer.getArrayBufferAsync(this.args));
    this.stats.bunches = a[1]!;
    this.stats.triangles = a[1]! * BUNCH_TRIANGLES;
    return a[1]!;
  }

  private makeKernels(): readonly [ComputeNode, ComputeNode] {
    const g = this.ground!;
    const { u } = this;
    const read = (a: StorageBufferAttribute, n: number) =>
      storage(a, 'vec4', n).toReadOnly() as unknown as StorageBufferNode<'vec4'>;
    const pos = read(g.pos, g.nodes);
    const slope = read(g.slope, g.nodes);
    const albedo = read(g.albedo, g.nodes);
    const kind = read(g.kind, g.nodes * 2);
    const out = storage(this.held!, 'vec4', CELLS * PER_BUNCH);
    const args = storage(this.args, 'uint', 4).toAtomic() as unknown as StorageBufferNode<'uint'>;
    const clear = Fn(() => {
      atomicStore(args.element(0) as unknown as Node<'uint'>, HEADS * HEAD_VERTICES);
      atomicStore(args.element(1) as unknown as Node<'uint'>, 0);
    })()
      .compute(1, [1])
      .setName('flowers counted');
    const place = Fn(() => {
      const cell = instanceIndex;
      If(cell.lessThan(u.cn.mul(u.cn)), () => {
        const fi = float(cell.mod(u.cn));
        const fj = float(cell.div(u.cn));
        const hash = (k: number) =>
          latticeHashNode(vec3(u.key.x.add(fi), u.key.y.add(fj), 64 + k) as V3);
        // Its place, in the field's nodes (1 m apart).
        const x = fi.add(hash(1)).add(u.off.x).mul(SPACING).toVar();
        const y = fj.add(hash(2)).add(u.off.y).mul(SPACING).toVar();
        const last = float(g.n.sub(2));
        If(
          x
            .greaterThanEqual(0)
            .and(y.greaterThanEqual(0))
            .and(x.lessThan(last))
            .and(y.lessThan(last)),
          () => {
            const a = floor(x);
            const b = floor(y);
            const s = x.sub(a).toVar();
            const t = y.sub(b).toVar();
            // The four nodes round it, where the carpet keeps them.
            const slot =
              g.slot?.bind(g) ??
              ((i: Node<'int'>, j: Node<'int'>) => j.mul(g.n).add(i) as unknown as Node<'int'>);
            const ia = int(a).toVar();
            const ib = int(b).toVar();
            const k00 = slot(ia, ib).toVar();
            const k10 = slot(ia.add(1), ib).toVar();
            const k01 = slot(ia, ib.add(1)).toVar();
            const k11 = slot(ia.add(1), ib.add(1)).toVar();
            // The bloom of one of the four, each as often as it is near.
            const right = hash(3).lessThan(s);
            const beside = select(
              hash(4).lessThan(t),
              select(right, k11, k01),
              select(right, k10, k00),
            );
            const bloom = (kind.element(beside.add(g.nodes)) as unknown as V4).toVar();
            If(hash(5).lessThan(bloom.x), () => {
              const lerp = (node: StorageBufferNode<'vec4'>) => {
                const e = (i: Node<'int'>) => node.element(i) as unknown as V4;
                return mix(mix(e(k00), e(k10), s), mix(e(k01), e(k11), s), t) as V4;
              };
              const P = lerp(pos).xyz.toVar();
              const p = P.add(u.offset).toVar();
              const dist = length(p).toVar();
              const ahead = dot(p, u.forward);
              const seen = u.wide.x.equal(0).or(
                abs(dot(p, u.right))
                  .lessThan(ahead.mul(u.wide.x).add(1.5))
                  .and(abs(dot(p, u.over)).lessThan(ahead.mul(u.wide.y).add(1.5))),
              );
              // Fewer and larger with the distance, then into the carpet.
              const away = smoothstep(THIN_FROM, u.range, dist).toVar();
              const stay = smoothstep(0, 0.15, mix(1.15, THIN_TO, away).sub(hash(6)));
              const range = u.range.mul(mix(0.84, 1, hash(7)));
              const fade = smoothstep(0, 1, range.sub(dist).div(range.mul(FADE)));
              const size = stay.mul(fade).toVar();
              If(seen.and(size.greaterThan(0.02)), () => {
                const at = int(atomicAdd(args.element(1) as unknown as Node<'uint'>, 1))
                  .mul(PER_BUNCH)
                  .toVar();
                const pick = hash(8);
                const s1 = bloom.y.mod(16);
                const s2 = floor(bloom.y.div(16)).mod(16);
                const s3 = floor(bloom.y.div(256));
                const sort = select(pick.lessThan(0.46), s1, select(pick.lessThan(0.91), s2, s3));
                const grown = size.mul(mix(1, FAR_SIZE, away));
                out.element(at).assign(vec4(P, grown));
                // The height in the sort's fraction: under 1 m.
                const tall = min(bloom.z.mul(GRASS_TIP), 0.95);
                out
                  .element(at.add(1))
                  .assign(vec4(lerp(albedo).xyz, sort.add(0.01).add(tall.mul(fade))));
                out.element(at.add(2)).assign(vec4(lerp(slope).xyz, hash(9)));
              });
            });
          },
        );
      });
    })()
      .compute(CELLS, [64])
      .setName('flowers placed');
    return [clear, place] as unknown as readonly [ComputeNode, ComputeNode];
  }

  private makeMaterial(multisampled: boolean): MeshBasicNodeMaterial {
    const L = this.lighting;
    const { u } = this;
    const g = this.ground!;
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
    m.name = 'flowers';
    m.alphaToCoverage = multisampled;
    const bunches = storage(
      this.held!,
      'vec4',
      CELLS * PER_BUNCH,
    ).toReadOnly() as unknown as StorageBufferNode<'vec4'>;
    const sorts = uniformArray(
      FLOWER_SORTS.map((s) => new Vector4(s.size, s.tall ?? 0, s.height, s.cup)),
      'vec4',
    );
    const uvV = varyingProperty('vec2', 'vFlowerUv');
    const stemV = varyingProperty('float', 'vFlowerStem');
    const toneV = varyingProperty('vec3', 'vFlowerTone');
    const normalV = varyingProperty('vec3', 'vFlowerNormal');
    const apIn = varyingProperty('vec3', 'vFlowerInscatter');
    const apTr = varyingProperty('vec3', 'vFlowerTransmittance');
    m.positionNode = Fn(() => {
      const at = int(instanceIndex).mul(PER_BUNCH);
      const A = (bunches.element(at) as unknown as V4).toVar();
      const B = (bunches.element(at.add(1)) as unknown as V4).toVar();
      const C = (bunches.element(at.add(2)) as unknown as V4).toVar();
      const corner = attribute('position', 'vec3');
      const part = attribute('flower', 'vec2');
      const isStem = part.y;
      const key = floor(C.w.mul(65536));
      const hash = (k: number) => latticeHashNode(vec3(key, part.x, k) as V3);
      const sortIs = floor(B.w).toVar();
      const sort = (sorts.element(int(sortIs)) as unknown as V4).toVar();
      const up = u.up as unknown as V3;
      const t0 = normalize(cross(up, vec3(0.0001, 1, 0.0002))).toVar();
      const t1 = cross(up, t0).toVar();
      // Its foot: round the bunch's, on the slope there.
      const turn = part.x.add(hash(1).mul(0.8)).mul((2 * Math.PI) / HEADS);
      const out = sqrt(hash(2)).mul(BUNCH).add(0.03);
      const aside = t0
        .mul(cos(turn))
        .add(t1.mul(sin(turn)))
        .mul(out)
        .toVar();
      const foot = A.xyz
        .add(aside)
        .add(up.mul(dot(C.xyz, aside)))
        .toVar();
      const toEye = normalize(modelWorldMatrix.mul(vec4(foot, 1)).xyz.negate()).toVar();
      const dist = length(modelWorldMatrix.mul(vec4(foot, 1)).xyz);
      const size = A.w.mul(mix(0.72, 1.25, hash(3))).toVar();
      const height = fract(B.w)
        .mul(sort.z)
        .mul(mix(0.84, 1.12, hash(4)))
        .toVar();
      const { along, lean } = g.sway(A.xyz as V3, up, C.w as F);
      const bend = along
        .mul(lean.mul(height))
        .sub(up.mul(lean.mul(lean).mul(0.5).mul(height)))
        .toVar();
      const top = foot.add(up.mul(height)).add(bend).toVar();
      // A flat head looks up and toward the eye; a spike stands, its picture turned to the eye.
      const spike = step(0.001, sort.y).toVar();
      const jitter = t0.mul(hash(5).sub(0.5)).add(t1.mul(hash(6).sub(0.5)));
      const level = normalize(toEye.sub(up.mul(dot(toEye, up))));
      const facing = normalize(
        up.add(level.mul(mix(0.35, 1.05, smoothstep(2, 16, dist)))).add(jitter.mul(0.7)),
      );
      const n = normalize(mix(facing, level, spike)).toVar();
      const x0 = normalize(cross(up.add(jitter.mul(mix(0.1, 0.35, spike))), n)).toVar();
      const y0 = cross(n, x0).toVar();
      const spin = hash(7)
        .mul(2 * Math.PI)
        .mul(spike.oneMinus());
      const ax = x0.mul(cos(spin)).add(y0.mul(sin(spin)));
      const ay = y0.mul(cos(spin)).sub(x0.mul(sin(spin)));
      const half = size.mul(sort.x).mul(0.5);
      const halfTall = mix(half, size.mul(sort.y).mul(0.5), spike);
      const rim = length(corner.xy).mul(0.7);
      const head = top
        .add(ax.mul(corner.x.mul(half)))
        .add(ay.mul(corner.y.mul(halfTall)))
        .add(up.mul(halfTall.mul(spike).mul(0.9)))
        .add(n.mul(rim.mul(half).mul(sort.w)));
      const thick = smoothstep(STEMS, STEMS * 0.6, dist)
        .mul(0.006)
        .mul(min(A.w, 1));
      const stem = mix(foot, top, corner.y).add(
        normalize(cross(up, toEye)).mul(corner.x.mul(thick)),
      );
      const p = mix(head, stem, isStem).toVar();
      // And it gives way to who passes, head and stem, as the grass it stands in does (WP-2.228b).
      const rel = (v: Node) => modelWorldMatrix.mul(vec4(v as V3, 1)).xyz as V3;
      const whole = height.add(size.mul(sort.y).mul(spike)).toVar();
      const flex = smoothstep(...TALL_GRASS, whole) as F;
      p.addAssign(bentNode(rel(p), { foot: rel(foot), up, height: whole, flex }));
      const ap = L.atmosphere.aerialPerspective(modelWorldMatrix.mul(vec4(p, 1)).xyz as V3, 3);
      apIn.assign(ap.inscatter);
      apTr.assign(ap.transmittance);
      // Inside the tile by half a texel of its smallest level.
      const tile = vec2(sortIs.mod(FLOWER_COLUMNS), floor(sortIs.div(FLOWER_COLUMNS)));
      const mirrored = select(hash(8).lessThan(0.5), float(-1), float(1));
      uvV.assign(
        tile
          .add(vec2(corner.x.mul(mirrored), corner.y).mul(0.48).add(0.5))
          .div(vec2(FLOWER_COLUMNS, FLOWER_ROWS)),
      );
      stemV.assign(isStem);
      // No two heads quite alike: lighter and darker, a little warmer and cooler.
      const light = mix(0.86, 1.1, hash(9));
      const warm = hash(10).sub(0.5).mul(0.14);
      toneV.assign(
        mix(
          vec3(light.mul(warm.add(1)), light, light.mul(warm.negate().add(1))),
          B.xyz.mul(vec3(0.82, 1, 0.75)),
          isStem,
        ),
      );
      // Lit as the ground it stands on, and a little by its own lie.
      normalV.assign(normalize(up.sub(C.xyz).add(n.mul(mix(0.45, 0, isStem)))));
      return p;
    })();
    const atlas = texture(flowerTexture());
    m.colorNode = Fn(() => {
      const leaf = (atlas.sample(uvV) as unknown as V4).toVar();
      const sharp = clamp(
        leaf.a
          .sub(0.42)
          .div(max(fwidth(leaf.a), 1e-3))
          .add(0.5),
        0,
        1,
      );
      const isStem = stemV.greaterThan(0.5);
      const cover = select(isStem, float(1), multisampled ? sharp : step(0.42, leaf.a)).toVar();
      If(cover.lessThan(0.05), () => {
        Discard();
      });
      const albedo = mix(leaf.xyz, vec3(1), stemV).mul(toneV).toVar() as unknown as V3;
      const normal = normalize(normalV) as V3;
      const at = L.at(positionWorld as V3, normal);
      const lit = L.shadeDiffuse(albedo, normal, positionWorld as V3, at);
      // The light through the petals with the sun behind them.
      const toEye = normalize(positionWorld.negate());
      const through = max(dot(toEye.negate(), L.sunDirection), 0).mul(0.3).add(0.05);
      const glow = albedo.mul(at.sunlight).mul(through);
      return vec4(L.applyAerial(lit.add(glow) as V3, apIn as V3, apTr as V3), cover);
    })() as unknown as V4;
    return m;
  }

  /** Lets go of the mesh and the bunches' buffer (the layer switched off). */
  release(): void {
    if (this.mesh) dropMesh(this.mesh);
    this.mesh = null;
    this.placed = false;
    this.group.visible = false;
    this.stats.bunches = this.stats.triangles = 0;
  }

  dispose(): void {
    this.release();
    this.material?.dispose();
  }
}
