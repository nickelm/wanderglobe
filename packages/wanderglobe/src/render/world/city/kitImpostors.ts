/**
 * Impostors of a settlement's trees and large props (P-065): past the distance their meshes are
 * drawn to, each is one quad that turns its baked view toward the eye, all of a plan's in one
 * draw.
 *
 * The atlas has the forest's own layout (forest/impostors.ts: 8 × 8 views on a hemi-octahedron,
 * 64 texels each, color and coverage beside normal and depth), so the forest's impostor material
 * draws it, with its light, its seasons and its snow, and a tree in a garden matches the wood
 * behind it. What differs is the bake: it goes view by view (`ImpostorBake.step`, two or three
 * milliseconds each), so the world view's build budget can spread it over frames; until it is
 * done nothing is drawn in its place.
 */
import {
  BufferAttribute,
  DataTexture,
  Group,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  RGBAFormat,
  UnsignedByteType,
} from 'three/webgpu';
import type { MeshBasicNodeMaterial, Node } from 'three/webgpu';
import { float } from 'three/tsl';
import type { Vec3d } from '../../../core/vec3d';
import type { SettlementFrame } from '../../../world/settlements/frame';
import type { GrownPlan } from '../../../world/settlements/grown/types';
import type { ClimateTexture } from '../../common/climateTexture';
import { placeCameraRelative } from '../../common/cameraRelative';
import { dropMesh } from '../../common/dropMesh';
import { InstancePool } from '../../common/instancePool';
import { hash01, planPoint } from '../../common/kit/cellMesh';
import type { SlotColors } from '../../common/kit/cellMesh';
import type { KitMesh } from '../../common/kit/kitGlb';
import { MODEL_SPECS } from '../../common/models/library';
import { dropAfterUpload } from '../../common/textureUploads';
import {
  ATLAS_COLUMNS,
  frameBasis,
  hemiOctDecode,
  IMPOSTOR_CELL,
  IMPOSTOR_FRAMES,
  IMPOSTOR_MAX_LOD,
  impostorBounds,
} from '../forest/impostors';
import type { ImpostorAtlas, ImpostorBounds, ImpostorSource } from '../forest/impostors';
import { impostorMaterial, ImpostorStyle } from '../forest/impostorMaterial';
import { LUMA } from '../atmosphere/model';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { LandShading } from '../terrain/landShading';
import type { GrownRanges } from './kitCells';
import { plantModel, slotColors } from './kitProps';
import { KitLibrary } from './kitProps';

const F = IMPOSTOR_FRAMES;
const CELL_TEXELS = IMPOSTOR_CELL;
/** Rasterized at twice the cell and halved. */
const S = CELL_TEXELS * 2;
/** Texels round a covered one that take its color, so that the filter never meets black. */
const BLEED = 3;

/**
 * A kit mesh as an impostor's source: its colors on the tints, loose triangles. Its z is turned
 * round, since the forest's tree frame is left-handed.
 */
export function impostorSource(m: KitMesh, colors: SlotColors | null): ImpostorSource {
  const n = m.index.length;
  const out = {
    position: new Float32Array(n * 3),
    normal: new Float32Array(n * 3),
    color: new Float32Array(n * 3),
  };
  for (let i = 0; i < n; i++) {
    const v = m.index[i]!;
    const slot = m.slot[v]!;
    for (let c = 0; c < 3; c++) {
      const flip = c === 2 ? -1 : 1;
      out.position[i * 3 + c] = m.position[v * 3 + c]! * flip;
      out.normal[i * 3 + c] = m.normal[v * 3 + c]! * flip;
      out.color[i * 3 + c] = m.color[v * 3 + c]! * (colors ? colors[slot * 3 + c]! : 1);
    }
  }
  return out;
}

interface Mip {
  data: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
}

/** Bakes the atlas of some sources, one view of one source at a time. */
export class ImpostorBake {
  readonly bounds: ImpostorBounds[];
  readonly columns: number;
  readonly rows: number;
  readonly color: Mip[] = [];
  readonly normal: Mip[] = [];
  private next = 0;
  private readonly depth = new Float32Array(S * S);
  private readonly rgb = new Float32Array(S * S * 3);
  private readonly dir = new Float32Array(S * S * 3);

