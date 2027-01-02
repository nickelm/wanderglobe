/**
 * The grown trees in the woods (P-078, WP-2.248c), behind the forest layer's switch
 * (`ForestLayer.grow`): the trees of `assets/kits/trees.glb` where the placement has a tree of a kind
 * the kit holds. A kind without a grown tree keeps its older model.
 *
 * - **The chain.** The near form to `GROWN_TIERS.near` m, the middle form to the mesh trees' range,
 *   then the impostor baked from the middle form (`grownBake.ts`) in the layer's own quads, then the
 *   canopy shell. Each hands over to the next by the screen's dither: the middle form comes in over
 *   the near one before that goes, and of the mesh and the impostor a pixel has one.
 * - **One mesh a shape and band**, over all parts round the eye, its trees sorted from near to far,
 *   and the meshes drawn nearest first: a crown is many leaves deep, and what stands in front must be
 *   in the depth buffer before what stands behind is shaded. They are gathered anew when the eye has
 *   moved `GATHER.step` m or turned by `GATHER.turn`, in the frame it did.
 * - **Out of view**, trees past the objects' shadows' reach are left out.
 * - **Still.** The crowns do not sway: the older kinds, the hedges and the shell do not either, and a
 *   stand where some trees move looks broken.
 */
import {
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoColorSpace,
  StorageTexture,
} from 'three/webgpu';
import type { BufferAttribute, BufferGeometry, Node, Texture, WebGPURenderer } from 'three/webgpu';
import { float, min, select, smoothstep, uniform } from 'three/tsl';
import { DEG } from '../../../core/units';
import { Vec3d } from '../../../core/vec3d';
import { GPU_FLOATS, INSTANCE_FLOATS, TREE_KINDS } from '../../../world/placement/trees';
import type { TreeKind } from '../../../world/placement/trees';
import { grownShapes, shapeScale } from '../../../world/placement/treeShapes';
import type { GrownShape, GrownShapes } from '../../../world/placement/treeShapes';
import { placeCameraRelative } from '../../common/cameraRelative';
import type { ClimateTexture } from '../../common/climateTexture';
import { hexToLinear, MODEL_COLORS } from '../../common/models/palettes';
import type { GrownTree } from '../../common/models/treeKit';
import type { CullView } from '../../common/terrain/quadtree';
import { LUMA } from '../atmosphere/model';
import { castShadows, SHADOW_REACH } from '../lighting/objectShadow';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { LandShading } from '../terrain/landShading';
import { bakeFrame, bakeView, GrownBaker } from './grownBake';
import type { BakeJob } from './grownBake';
import {
  GROWN_KINDS as KINDS,
  GROWN_LOOK,
  grownGeometry,
  grownTreeMaterial,
  treeWind,
} from './grownTree';
import type { GrownKind, GrownTreeMaterial } from './grownTree';
import { forestTierShare } from './impostorMaterial';
import type { GrownImpostorLook, ImpostorLayer, ImpostorStyle } from './impostorMaterial';
import { IMPOSTOR_CELL, IMPOSTOR_FRAMES, IMPOSTOR_MAX_LOD } from './impostors';
import type { ImpostorAtlas, ImpostorBounds } from './impostors';
import { sceneUniform } from '../../common/sceneUniforms';

type F = Node<'float'>;

/** The grown forms' ranges (m from the eye to the foot). */
export const GROWN_TIERS = {
  /** The near form, dithered into the middle one over `fade` centered on it. */
  near: 40,
  fade: 8,
  /** The middle form in two bands: only the nearer casts shadows, as far as the map reaches. */
  cast: SHADOW_REACH + 15,
} as const;

/** When the trees round the eye are gathered anew: moved (m), turned; and how much is taken along. */
export const GATHER = { step: 3, turn: 8 * DEG, margin: 1.5 } as const;

/** What the kinds a kit may hold are painted with (`GROWN_KINDS`, grownTree.ts), by the trees' kinds. */
export const GROWN_KINDS: Partial<Record<TreeKind, GrownKind>> = Object.fromEntries(
  Object.entries(KINDS).map(([kind, look]) => [`tree-${kind}`, look]),
);

/** The light on the grown trees' impostors: the meshes', their leaves as thin as those are on the whole. */
export const GROWN_IMPOSTORS: GrownImpostorLook = {
  clusters: GROWN_LOOK.clusters,
  fall: GROWN_LOOK.fall,
  thin: 0.32,
};

