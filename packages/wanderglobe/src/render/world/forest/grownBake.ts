/**
 * The grown trees' impostors, baked on the GPU (P-078, WP-2.248c): the middle form drawn from every
 * direction of the hemi-octahedron (`impostors.ts`) into the frames of the forest's atlas, so that
 * `impostorMaterial` draws a grown tree far off as it draws today's kinds.
 *
 * - **The same look.** The frames are drawn with the tree's own material (`GrownTreeOptions.bake`):
 *   its colors, its cut-out leaves, its normals, without light. A card is turned toward the frame's
 *   eye as it is turned toward the player's (`CARD_EASE`): at rest, its edge-on cards leave the crown
 *   thinner than the tree it takes over from.
 * - **Drawn large, then reduced.** All 64 frames in one draw at `BAKE_SAMPLES` times the cell; a
 *   kernel then takes each level of the atlas from the levels before it, coverage-weighted, and lets
 *   the crown's color run into the empty texels round it, as the CPU's bake does.
 * - **Beside the page.** The kernels compile off the page, and so does the material where the
 *   renderer has `DrawingPipelines`; `step` is called once a frame and does one tree at most, some
 *   tenths of a millisecond of the page's time.
 */
import {
  InstancedBufferGeometry,
  Mesh,
  NearestFilter,
  NoColorSpace,
  OrthographicCamera,
  RenderTarget,
  Scene,
  UnsignedByteType,
  Vector3,
  Color,
} from 'three/webgpu';
import type { BufferGeometry, Node, Texture, WebGPURenderer } from 'three/webgpu';
import {
  abs,
  cross,
  Discard,
  dot,
  float,
  If,
  instanceIndex,
  max,
  normalize,
  outputStruct,
  property,
  select,
  sqrt,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { DrawingPipelines } from '../../common/drawingPipelines';
import type { GrownBake, GrownTreeMaterial } from './grownTree';
import { IMPOSTOR_CELL, IMPOSTOR_FRAMES, IMPOSTOR_MAX_LOD } from './impostors';
import type { ImpostorAtlas, ImpostorBounds } from './impostors';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** The frames are drawn at this many times the cell, a side; a power of two. */
export const BAKE_SAMPLES = 4;
/** Texels a side of one tree's frames in the atlas. */
const SIDE = IMPOSTOR_FRAMES * IMPOSTOR_CELL;

/** The frame being baked: the tree's bounds, shared by every kind's bake material. */
export interface BakeFrame {
  center: { value: Vector3 };
  radius: { value: number };
  /** 1 for a tree without its leaves. */
  bare: { value: number };
}
export const bakeFrame = (): BakeFrame => ({
  center: uniform(new Vector3()) as unknown as { value: Vector3 },
  radius: uniform(1) as unknown as { value: number },
  bare: uniform(0) as unknown as { value: number },
});

/** The material's side of the bake: an instance a frame, all in one target. */
export function bakeView(f: BakeFrame, reversedDepth: boolean): GrownBake {
  const N = IMPOSTOR_FRAMES;
  const i = float(instanceIndex);
  const at = vec2(i.mod(N), i.div(N).floor());
  // `hemiOctDecode` and `frameBasis` (impostors.ts).
  const p = at
    .div(N - 1)
    .mul(2)
    .sub(1);
  const x = p.x.add(p.y).mul(0.5);
  const z = p.x.sub(p.y).mul(0.5);
  const forward = normalize(vec3(x, max(float(1).sub(abs(x)).sub(abs(z)), 0), z)) as V3;
  const ref = select(abs(forward.y).greaterThan(0.999), vec3(0, 0, -1), vec3(0, 1, 0));
  const right = normalize(cross(ref as V3, forward));
  const up = cross(forward, right);
  const center = f.center as unknown as V3;
  const radius = f.radius as unknown as F;
  // The point in its own frame (0..1 across it) and toward the eye (of the radius).
  const spot = varyingProperty('vec3', 'vBakeSpot');
  const second = property('vec4', 'bakeNormal');
  return {
    view: forward,
    bare: f.bare as unknown as F,
    place(point) {
      const q = point.sub(center).div(radius);
      const own = vec2(dot(q, right), dot(q, up)).mul(0.5).add(0.5);
      const uv = at.add(own).div(N);
      const toward = dot(q, forward);
      spot.assign(vec3(own, toward));
      const near = toward.mul(reversedDepth ? 0.5 : -0.5).add(0.5);
      // Row 0 is the target's top, and the atlas's bottom.
      return vec4(uv.x.mul(2).sub(1), float(1).sub(uv.y.mul(2)), near, 1) as V4;
    },
    write(albedo, normal) {
      // A leaf that reaches out of its frame stays out of the next one.
      If(
        abs(spot.x.sub(0.5))
          .max(abs(spot.y.sub(0.5)))
          .greaterThan(0.5),
        () => {
          Discard();
        },
      );
      second.assign(vec4(normal.mul(0.5).add(0.5), spot.z.mul(0.5).add(0.5)));
      return vec4(sqrt(albedo), 1) as V4;
    },
    out: (color) => outputStruct(color, second) as unknown as Node,
  };
}

const LEVELS = IMPOSTOR_MAX_LOD + 1;
/** Texels of a tree's levels before `l`. */
const before = (l: number) => {
  let n = 0;
  for (let k = 0; k < l; k++) n += (SIDE >> k) ** 2;
  return n;
};

/**
 * `reduce` takes one level's texels from the drawing (level 0) or from the level before, `fill`
 * writes a level out with the empty texels near the tree filled within each frame.
 */
const KERNELS = /* wgsl */ `
struct Level { side: u32, cell: u32, at: u32, was: u32, step: u32, first: u32, p0: u32, p1: u32 };
@group(0) @binding(0) var<uniform> level: Level;
@group(0) @binding(1) var<storage, read_write> texels: array<vec4f>;
@group(0) @binding(2) var drawnColor: texture_2d<f32>;
@group(0) @binding(3) var drawnNormal: texture_2d<f32>;
@group(0) @binding(4) var outColor: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(5) var outNormal: texture_storage_2d<rgba8unorm, write>;

// Two vectors a texel: linear color and coverage; normal and depth (-1..1), each its mean.
@compute @workgroup_size(8, 8)
fn reduce(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= level.side || id.y >= level.side) { return; }
  var color = vec4f(0.0);
  var normal = vec4f(0.0);
  for (var j = 0u; j < level.step; j++) {
    for (var i = 0u; i < level.step; i++) {
      let p = id.xy * level.step + vec2u(i, j);
      var c: vec4f;
      var n: vec4f;
      if (level.first == 1u) {
        c = textureLoad(drawnColor, p, 0);
        c = vec4f(c.rgb * c.rgb, c.a);
        n = textureLoad(drawnNormal, p, 0) * 2.0 - 1.0;
      } else {
        let o = (level.was + p.y * level.side * 2u + p.x) * 2u;
        c = texels[o];
        n = texels[o + 1u];
      }
      color += vec4f(c.rgb * c.a, c.a);
      normal += n * c.a;
    }
  }
  let w = max(color.a, 1e-6);
  let o = (level.at + id.y * level.side + id.x) * 2u;
  let long = length(normal.xyz);
  texels[o] = vec4f(color.rgb / w, color.a / f32(level.step * level.step));
  texels[o + 1u] = vec4f(select(vec3f(0.0, 1.0, 0.0), normal.xyz / long, long > 1e-6), normal.w / w);
}

const REACH = 4;
@compute @workgroup_size(8, 8)
fn fill(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= level.side || id.y >= level.side) { return; }
  let o = (level.at + id.y * level.side + id.x) * 2u;
  var color = texels[o];
  var normal = texels[o + 1u];
  if (color.a <= 0.0) {
    let cell = i32(level.cell);
    let p = vec2i(id.xy);
    let lo = (p / cell) * cell;
    var sum = 0.0;
    var c = vec3f(0.0);
    var n = vec4f(0.0);
    for (var j = -REACH; j <= REACH; j++) {
      for (var i = -REACH; i <= REACH; i++) {
        let q = p + vec2i(i, j);
        if (any(q < lo) || any(q >= lo + cell)) { continue; }
        let k = (level.at + u32(q.y) * level.side + u32(q.x)) * 2u;
        if (texels[k].a <= 0.0) { continue; }
        // The nearest texels count for nearly all.
        let d = f32(i * i + j * j);
        let w = 1.0 / (d * d);
        sum += w;
        c += texels[k].rgb * w;
        n += texels[k + 1u] * w;
      }
    }
    if (sum > 0.0) {
      color = vec4f(c / sum, 0.0);
      normal = n / sum;
    } else {
      color = vec4f(0.0);
      normal = vec4f(-1.0, -1.0, -1.0, 0.0);
    }
  }
  textureStore(outColor, id.xy, vec4f(sqrt(color.rgb), color.a));
  textureStore(outNormal, id.xy, normal * 0.5 + 0.5);
}
`;

/** One tree to bake: its middle form, the bake's material of its kind, its bounds, its layer. */
export interface BakeJob {
  geometry: BufferGeometry;
  material: GrownTreeMaterial;
  bounds: ImpostorBounds;
  layer: number;
  bare?: boolean;
}

export class GrownBaker {
  /** Trees still to bake. */
  get left(): number {
    return this.jobs.length;
  }
  /** The page's time over all trees so far, and the longest step (ms). */
  readonly stats = { ms: 0, longest: 0 };

  private readonly target: RenderTarget;
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly scene = new Scene();
  private readonly device: GPUDevice;
  private kernels: { reduce: GPUComputePipeline; fill: GPUComputePipeline } | null = null;
  private texels: GPUBuffer | null = null;
  private outs: [GPUTexture, GPUTexture] | null = null;
  /** The kernels failed to compile: nothing will be baked. */
  failed = false;

  constructor(
    private readonly renderer: WebGPURenderer,
    private readonly atlas: ImpostorAtlas,
    private readonly frame: BakeFrame,
    private readonly jobs: BakeJob[],
  ) {
    this.device = (renderer.backend as unknown as { device: GPUDevice }).device;
    const t = (this.target = new RenderTarget(SIDE * BAKE_SAMPLES, SIDE * BAKE_SAMPLES, {
      count: 2,
      type: UnsignedByteType,
      colorSpace: NoColorSpace,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      generateMipmaps: false,
      depthBuffer: true,
      samples: 0,
    }));
    t.textures.forEach((x, i) => (x.name = i ? 'impostor bake normal' : 'impostor bake color'));
    const module = this.device.createShaderModule({ label: 'grown impostors', code: KERNELS });
    const kernel = (entryPoint: string) =>
      this.device.createComputePipelineAsync({
        label: `grown impostors ${entryPoint}`,
        layout: this.layout().pipeline,
        compute: { module, entryPoint },
      });
    Promise.all([kernel('reduce'), kernel('fill')]).then(
      ([reduce, fill]) => (this.kernels = { reduce, fill }),
      (e: unknown) => {
        this.failed = true;
        console.error('The grown trees’ impostors could not be baked', e);
      },
    );
  }

  private layouts: { group: GPUBindGroupLayout; pipeline: GPUPipelineLayout } | null = null;
  private layout(): { group: GPUBindGroupLayout; pipeline: GPUPipelineLayout } {
    if (this.layouts) return this.layouts;
    const visibility = GPUShaderStage.COMPUTE;
    const out: GPUBindGroupLayoutEntry['storageTexture'] = {
      format: 'rgba8unorm',
      access: 'write-only',
    };
    const group = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility, buffer: { type: 'uniform' } },
        { binding: 1, visibility, buffer: { type: 'storage' } },
        { binding: 2, visibility, texture: { sampleType: 'float' } },
        { binding: 3, visibility, texture: { sampleType: 'float' } },
        { binding: 4, visibility, storageTexture: out },
        { binding: 5, visibility, storageTexture: out },
      ],
    });
    return (this.layouts = {
      group,
      pipeline: this.device.createPipelineLayout({ bindGroupLayouts: [group] }),
    });
  }

  /** Bakes one tree if all it takes is compiled; true once every tree is in the atlas. */
  step(): boolean {
    if (this.jobs.length === 0) return true;
    if (!this.kernels || this.failed) return false;
    const t0 = performance.now();
    const job = this.jobs.shift()!;
    if (this.draw(job)) {
      this.write(job.layer);
      if (this.jobs.length === 0) this.dispose();
    } else this.jobs.push(job); // The next one: every kind's pipeline is then asked for at once.
    const ms = performance.now() - t0;
    this.stats.ms += ms;
    this.stats.longest = Math.max(this.stats.longest, ms);
    return this.jobs.length === 0;
  }

  /** The meshes of trees drawn in vain so far, kept while their pipelines are made: these go with them. */
  private readonly meshes = new Map<BakeJob, Mesh>();
  private meshOf(job: BakeJob): Mesh {
    const g = new InstancedBufferGeometry();
    for (const [name, a] of Object.entries(job.geometry.attributes)) g.setAttribute(name, a);
    g.setIndex(job.geometry.getIndex());
    g.instanceCount = IMPOSTOR_FRAMES ** 2;
    const mesh = new Mesh(g, job.material);
    mesh.frustumCulled = false;
    return mesh;
  }
  /** Lets the mesh go. The form's buffers are the forest's: only the renderer's record of it goes. */
  private drop(job: BakeJob): void {
    (
      this.meshes.get(job) as unknown as { dispatchEvent(e: { type: string }): void } | undefined
    )?.dispatchEvent({ type: 'dispose' });
    this.meshes.delete(job);
  }

  /** The 64 frames into the target; false where the material's pipeline is still being made. */
  private draw(job: BakeJob): boolean {
    const { renderer, scene } = this;
    this.frame.center.value.set(...job.bounds.center);
    this.frame.radius.value = job.bounds.radius;
    this.frame.bare.value = job.bare ? 1 : 0;
    const mesh = this.meshes.get(job) ?? this.meshOf(job);
    this.meshes.set(job, mesh);
    scene.add(mesh);
    const pipelines = DrawingPipelines.of(renderer);
    const skipped = pipelines?.skipped;
    const was = {
      target: renderer.getRenderTarget(),
      face: renderer.getActiveCubeFace(),
      level: renderer.getActiveMipmapLevel(),
      color: renderer.getClearColor(new Color() as never) as unknown as Color,
      alpha: renderer.getClearAlpha(),
      auto: renderer.autoClear,
    };
    const color = was.color.clone();
    try {
      renderer.autoClear = true;
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(this.target);
      renderer.render(scene, this.camera);
    } finally {
      renderer.setRenderTarget(was.target, was.face, was.level);
      renderer.setClearColor(color, was.alpha);
      renderer.autoClear = was.auto;
      scene.remove(mesh);
    }
    const drawn = pipelines === null || pipelines.skipped === skipped;
    if (drawn) this.drop(job);
    return drawn;
  }

  /** The target's frames, reduced and filled level by level, into the atlas's layer. */
  private write(layer: number): void {
    const { device, renderer, atlas } = this;
    const { reduce, fill } = this.kernels!;
    const gpu = (t: Texture) =>
      (renderer.backend as unknown as { get(t: Texture): { texture?: GPUTexture } }).get(t)
        .texture!;
    for (const t of [atlas.color, atlas.normal]) if (!gpu(t)) renderer.initTexture(t);
    this.texels ??= device.createBuffer({
      label: 'grown impostors',
      size: before(LEVELS) * 2 * 16,
      usage: GPUBufferUsage.STORAGE,
    });
    this.outs ??= [0, 1].map((k) =>
      device.createTexture({
        label: `grown impostors ${k}`,
        size: [SIDE, SIDE],
        format: 'rgba8unorm',
        mipLevelCount: LEVELS,
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
      }),
    ) as [GPUTexture, GPUTexture];
    const uniforms: GPUBuffer[] = [];
    const encoder = device.createCommandEncoder({ label: 'grown impostors' });
    const pass = encoder.beginComputePass();
    for (let l = 0; l < LEVELS; l++) {
      const side = SIDE >> l;
      const u = device.createBuffer({
        size: 32,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      uniforms.push(u);
      device.queue.writeBuffer(
        u,
        0,
        new Uint32Array([
          side,
          IMPOSTOR_CELL >> l,
          before(l),
          l ? before(l - 1) : 0,
          l ? 2 : BAKE_SAMPLES,
          l ? 0 : 1,
          0,
          0,
        ]),
      );
      const group = device.createBindGroup({
        layout: this.layout().group,
        entries: [
          { binding: 0, resource: { buffer: u } },
          { binding: 1, resource: { buffer: this.texels } },
          { binding: 2, resource: gpu(this.target.textures[0]!).createView() },
          { binding: 3, resource: gpu(this.target.textures[1]!).createView() },
          ...this.outs.map((t, k) => ({
            binding: 4 + k,
            resource: t.createView({ baseMipLevel: l, mipLevelCount: 1 }),
          })),
        ],
      });
      pass.setBindGroup(0, group);
      const groups = Math.ceil(side / 8);
      pass.setPipeline(reduce);
      pass.dispatchWorkgroups(groups, groups);
      pass.setPipeline(fill);
      pass.dispatchWorkgroups(groups, groups);
    }
    pass.end();
    const x = (layer % atlas.columns) * SIDE;
    const y = Math.floor(layer / atlas.columns) * SIDE;
    [atlas.color, atlas.normal].forEach((t, k) => {
      for (let l = 0; l < LEVELS; l++)
        encoder.copyTextureToTexture(
          { texture: this.outs![k]!, mipLevel: l },
          { texture: gpu(t), mipLevel: l, origin: [x >> l, y >> l] },
          [SIDE >> l, SIDE >> l],
        );
    });
    device.queue.submit([encoder.finish()]);
    for (const u of uniforms) u.destroy();
  }

  dispose(): void {
    for (const job of [...this.meshes.keys()]) this.drop(job);
    this.target.dispose();
    this.texels?.destroy();
    this.outs?.forEach((t) => t.destroy());
    this.texels = this.outs = null;
  }
}