  constructor(readonly sources: readonly ImpostorSource[]) {
    this.bounds = sources.map(impostorBounds);
    this.columns = Math.min(ATLAS_COLUMNS, sources.length);
    this.rows = Math.ceil(sources.length / this.columns);
    for (let l = 0; l <= IMPOSTOR_MAX_LOD; l++) {
      const width = (this.columns * F * CELL_TEXELS) >> l;
      const height = (this.rows * F * CELL_TEXELS) >> l;
      const make = () => ({ data: new Uint8Array(width * height * 4), width, height });
      this.color.push(make());
      const n = make();
      for (let i = 3; i < n.data.length; i += 4) n.data[i] = 128;
      this.normal.push(n);
    }
  }

  /** Views left to bake. */
  get left(): number {
    return this.sources.length * F * F - this.next;
  }

  /** Bakes the next view, its mips included. False once every view is there. */
  step(): boolean {
    if (this.left <= 0) return false;
    const source = Math.floor(this.next / (F * F));
    const frame = this.next % (F * F);
    this.next++;
    const fi = frame % F;
    const fj = Math.floor(frame / F);
    this.raster(this.sources[source]!, this.bounds[source]!, fi, fj);
    this.store((source % this.columns) * F + fi, Math.floor(source / this.columns) * F + fj);
    return true;
  }

  /** One orthographic view into the supersampled buffers. */
  private raster(src: ImpostorSource, b: ImpostorBounds, fi: number, fj: number): void {
    const { right, up, forward } = frameBasis(hemiOctDecode(fi / (F - 1), fj / (F - 1)));
    const { depth, rgb, dir } = this;
    depth.fill(-Infinity);
    const p = src.position;
    const k = (0.5 * S) / b.radius;
    const [cx, cy, cz] = b.center;
    const X = [0, 0, 0];
    const Y = [0, 0, 0];
    const Z = [0, 0, 0];
    for (let t = 0; t < p.length; t += 9) {
      for (let v = 0; v < 3; v++) {
        const x = p[t + v * 3]! - cx;
        const y = p[t + v * 3 + 1]! - cy;
        const z = p[t + v * 3 + 2]! - cz;
        X[v] = (x * right[0] + y * right[1] + z * right[2]) * k + S / 2;
        Y[v] = (x * up[0] + y * up[1] + z * up[2]) * k + S / 2;
        Z[v] = (x * forward[0] + y * forward[1] + z * forward[2]) / b.radius;
      }
      const area = (X[1]! - X[0]!) * (Y[2]! - Y[0]!) - (X[2]! - X[0]!) * (Y[1]! - Y[0]!);
      if (Math.abs(area) < 1e-9) continue;
      const y0 = Math.max(0, Math.floor(Math.min(Y[0]!, Y[1]!, Y[2]!)));
      const y1 = Math.min(S - 1, Math.ceil(Math.max(Y[0]!, Y[1]!, Y[2]!)));
      const x0 = Math.max(0, Math.floor(Math.min(X[0]!, X[1]!, X[2]!)));
      const x1 = Math.min(S - 1, Math.ceil(Math.max(X[0]!, X[1]!, X[2]!)));
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const u = x + 0.5;
          const v = y + 0.5;
          const w0 = ((X[1]! - u) * (Y[2]! - v) - (X[2]! - u) * (Y[1]! - v)) / area;
          const w1 = ((X[2]! - u) * (Y[0]! - v) - (X[0]! - u) * (Y[2]! - v)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const z = w0 * Z[0]! + w1 * Z[1]! + w2 * Z[2]!;
          const i = y * S + x;
          if (z <= depth[i]!) continue;
          depth[i] = z;
          for (let c = 0; c < 3; c++) {
            const o = t + c;
            rgb[i * 3 + c] = w0 * src.color[o]! + w1 * src.color[o + 3]! + w2 * src.color[o + 6]!;
            dir[i * 3 + c] =
              w0 * src.normal[o]! + w1 * src.normal[o + 3]! + w2 * src.normal[o + 6]!;
          }
        }
    }
  }