/** The trees of one part's list that stand near enough to be drawn as grown trees. */
export interface CloseTrees {
  data: Float32Array;
  origin: Readonly<Vec3d>;
  kind: TreeKind;
  /** Each tree's shape, and the trees to look at: `count` indices into `data`. */
  own: Uint8Array;
  which: Int32Array;
  count: number;
}

interface Species {
  tree: GrownTree;
  kind: TreeKind;
  shape: GrownShape;
  /** The forms' vertices and triangles, shared by the bands' meshes. */
  forms: [BufferGeometry, BufferGeometry];
  triangles: [number, number];
  bounds: ImpostorBounds;
  /** Its layer in the impostors' atlas. */
  layer: number;
  /** The layer without its leaves, of a kind that loses them. */
  bare: number;
  /** How far a tree of scale 1 reaches from the middle of its height (m). */
  reach: number;
  /** The near form's mesh, the middle form's that casts, and its mesh past the shadows. */
  bands: (Mesh | null)[];
}

export interface GrownForestDeps {
  renderer: WebGPURenderer;
  lighting: PlanetLighting;
  climate: ClimateTexture;
  land: LandShading;
  exaggeration: F;
  tiers: ImpostorStyle;
  /** Fall hue by kind: base and spread. */
  fall(kind: TreeKind): readonly [number, number];
}

const LUMA_OF = (name: string): number =>
  hexToLinear(MODEL_COLORS[name]!).reduce((s, c, i) => s + c * LUMA[i]!, 0);

/** The bounding sphere of a tree's middle form about the middle of its box, cards at rest. */
function boundsOf(position: Float32Array): ImpostorBounds {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3]!, position[i]!);
    hi[i % 3] = Math.max(hi[i % 3]!, position[i]!);
  }
  const center = lo.map((l, i) => (l + hi[i]!) / 2) as [number, number, number];
  let r = 0;
  for (let i = 0; i < position.length; i += 3)
    r = Math.max(
      r,
      Math.hypot(
        position[i]! - center[0],
        position[i + 1]! - center[1],
        position[i + 2]! - center[2],
      ),
    );
  // A card turned toward the eye may reach a little further.
  return { center, radius: r * 1.04 };
}

export class GrownForest {
  readonly group = new Group();
  readonly shapes: GrownShapes;
  /** The impostors' atlas: the layers kept of the older one, then a layer a grown shape. */
  readonly atlas: ImpostorAtlas;
  /** The layers' parameters, for `impostorMaterial`. */
  readonly layers: ImpostorLayer[];
  /** Where the near form ends (m), and how wide the hand-over is. */
  readonly near = sceneUniform(GROWN_TIERS.near);
  readonly fade = sceneUniform(GROWN_TIERS.fade);
  /** Mesh trees last gathered, their triangles and draws, the last gathering's time and the making's (ms). */
  readonly stats = {
    trees: 0,
    near: 0,
    triangles: 0,
    draws: 0,
    gatherMs: 0,
    gathers: 0,
    madeMs: 0,
  };
  readonly baker: GrownBaker;
  /** More trees round the eye, beside the forest's: those of the settlements (`settlementTrees.ts`). */
  planted: ((eye: Readonly<Vec3d>, range: number) => Iterable<CloseTrees>) | null = null;

  private readonly species: Species[] = [];
  private readonly of = new Map<TreeKind, Species[]>();
  private readonly materials = new Map<TreeKind, GrownTreeMaterial>();
  private readonly bakes: GrownTreeMaterial[] = [];
  private readonly origin = new Vec3d();
  private gatheredAt: Vec3d | null = null;
  private readonly gatheredAlong = new Vec3d();
  private gatheredView = false;

  /**
   * `old` is the atlas of the older kinds, `keep` its layers still drawn (their ids); they come first
   * in the new one, in that order.
   */
  constructor(
    kit: ReadonlyMap<string, GrownTree>,
    private readonly deps: GrownForestDeps,
    old: ImpostorAtlas,
    keep: readonly { layer: number; of: ImpostorLayer }[],
  ) {
    const t0 = performance.now();
    const { renderer, lighting, climate, land, exaggeration, tiers } = deps;
    this.shapes = grownShapes(kit.values());
    const wind = treeWind();
    const frame = bakeFrame();
    const view = bakeView(frame, renderer.reversedDepthBuffer);
    const jobs: BakeJob[] = [];
    this.layers = keep.map((k) => ({ ...k.of }));
    for (const kind of TREE_KINDS) {
      const shapes = this.shapes[kind];
      const look = GROWN_KINDS[kind];
      if (!shapes || !look) {
        delete this.shapes[kind];
        continue;
      }
      const options = {
        lighting,
        climate,
        land,
        exaggeration,
        wind,
        colors: look.colors,
        bark: look.bark,
        fall: deps.fall(kind),
        evergreen: look.evergreen,
      };
      this.materials.set(
        kind,
        grownTreeMaterial({
          ...options,
          multisampled: renderer.samples > 1,
          band: (d) => this.band(d, tiers),
        }),
      );
      const bake = grownTreeMaterial({ ...options, multisampled: false, bake: view });
      bake.name = 'grown tree impostor bake';
      this.bakes.push(bake);
      const list: Species[] = [];
      for (const shape of shapes) {
        const tree = kit.get(shape.id)!;
        const forms = tree.forms.map(grownGeometry) as [BufferGeometry, BufferGeometry];
        const bounds = boundsOf(tree.forms[1].position);
        const layer = this.layers.length;
        const [fallBase, fallSpread] = deps.fall(kind);
        this.layers.push({
          ...bounds,
          deciduous: look.evergreen ? 0 : 1,
          fallBase,
          fallSpread,
          crownLuma: LUMA_OF(look.colors.mid),
          crownFill: GROWN_LOOK.fill,
          grown: true,
          rim: look.evergreen ? GROWN_LOOK.needleRim : GROWN_LOOK.rim,
          // The meshes' needles carry snow on their lit upper sides alone; a texel is all of a fan.
          // Measured against them at the hand-over (`tools/grownHandover.preview.ts`, `LIGHTS=snow`).
          snow: !look.evergreen ? 0.85 : kind === 'tree-fir' ? 0.11 : 0.18,
        });
        jobs.push({ geometry: forms[1], material: bake, bounds, layer });
        let bare = layer;
        if (!look.evergreen) {
          bare = this.layers.length;
          this.layers.push({
            ...this.layers[layer]!,
            deciduous: 0,
            snow: 0.45,
            twigs: tree.about.clear,
          });
          jobs.push({ geometry: forms[1], material: bake, bounds, layer: bare, bare: true });
        }
        const s: Species = {
          tree,
          kind,
          shape,
          forms,
          triangles: tree.forms.map((f) => f.index.length / 3) as [number, number],
          bounds,
          layer,
          bare,
          reach: Math.hypot(shape.height / 2, shape.spread),
          bands: [null, null, null],
        };
        list.push(s);
        this.species.push(s);
      }
      this.of.set(kind, list);
    }
    this.atlas = this.makeAtlas(old, keep);
    this.baker = new GrownBaker(renderer, this.atlas, frame, jobs);
    this.stats.madeMs = performance.now() - t0;
  }

  /** The dither's share of each form at a distance: the near form's, or the middle one's. */
  private band(d: F, tiers: ImpostorStyle): { from: F; to: F } {
    const form = uniform(0).onObjectUpdate(
      ({ object }) => ((object as Mesh | null)?.userData.form as number | undefined) ?? 0,
    ) as unknown as F;
    // First the middle form comes in over the near one, then the near one goes: at every point one of
    // them is whole. Exchanged pixel for pixel, they let the sky through where their outlines differ.
    const half = this.fade.mul(0.5);
    const middle = smoothstep(this.near.sub(half), this.near, d) as F;
    const gone = smoothstep(this.near, this.near.add(half), d) as F;
    // With the impostors off, the trees end at the range's edge.
    const far = select(
      tiers.enabled.greaterThan(0.5),
      forestTierShare(tiers, d),
      select(d.greaterThan(tiers.meshRange), float(1), float(0)),
    ) as F;
    const isNear = form.lessThan(0.5);
    // The middle form keeps what the impostor leaves.
    return {
      from: select(isNear, gone, min(far, middle)) as F,
      to: select(isNear, float(1), middle) as F,
    };
  }