  /** The view reduced to its cell (gx, gy) of every level, each level bled into its gaps. */
  private store(gx: number, gy: number): void {
    // Per texel: linear color (3), normal (3), depth, each times the coverage, and the coverage.
    let n: number = CELL_TEXELS;
    let sums = new Float32Array(n * n * 8);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const i = y * S + x;
        const z = this.depth[i]!;
        if (z === -Infinity) continue;
        const o = ((y >> 1) * n + (x >> 1)) * 8;
        for (let c = 0; c < 3; c++) {
          sums[o + c]! += this.rgb[i * 3 + c]! / 4;
          sums[o + 3 + c]! += this.dir[i * 3 + c]! / 4;
        }
        sums[o + 6]! += z / 4;
        sums[o + 7]! += 0.25;
      }
    for (let l = 0; l <= IMPOSTOR_MAX_LOD; l++) {
      this.write(sums, n, gx, gy, l);
      const half = n >> 1;
      const next = new Float32Array(half * half * 8);
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++)
          for (let c = 0; c < 8; c++)
            next[((y >> 1) * half + (x >> 1)) * 8 + c]! += sums[(y * n + x) * 8 + c]! / 4;
      sums = next;
      n = half;
    }
  }

  private write(sums: Float32Array, n: number, gx: number, gy: number, level: number): void {
    const color = this.color[level]!;
    const normal = this.normal[level]!;
    const known = new Uint8Array(n * n);
    const at = (x: number, y: number) => ((gy * n + y) * color.width + gx * n + x) * 4;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const s = (y * n + x) * 8;
        const a = sums[s + 7]!;
        if (a <= 0) continue;
        const o = at(x, y);
        known[y * n + x] = 1;
        const l = Math.hypot(sums[s + 3]!, sums[s + 4]!, sums[s + 5]!) || 1;
        for (let c = 0; c < 3; c++) {
          color.data[o + c] = Math.round(
            Math.sqrt(Math.min(1, Math.max(0, sums[s + c]! / a))) * 255,
          );
          normal.data[o + c] = Math.round(((sums[s + 3 + c]! / l) * 0.5 + 0.5) * 255);
        }
        color.data[o + 3] = Math.round(a * 255);
        normal.data[o + 3] = Math.round(
          Math.min(1, Math.max(0, (sums[s + 6]! / a) * 0.5 + 0.5)) * 255,
        );
      }
    // Outward one ring at a time, within the cell.
    for (let pass = 1; pass <= BLEED; pass++)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          if (known[y * n + x]) continue;
          for (const [dx, dy] of RING) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= n || yy >= n) continue;
            const k = known[yy * n + xx]!;
            if (k === 0 || k > pass) continue;
            const from = at(xx, yy);
            const to = at(x, y);
            for (let c = 0; c < 3; c++) color.data[to + c] = color.data[from + c]!;
            for (let c = 0; c < 4; c++) normal.data[to + c] = normal.data[from + c]!;
            known[y * n + x] = pass + 1;
            break;
          }
        }
  }

  /** The finished atlas as textures. */
  atlas(): ImpostorAtlas {
    const texture = (mips: Mip[]) => {
      const { data, width, height } = mips[0]!;
      const t = new DataTexture(data, width, height, RGBAFormat, UnsignedByteType);
      t.mipmaps = mips as unknown as typeof t.mipmaps;
      t.generateMipmaps = false;
      t.minFilter = LinearMipmapLinearFilter;
      t.magFilter = LinearFilter;
      t.flipY = false;
      t.needsUpdate = true;
      dropAfterUpload(t);
      return t;
    };
    return {
      color: texture(this.color),
      normal: texture(this.normal),
      bounds: this.bounds,
      columns: this.columns,
      rows: this.rows,
      bakeMs: 0,
    };
  }
}
const RING = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
] as const;

/** The seasons of a kind of tree: whether its leaves turn, their hue and its spread. */
const SEASON: Readonly<Record<string, [number, number, number]>> = {
  'tree-oak': [1, 0.5, 0.6],
  'tree-broadleaf': [1, 0.5, 0.9],
  'tree-birch': [1, 0.05, 0.1],
  'tree-poplar': [1, 0.08, 0.15],
};

/** Mean luminance of a source's leaves (greener than red), as the forest measures its crowns. */
function crownLuma(src: ImpostorSource): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < src.color.length; i += 3) {
    const [r, g, b] = [src.color[i]!, src.color[i + 1]!, src.color[i + 2]!];
    if (g <= r) continue;
    sum += LUMA[0] * r + LUMA[1] * g + LUMA[2] * b;
    n++;
  }
  return n ? sum / n : 1;
}

/** `impostorMaterial`'s instance: foot (3), up (3), height over the sphere, scale, angle, shade, layer, crest. */
const LAYOUT = {
  stride: 12,
  fields: [
    { name: 'iBase', size: 3, at: 0 },
    { name: 'iUp', size: 3, at: 3 },
    { name: 'iParams', size: 4, at: 6 },
    { name: 'iImpostor', size: 2, at: 10 },
  ],
} as const;

/** What a plan's impostors stand on. */
export interface ImpostorPlan {
  plan: GrownPlan;
  frame: SettlementFrame;
  /** Planet-centered point its instances count from (m), and how far they lie from it. */
  origin: Readonly<Vec3d>;
  reach: number;
  /** The kit its props are of. */
  kit: KitLibrary;
}

/** A kind of impostor: a plant's model, or a part and its kit's id. */
const kindOf = (part: string, kit: KitLibrary): string => plantModel(part) ?? `${part} ${kit.id}`;

/** The impostors of every plan, from one atlas that is baked anew when a new kind appears. */
export class KitImpostors {
  readonly group = new Group();
  private readonly near = new ImpostorStyle();
  private readonly far = new ImpostorStyle();
  /** Kinds by atlas layer. */
  private kinds: string[] = [];
  private bake: ImpostorBake | null = null;
  private atlas: ImpostorAtlas | null = null;
  private materials: { plants: MeshBasicNodeMaterial; props: MeshBasicNodeMaterial } | null = null;
  private readonly plans = new Map<number, { p: ImpostorPlan; meshes: Mesh[]; made: boolean }>();
  /** The kits met, by id, and their versions when their kinds were chosen. */
  private readonly kits = new Map<string, { kit: KitLibrary; version: number }>();

  constructor(
    private readonly lighting: PlanetLighting,
    private readonly climate: ClimateTexture,
    private readonly land: LandShading,
    ranges: GrownRanges,
  ) {
    this.setRanges(ranges);
  }

  setRanges(r: GrownRanges): void {
    this.near.meshRange.value = r.plants;
    this.near.meshFade.value = r.plantFade;
    this.near.range.value = r.impostors;
    this.near.fade.value = r.impostors * 0.2;
    // Props' meshes end with the merged cells' middle level.
    this.far.meshRange.value = r.mid - r.midFade / 2;
    this.far.meshFade.value = r.midFade;
    this.far.range.value = r.far;
    this.far.fade.value = r.farFade;
    for (const s of [this.near, this.far]) s.crestRange.value = 0;
  }

  /** What is drawn as an impostor: plants, and parts of 1.4 m and more that the kit drops far off. */
  private wants(part: string, kit: KitLibrary): boolean {
    if (plantModel(part)) return true;
    if (!kit.has(part) || kit.mesh(part, 2)) return false;
    const m = kit.mesh(part, 0);
    return m !== null && impostorBounds(impostorSource(m, null)).radius > 1.4;
  }

  setPlan(index: number, p: ImpostorPlan): void {
    this.remove(index);
    this.plans.set(index, { p, meshes: [], made: false });
    this.collect();
  }

  remove(index: number): void {
    for (const m of this.plans.get(index)?.meshes ?? []) dropMesh(m);
    this.plans.delete(index);
  }

  /** Starts a bake when a plan has a kind the atlas lacks, or the kit has changed. */
  private collect(): void {
    for (const { p } of this.plans.values())
      if (!this.kits.has(p.kit.id)) this.kits.set(p.kit.id, { kit: p.kit, version: -1 });
    // The kinds of a kit that has changed are chosen anew.
    const anew = new Set<string>();
    for (const [id, k] of this.kits) {
      if (k.version !== k.kit.version) anew.add(id);
      k.version = k.kit.version;
    }
    const kept = this.kinds.filter((k) => !anew.has(k.split(' ')[1] ?? '\n'));
    const kinds = new Set(kept);
    const tried = new Map<string, boolean>();
    for (const { p } of this.plans.values())
      for (const { part } of p.plan.grown.props) {
        const kind = kindOf(part, p.kit);
        if (!tried.has(kind)) tried.set(kind, this.wants(part, p.kit));
        if (tried.get(kind)) kinds.add(kind);
      }
    if (kinds.size === kept.length && kept.length === this.kinds.length) return;
    this.kinds = [...kinds].sort();
    if (!this.kinds.length) return;
    const tint = slotColors({});
    this.bake = new ImpostorBake(
      this.kinds.map((k) => {
        const [part, id] = k.split(' ') as [string, string | undefined];
        if (id === undefined) return impostorSource(plants.mesh(plantName(k), 0)!, null);
        return impostorSource(this.kits.get(id)!.kit.mesh(part, 0)!, tint);
      }),
    );
  }

  /** The kit changed: what is drawn stays until the new atlas is baked. */
  refresh(): void {
    this.collect();
  }