  /** The new atlas on the GPU, with the kept layers copied over. */
  private makeAtlas(old: ImpostorAtlas, keep: readonly { layer: number }[]): ImpostorAtlas {
    const side = IMPOSTOR_FRAMES * IMPOSTOR_CELL;
    const columns = old.columns;
    const rows = Math.ceil(this.layers.length / columns);
    const { renderer } = this.deps;
    const backend = renderer.backend as unknown as {
      device: GPUDevice;
      get(t: Texture): { texture?: GPUTexture };
    };
    const make = (name: string) => {
      const t = new StorageTexture(columns * side, rows * side);
      t.name = name;
      t.colorSpace = NoColorSpace;
      t.minFilter = LinearMipmapLinearFilter;
      t.magFilter = LinearFilter;
      t.generateMipmaps = false;
      // The levels are baked: three only makes room for them.
      t.mipmaps = Array.from({ length: IMPOSTOR_MAX_LOD + 1 }, (_, l) => ({
        width: (columns * side) >> l,
        height: (rows * side) >> l,
      })) as unknown as typeof t.mipmaps;
      renderer.initTexture(t);
      return t;
    };
    const atlas = { color: make('grown impostor color'), normal: make('grown impostor normal') };
    const encoder = backend.device.createCommandEncoder({ label: 'kept impostors' });
    for (const key of ['color', 'normal'] as const) {
      if (!backend.get(old[key]).texture) renderer.initTexture(old[key]);
      const from = backend.get(old[key]).texture!;
      const to = backend.get(atlas[key]).texture!;
      const at = (i: number, l: number) => [
        ((i % columns) * side) >> l,
        (Math.floor(i / columns) * side) >> l,
      ];
      keep.forEach((k, i) => {
        for (let l = 0; l <= IMPOSTOR_MAX_LOD; l++)
          encoder.copyTextureToTexture(
            { texture: from, mipLevel: l, origin: at(k.layer, l) },
            { texture: to, mipLevel: l, origin: at(i, l) },
            [side >> l, side >> l],
          );
      });
    }
    backend.device.queue.submit([encoder.finish()]);
    return {
      color: atlas.color as unknown as ImpostorAtlas['color'],
      normal: atlas.normal as unknown as ImpostorAtlas['normal'],
      bounds: this.layers.map((l) => ({ center: l.center, radius: l.radius })),
      columns,
      rows,
      bakeMs: 0,
    };
  }

  /** The terrain's vertical exaggeration, which the trees' feet follow. */
  get exaggeration(): F {
    return this.deps.exaggeration;
  }

  /** Whether trees of a kind are grown ones. */
  has(kind: TreeKind): boolean {
    return this.of.has(kind);
  }

  /** The atlas's layer and the size of a tree of a kind, in the shape it has. */
  impostorOf(
    kind: TreeKind,
    own: number,
    scale: number,
    bare: boolean,
  ): { layer: number; scale: number } {
    const s = this.of.get(kind)![own]!;
    return { layer: bare ? s.bare : s.layer, scale: shapeScale(kind, s.shape, scale) };
  }

  /** The bytes the atlas and the forms take on the GPU. */
  get bytes(): { atlas: number; forms: number } {
    const side = IMPOSTOR_FRAMES * IMPOSTOR_CELL;
    let texels = 0;
    for (let l = 0; l <= IMPOSTOR_MAX_LOD; l++)
      texels += ((this.atlas.columns * side) >> l) * ((this.atlas.rows * side) >> l);
    let forms = 0;
    for (const s of this.species)
      for (const f of s.tree.forms)
        forms +=
          (f.position.length / 3) * 40 + f.index.length * (f.position.length < 3 * 65536 ? 2 : 4);
    return { atlas: texels * 8, forms };
  }

  /** Forgets where the trees were gathered: parts, season or settings changed. */
  changed(): void {
    this.gatheredAt = null;
  }

  /** Whether the eye has moved or turned enough for `gather`. */
  stale(eye: Readonly<Vec3d>, view?: CullView): boolean {
    if (!this.gatheredAt || this.gatheredAt.distanceTo(eye) > GATHER.step) return true;
    if (!view !== !this.gatheredView) return true;
    return view ? this.gatheredAlong.dot(view.forward) < Math.cos(GATHER.turn) : false;
  }

  /** Sorts the trees round the eye into the bands' meshes, near to far. */
  gather(
    lists: Iterable<CloseTrees>,
    eye: Readonly<Vec3d>,
    exaggeration: number,
    range: number,
    view?: CullView,
  ): void {
    const t0 = performance.now();
    this.gatheredAt = (this.gatheredAt ?? new Vec3d()).copy(eye);
    this.origin.copy(eye);
    this.gatheredView = view !== undefined;
    let wide = Math.PI;
    if (view) {
      this.gatheredAlong.copy(view.forward);
      const v = Math.tan(view.fovY / 2);
      wide = Math.atan(Math.hypot(v, v * view.aspect)) + GATHER.turn * GATHER.margin;
    }
    const sinW = Math.sin(wide);
    const cosW = Math.cos(wide);
    const more = GATHER.step * GATHER.margin;
    const half = this.fade.value / 2;
    const nearOut = this.near.value + half + more;
    const middleIn = Math.max(0, this.near.value - half - more);
    const out = range + more;
    // Found trees, chained by their distance in steps of half a meter.
    const steps = Math.ceil(out * 2) + 2;
    const head = new Int32Array(steps).fill(-1);
    const next: number[] = [];
    const found: { list: CloseTrees; at: number; s: number; d: number; scale: number }[] = [];
    const planted = this.planted?.(eye, out);
    for (const list of planted ? [...lists, ...planted] : lists) {
      const { data, own, which, count } = list;
      const species = this.of.get(list.kind)!;
      const ox = list.origin.x - eye.x;
      const oy = list.origin.y - eye.y;
      const oz = list.origin.z - eye.z;
      for (let k = 0; k < count; k++) {
        const i = which[k]!;
        const o = i * INSTANCE_FLOATS;
        const h = Math.max(data[o + 6]!, 0) * exaggeration;
        const x = data[o]! + data[o + 3]! * h + ox;
        const y = data[o + 1]! + data[o + 4]! * h + oy;
        const z = data[o + 2]! + data[o + 5]! * h + oz;
        const d = Math.sqrt(x * x + y * y + z * z);
        if (d > out) continue;
        const s = species[own[i]!]!;
        const scale = shapeScale(list.kind, s.shape, data[o + 7]!);
        if (view && d > GROWN_TIERS.cast) {
          // Its middle against the view's cone, by the sphere round it.
          const up = (s.shape.height / 2) * scale;
          const cx = x + data[o + 3]! * up;
          const cy = y + data[o + 4]! * up;
          const cz = z + data[o + 5]! * up;
          const f = view.forward;
          const along = cx * f.x + cy * f.y + cz * f.z;
          const aside = Math.sqrt(Math.max(0, cx * cx + cy * cy + cz * cz - along * along));
          if (aside * cosW - along * sinW > s.reach * scale) continue;
        }
        const step = Math.min(steps - 1, Math.floor(d * 2));
        next.push(head[step]!);
        head[step] = found.length;
        found.push({ list, at: o, s: this.species.indexOf(s), d, scale });
      }
    }
    const counts = this.species.map(() => [0, 0, 0]);
    const nearest = this.species.map(() => [Infinity, Infinity, Infinity]);
    const put = (f: (typeof found)[number], band: number) => {
      const s = this.species[f.s]!;
      const n = counts[f.s]![band]!++;
      if (n === 0) nearest[f.s]![band] = f.d;
      const g = this.mesh(s, band, n + 1).geometry as InstancedBufferGeometry;
      const { data, origin } = f.list;
      const base = g.getAttribute('iBase').array as Float32Array;
      base[n * 3] = data[f.at]! + (origin.x - this.origin.x);
      base[n * 3 + 1] = data[f.at + 1]! + (origin.y - this.origin.y);
      base[n * 3 + 2] = data[f.at + 2]! + (origin.z - this.origin.z);
      const up = g.getAttribute('iUp').array as Float32Array;
      const params = g.getAttribute('iParams').array as Float32Array;
      for (let c = 0; c < 3; c++) up[n * 3 + c] = data[f.at + 3 + c]!;
      for (let c = 0; c < GPU_FLOATS - 6; c++) params[n * 4 + c] = data[f.at + 6 + c]!;
      params[n * 4 + 1] = f.scale;
    };
    for (let step = 0; step < steps; step++)
      for (let i = head[step]!; i >= 0; i = next[i]!) {
        const f = found[i]!;
        if (f.d < nearOut) put(f, 0);
        if (f.d > middleIn) put(f, f.d < GROWN_TIERS.cast ? 1 : 2);
      }
    const st = this.stats;
    st.trees = found.length;
    st.near = st.triangles = st.draws = 0;
    this.species.forEach((s, k) =>
      s.bands.forEach((mesh, band) => {
        if (!mesh) return;
        const n = counts[k]![band]!;
        mesh.visible = n > 0;
        const g = mesh.geometry as InstancedBufferGeometry;
        g.instanceCount = n;
        if (n === 0) return;
        for (const name of ['iBase', 'iUp', 'iParams']) {
          const a = g.getAttribute(name) as InstancedBufferAttribute;
          a.clearUpdateRanges();
          a.addUpdateRange(0, n * a.itemSize);
          a.needsUpdate = true;
        }
        // Before the terrain (1), whose depth is there already; the nearest first.
        mesh.renderOrder = 0.1 + nearest[k]![band]! * 1e-3;
        st.draws++;
        st.triangles += n * s.triangles[band === 0 ? 0 : 1];
        if (band === 0) st.near += n;
      }),
    );
    st.gathers++;
    st.gatherMs = performance.now() - t0;
  }