  get pending(): number {
    return this.bake ? 1 : 0;
  }

  /** One view baked, or one plan's quads made; false when nothing is left. */
  step(): boolean {
    if (this.bake) {
      if (!this.bake.step()) this.finishBake(this.bake);
      return true;
    }
    if (!this.materials) return false;
    for (const s of this.plans.values()) {
      if (s.made) continue;
      s.made = true;
      this.place(s);
      return true;
    }
    return false;
  }

  private finishBake(bake: ImpostorBake): void {
    this.bake = null;
    this.release();
    const atlas = bake.atlas();
    this.atlas = atlas;
    const layers = this.kinds.map((k, i) => {
      const season = SEASON[k] ?? [0, 0.5, 1];
      return {
        center: bake.bounds[i]!.center,
        radius: bake.bounds[i]!.radius,
        deciduous: season[0],
        fallBase: season[1],
        fallSpread: season[2],
        crownLuma: crownLuma(bake.sources[i]!),
        crownFill: MODEL_SPECS[k]?.crown?.fill ?? 0,
      };
    });
    const deps = {
      atlas,
      layers,
      lighting: this.lighting,
      climate: this.climate,
      land: this.land,
      planted: true,
      // Grown settlements stand on the ground as it is (grownLayer.ts).
      exaggeration: float(1) as Node<'float'>,
    };
    this.materials = {
      plants: impostorMaterial({ ...deps, style: this.near }),
      props: impostorMaterial({ ...deps, style: this.far }),
    };
    for (const s of this.plans.values()) s.made = false;
  }

  private release(): void {
    for (const s of this.plans.values()) {
      for (const m of s.meshes) dropMesh(m);
      s.meshes = [];
    }
    this.materials?.plants.dispose();
    this.materials?.props.dispose();
    this.atlas?.color.dispose();
    this.atlas?.normal.dispose();
    this.materials = null;
    this.atlas = null;
  }

  private place(s: { p: ImpostorPlan; meshes: Mesh[] }): void {
    const { plan, frame, origin, kit } = s.p;
    const rows = { plants: [] as number[], props: [] as number[] };
    for (const p of plan.grown.props) {
      const plant = plantModel(p.part);
      const layer = this.kinds.indexOf(kindOf(p.part, kit));
      if (layer < 0) continue;
      const up = frame.toSphere(p.x, p.y);
      const at = planPoint(frame, p.x, p.y, 0);
      (plant ? rows.plants : rows.props).push(
        at[0] - origin.x,
        at[1] - origin.y,
        at[2] - origin.z,
        up[0],
        up[1],
        up[2],
        p.z,
        p.scale,
        // The forest's axes at angle 0 point west and north.
        p.angle + Math.PI,
        plant ? 0.86 + 0.14 * hash01(p.seed, 3) : 1,
        layer,
        0,
      );
    }
    for (const key of ['plants', 'props'] as const) {
      const n = rows[key].length / LAYOUT.stride;
      if (!n) continue;
      const g = new InstancedBufferGeometry();
      g.setAttribute(
        'position',
        new BufferAttribute(Float32Array.from([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
      );
      g.setIndex([0, 1, 2, 0, 2, 3]);
      new InstancePool(g, LAYOUT, n).add(Float32Array.from(rows[key]), 0, n);
      const mesh = new Mesh(g, this.materials![key]);
      mesh.name = `grown:impostors:${key}`;
      mesh.frustumCulled = false;
      s.meshes.push(mesh);
      this.group.add(mesh);
    }
  }

  /** Places the plans' quads for this frame's eye. */
  update(eye: Readonly<Vec3d>): void {
    for (const { p, meshes } of this.plans.values())
      for (const m of meshes) {
        placeCameraRelative(m, p.origin as Vec3d, eye);
        m.visible = m.position.length() < p.reach + this.near.range.value;
      }
  }

  count(): { draws: number; triangles: number } {
    let draws = 0;
    let triangles = 0;
    for (const { meshes } of this.plans.values())
      for (const m of meshes) {
        if (!m.visible) continue;
        draws++;
        triangles += (m.geometry as InstancedBufferGeometry).instanceCount * 2;
      }
    return { draws, triangles };
  }

  dispose(): void {
    this.release();
    this.plans.clear();
    this.bake = null;
  }
}

/** The plants, which are of no kit. */
const plants = new KitLibrary();

const plantName = (model: string) =>
  model.replace(/^(tree)-/, '$1:').replace(/^(cover|prop)-/, 'plant:');