  /** Stands the meshes where they were gathered. */
  place(eye: Readonly<Vec3d>): void {
    for (const s of this.species)
      for (const m of s.bands) if (m?.visible) placeCameraRelative(m, this.origin, eye);
  }

  /** The band's mesh of a shape, with room for `count` trees. */
  private mesh(s: Species, band: number, count: number): Mesh {
    const was = s.bands[band];
    const room = (was?.userData.room as number | undefined) ?? 0;
    if (was && count <= room) return was;
    const mesh = this.build(s, band === 0 ? 0 : 1, Math.max(64, room * 2));
    if (band < 2) castShadows(mesh, 'trees');
    if (was) {
      const g = mesh.geometry as InstancedBufferGeometry;
      for (const name of ['iBase', 'iUp', 'iParams'])
        (g.getAttribute(name).array as Float32Array).set(was.geometry.getAttribute(name).array);
      this.drop(was);
    }
    this.group.add(mesh);
    return (s.bands[band] = mesh);
  }

  private build(s: Species, form: 0 | 1, room: number): Mesh {
    const g = new InstancedBufferGeometry();
    const from = s.forms[form];
    for (const name of Object.keys(from.attributes)) g.setAttribute(name, from.getAttribute(name));
    g.setIndex(from.getIndex() as BufferAttribute);
    g.setAttribute('iBase', new InstancedBufferAttribute(new Float32Array(room * 3), 3));
    g.setAttribute('iUp', new InstancedBufferAttribute(new Float32Array(room * 3), 3));
    g.setAttribute('iParams', new InstancedBufferAttribute(new Float32Array(room * 4), 4));
    g.instanceCount = 0;
    const mesh = new Mesh(g, this.materials.get(s.kind)!);
    mesh.userData.form = form;
    mesh.userData.room = room;
    mesh.frustumCulled = false;
    mesh.visible = false;
    return mesh;
  }

  /** Takes a mesh away; the form's buffers, which others draw, are uploaded again where needed. */
  private drop(mesh: Mesh): void {
    mesh.removeFromParent();
    mesh.geometry.dispose();
    (mesh as unknown as { dispatchEvent(e: { type: string }): void }).dispatchEvent({
      type: 'dispose',
    });
  }

  /** A mesh of each material, of one tree at nothing's size (`ForestLayer.sample`). */
  sample(): Mesh[] {
    return [...this.of.values()].map((list) => {
      const mesh = this.build(list[0]!, 1, 1);
      castShadows(mesh, 'trees');
      (mesh.geometry as InstancedBufferGeometry).instanceCount = 1;
      return mesh;
    });
  }

  hide(): void {
    for (const s of this.species) for (const m of s.bands) if (m) m.visible = false;
    this.changed();
  }

  dispose(): void {
    for (const s of this.species) for (const m of s.bands) if (m) this.drop(m);
    for (const m of [...this.materials.values(), ...this.bakes]) m.dispose();
    this.baker.dispose();
    this.atlas.color.dispose();
    this.atlas.normal.dispose();
  }
}
