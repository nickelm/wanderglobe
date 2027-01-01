/**
 * The kit's parts as the renderer uses them (P-065): their geometry by id and level, or a plain
 * box until the kit is there; the colors a part takes from a pack's palette; and one
 * `InstancePool` per part and level for what is drawn near the eye (doors, windows, fences,
 * stalls) and for trees. Farther off, the same parts are written into their cells' merged meshes
 * (kitCells.ts), so a pool never holds more than a few hundred.
 */
import { BufferAttribute, Color, Group, InstancedBufferGeometry, Mesh } from 'three/webgpu';
import type { BufferGeometry, MeshBasicNodeMaterial, Vector4 } from 'three/webgpu';
import { KIT_SLOTS, SLOT_INDEX } from '../../common/kit/kitGlb';
import type { Kit, KitMesh, KitPart } from '../../common/kit/kitGlb';
import { hash01, PANE, paneHash, SLOT_MATERIAL, packUv } from '../../common/kit/cellMesh';
import type { SlotColors } from '../../common/kit/cellMesh';
import { dropMesh } from '../../common/dropMesh';
import { InstancePool } from '../../common/instancePool';
import { buildModel } from '../../common/models/builder';
import { MODEL_SPECS } from '../../common/models/library';
import { partOf } from '../../../world/settlements/grown/grammarParts';
import type { Slot, StylePack } from '../../../world/settlements/grown/stylePack';
import type { Quat, V3 } from '../../../world/settlements/grown/warp';
import { KIT_INSTANCE, pack3, packColor, PART_COLOR_MAX } from './kitMaterial';
import { isFlag } from './dyes';
import type { KitMeshState } from './kitMaterial';

/** A slot's color where neither a house nor a pack gives one (sRGB). */
const PLAIN: Readonly<Record<Slot, string>> = {
  post: '#5A4632',
  board: '#8A6A45',
  plaster: '#D8CDB8',
  stone: '#9D9486',
  thatch: '#93804F',
  ridge: '#7C6739',
  shingle: '#756B5E',
  turf: '#647239',
  paint: '#7E4038',
  iron: '#2C2A28',
  pane: '#C99A5E',
  cloth: '#C8B48A',
  canvas: '#C8B48A',
  leaf: '#5E6B3C',
  earth: '#6B5A44',
};

const scratch = new Color();
/** Colors by slot (sRGB hex) as the shaders' linear rgb, plain where one is missing. */
export function slotColors(hex: Partial<Record<Slot, string>>): SlotColors {
  const out = new Float32Array(KIT_SLOTS.length * 3);
  KIT_SLOTS.forEach((s, i) => {
    scratch.set(hex[s] ?? PLAIN[s]);
    out[i * 3] = scratch.r;
    out[i * 3 + 1] = scratch.g;
    out[i * 3 + 2] = scratch.b;
  });
  return out;
}

/** A freestanding part's colors: one of the palette's per slot, by its seed; `stone` its rock,
 * `plaster` its mud and `canvas` the steps on its flag. */
export function paletteColors(
  pack: StylePack | null,
  seed: number,
  stone?: string,
  plaster?: string,
  canvas?: string,
  pane?: string,
): SlotColors {
  const hex: Partial<Record<Slot, string>> = {};
  for (const s of KIT_SLOTS) {
    const list = pack?.palette[s];
    if (list?.length) hex[s] = list[Math.floor(hash01(seed, SLOT_INDEX[s]) * list.length)]!;
  }
  if (stone) hex.stone = stone;
  if (plaster) hex.plaster = plaster;
  if (canvas) hex.canvas = canvas;
  if (pane) hex.pane = pane;
  return slotColors(hex);
}

/** The tint an instance gives a slot, by group: 1 the accent, 2 the timber, 3 the mineral. */
const GROUP: Readonly<Record<Slot, 0 | 1 | 2 | 3>> = {
  paint: 1,
  cloth: 1,
  canvas: 1,
  leaf: 1,
  plaster: 1,
  post: 2,
  board: 2,
  stone: 3,
  thatch: 3,
  ridge: 3,
  shingle: 3,
  turf: 3,
  earth: 3,
  iron: 0,
  pane: 0,
};
const PLAIN_COLORS = slotColors({});

/** The pane of a pale lamp (WP-2.266): the kit material burns it in its own color. */
export const PALE_PANE = '#BFE0DC';
/** The kit parts whose lamp may take a color of its own: a lamp and little else (festoon.ts). */
export const isColored = (part: string): boolean => /^lamp-(hung|bough)$/.test(part);
/** Whether a part's lamps burn pale: those of the green villages' own parts. */
export const isPale = (part: string): boolean =>
  /^(lamp|spire|pavilion|bank)-|^guardian-tree$/.test(part);
const PALE_COLORS = slotColors({ pane: PALE_PANE });
/** A thing's colors with a pale lamp's pane. */
export function paleColors(colors: SlotColors): SlotColors {
  const out = colors.slice();
  const at = 3 * SLOT_INDEX.pane;
  out.set(PALE_COLORS.subarray(at, at + 3), at);
  return out;
}

/** A part's vertices in the instanced material's packing, and which slot owns each tint. */
export interface PartGeometry {
  attributes: { name: string; array: Float32Array | Int8Array | Uint8Array | Int16Array }[];
  index: Uint32Array;
  /** The slot of tints 1 to 3, or −1. */
  owners: [number, number, number];
  lantern: boolean;
}

/**
 * Packs a part for instancing. An instance carries three tints; in a group of slots the one with
 * the most vertices takes the instance's color and the others their plain color from here. The
 * steps on a `flag` (its `canvas`) take the mineral's tint, which no flag needs, and the `glass`
 * of a lamp that has a color of its own (festoon.ts) the accent's.
 */
export function packPart(
  m: KitMesh,
  lantern: boolean,
  flag = false,
  pale = false,
  glass = false,
): PartGeometry {
  const plain = pale ? PALE_COLORS : PLAIN_COLORS;
  const n = m.slot.length;
  const count = new Map<number, number>();
  for (const s of m.slot) count.set(s, (count.get(s) ?? 0) + 1);
  const owners: [number, number, number] = [-1, -1, -1];
  if (flag) {
    owners[2] = SLOT_INDEX.canvas;
    count.delete(SLOT_INDEX.canvas);
  }
  if (glass) {
    owners[0] = SLOT_INDEX.pane;
    for (const s of KIT_SLOTS) if (GROUP[s] === 1) count.delete(SLOT_INDEX[s]);
  }
  for (const [s, c] of count) {
    const g = GROUP[KIT_SLOTS[s]!] - 1;
    if (g >= 0 && (owners[g]! < 0 || c > count.get(owners[g]!)!)) owners[g] = s;
  }
  const normal = new Int8Array(n * 4);
  const color = new Uint8Array(n * 4);
  const uv = new Int16Array(n * 2);
  const id = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const s = m.slot[i]!;
    const group = owners.indexOf(s) + 1;
    for (let c = 0; c < 3; c++) {
      normal[i * 4 + c] = Math.round(m.normal[i * 3 + c]! * 127);
      const v = m.color[i * 3 + c]! * (group ? 1 : plain[s * 3 + c]!);
      color[i * 4 + c] = Math.round(Math.sqrt(Math.min(1, Math.max(0, v / PART_COLOR_MAX))) * 255);
    }
    normal[i * 4 + 3] = s === SLOT_INDEX.pane ? (lantern ? PANE.lantern : PANE.window) : PANE.none;
    color[i * 4 + 3] = group * 85;
    uv[i * 2] = packUv(m.uv[i * 2]!);
    uv[i * 2 + 1] = packUv(m.uv[i * 2 + 1]!);
    id[i * 4] = SLOT_MATERIAL[KIT_SLOTS[s]!];
  }
  return {
    attributes: [
      { name: 'position', array: m.position },
      { name: 'kitNormal', array: normal },
      { name: 'kitColor', array: color },
      { name: 'kitUv', array: uv },
      { name: 'kitId', array: id },
    ],
    index: m.index,
    owners,
    lantern,
  };
}

/** A box between two corners as a kit mesh, each face mapped in meters. */
export function boxMesh(min: Readonly<V3>, max: Readonly<V3>, slot: Slot): KitMesh {
  const out = { p: [] as number[], n: [] as number[], c: [] as number[], t: [] as number[] };
  const index: number[] = [];
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [1, -1]) {
      const u = axis === 0 ? 2 : 0;
      const v = axis === 1 ? 2 : 1;
      const base = out.p.length / 3;
      for (const [a, b] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ] as const) {
        const q = [0, 0, 0];
        q[axis] = sign > 0 ? max[axis]! : min[axis]!;
        q[u] = a ? max[u]! : min[u]!;
        q[v] = b ? max[v]! : min[v]!;
        out.p.push(...q);
        const n = [0, 0, 0];
        n[axis] = sign;
        out.n.push(...n);
        const shade = axis === 1 && sign < 0 ? 0.6 : axis !== 1 && b === 0 ? 0.8 : 1;
        out.c.push(shade, shade, shade);
        out.t.push(q[u]!, q[v]!);
      }
      // u × v points along +x for z, y; along −y for x, z; along +z for x, y.
      const right = (axis === 2) === sign > 0;
      if (right) index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else index.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  return {
    position: Float32Array.from(out.p),
    normal: Float32Array.from(out.n),
    color: Float32Array.from(out.c),
    uv: Float32Array.from(out.t),
    slot: new Uint8Array(out.p.length / 3).fill(SLOT_INDEX[slot]),
    index: Uint32Array.from(index),
  };
}

/** The tree or plant model behind `tree:<species>` and `plant:<kind>`, or null for a kit part. */
export function plantModel(part: string): string | null {
  const m = /^(tree|plant):(.+)$/.exec(part);
  if (!m) return null;
  for (const id of [`tree-${m[2]}`, `cover-${m[2]}`, `prop-${m[2]}`])
    if (MODEL_SPECS[id]) return id;
  return m[1] === 'tree' ? 'tree-broadleaf' : 'tree-shrub';
}

/** The plants' models by id, the same with every kit. */
const PLANTS = new Map<string, KitMesh>();

/** One file of a kit: its parts, and those of them packed so far. */
interface KitFile {
  parts: Kit;
  packed: Map<string, PartGeometry>;
  /** What its parts' pools are named by, so that none outlives the file it was made of. */
  version: number;
}

/** A whole kit given at once, in place of its files. */
const WHOLE = '';

/**
 * Parts by id: the kit's as far as its files are here (WP-2.305), plain boxes of their size before
 * and without them.
 */
export class KitLibrary {
  private readonly files = new Map<string, KitFile>();
  /** Counts the files that came, so that what was built before is known to be stale. */
  version = 0;
  private readonly boxes = new Map<string, KitMesh>();
  /** Plants and boxes, packed. */
  private readonly plain = new Map<string, PartGeometry>();

  /** `id` tells the kits of a layer apart. */
  constructor(readonly id = '') {}

  /**
   * The name of a part's pool of instances: a plant's is any kit's; another part's is this kit's
   * from the file it is now in, so that what stood in as a box does not stay one.
   */
  poolKey(part: string, lod: number): string {
    return plantModel(part)
      ? `${part}/${lod}`
      : `${part}/${lod} ${this.poolName(this.fileOf(part)?.version ?? 0)}`;
  }

  private poolName(version: number): string {
    return `${this.id}:${version}`;
  }

  /** The kit whole, in place of all its files (null: boxes again). */
  setKit(kit: Kit | null): void {
    this.files.clear();
    if (kit) this.setFile(WHOLE, kit);
    else this.version++;
  }

  /** The parts of one of the kit's files. */
  setFile(name: string, parts: Kit): void {
    this.files.set(name, { parts, packed: new Map(), version: ++this.version });
  }

  /**
   * Forgets a file's parts; only where nothing is drawn of them. Returns the end of its pools' names
   * (`poolKey`), or null where the file is not here.
   */
  dropFile(name: string): string | null {
    const f = this.files.get(name);
    if (!f) return null;
    this.files.delete(name);
    return ` ${this.poolName(f.version)}`;
  }

  get loaded(): boolean {
    return this.files.size > 0;
  }

  /** Whether all of these files are here. */
  holds(names: readonly string[]): boolean {
    return this.files.has(WHOLE) || (names.length > 0 && names.every((n) => this.files.has(n)));
  }

  private fileOf(part: string): KitFile | null {
    for (const f of this.files.values()) if (f.parts.has(part)) return f;
    return null;
  }

  private partOf(part: string): KitPart | undefined {
    return this.fileOf(part)?.parts.get(part);
  }

  /** Whether the kit holds a part, or it is a plant the engine models. */
  has(part: string): boolean {
    return plantModel(part) !== null || this.fileOf(part) !== null;
  }

  /** A part at a level; null where the kit drops it. */
  mesh(part: string, lod: number): KitMesh | null {
    const plant = plantModel(part);
    if (plant) return this.plant(plant);
    const p = this.partOf(part);
    if (p) return p.lods[lod] ?? null;
    let box = this.boxes.get(part);
    if (!box) {
      const { info, slot } = partOf(null, part);
      this.boxes.set(part, (box = boxMesh(info.min, info.max, slot)));
    }
    return box;
  }

  /** The kit's geometry for `meshHouse`: undefined where the kit lacks the part (then a box). */
  geometryOf = (part: string, lod: number): KitMesh | null | undefined => {
    const p = this.partOf(part);
    return p ? (p.lods[lod] ?? null) : undefined;
  };

  /** A plant's model: its colors are its own, so its slot is one no tint reaches. */
  private plant(id: string): KitMesh {
    let m = PLANTS.get(id);
    if (!m) {
      const b = buildModel(MODEL_SPECS[id]!);
      const n = b.position.length / 3;
      m = {
        position: Float32Array.from(b.position),
        normal: Float32Array.from(b.normal),
        // The baked occlusion, as the forest's trees carry it.
        color: Float32Array.from(b.color, (v, i) => v * b.ao[Math.floor(i / 3)]!),
        uv: new Float32Array(n * 2),
        slot: new Uint8Array(n).fill(SLOT_INDEX.pane),
        index: Uint32Array.from({ length: n }, (_, i) => i),
      };
      PLANTS.set(id, m);
    }
    return m;
  }

  /** Whether a part's panes are a lantern's. */
  lantern(part: string): boolean {
    return /lantern|lamp/.test(part) || isPale(part);
  }

  /** A part packed for instancing, kept; null where the kit drops it. */
  packed(part: string, lod: number): PartGeometry | null {
    const key = `${part}/${lod}`;
    const kept = (plantModel(part) ? null : this.fileOf(part))?.packed ?? this.plain;
    let g = kept.get(key);
    if (g) return g;
    const m = this.mesh(part, lod);
    if (!m) return null;
    g = plantModel(part)
      ? packPlant(m)
      : packPart(m, this.lantern(part), isFlag(part), isPale(part), isColored(part));
    kept.set(key, g);
    return g;
  }
}

/** A plant packed: every vertex keeps its own color, and nothing on it is glass. */
function packPlant(m: KitMesh): PartGeometry {
  const plain = { ...m, slot: new Uint8Array(m.slot.length).fill(SLOT_INDEX.leaf) };
  const g = packPart(plain, false);
  const id = g.attributes.find((a) => a.name === 'kitId')!.array;
  for (let i = 0; i < id.length; i += 4) id[i] = SLOT_MATERIAL.leaf;
  return g;
}

/** What an instance is dressed in, beside where it stands. */
export interface InstanceDress {
  colors: SlotColors;
  seed: number;
  soot: number;
  moss: number;
  /** Share of panes that light, and how late they burn (`Dress.late`; absent, 1). */
  lit: number;
  late?: number;
  /** Rise over run along the part's x, or what `turning` makes of a wheel's speed. */
  grade: number;
  /** How deep its foot goes under its own height (m). */
  sink: number;
  /** Drawn to this distance (m). */
  reach: number;
  /** One color for the first tint in place of the slot's (a crown's shade). */
  shade?: number;
}

/** Writes one instance (`KIT_INSTANCE`) at `at` (its cell's frame of offsets) into `out`. */
export function writeInstance(
  out: number[],
  g: PartGeometry,
  at: Readonly<V3>,
  turn: Readonly<Quat>,
  scale: Readonly<V3>,
  d: InstanceDress,
): void {
  const tint = (k: 0 | 1 | 2) => {
    if (d.shade !== undefined) return packColor([d.shade, d.shade, d.shade]);
    const s = g.owners[k];
    return s < 0 ? 0 : packColor([d.colors[s * 3]!, d.colors[s * 3 + 1]!, d.colors[s * 3 + 2]!]);
  };
  out.push(at[0], at[1], at[2], 0, turn[0], turn[1], turn[2], turn[3]);
  out.push(scale[0], scale[1], scale[2], d.grade);
  out.push(tint(0), tint(1), tint(2), pack3(paneHash(d.seed), d.soot, d.moss));
  out.push(d.reach, d.sink, d.lit, d.late ?? 1);
}

interface PoolEntry {
  pool: InstancePool;
  mesh: Mesh<InstancedBufferGeometry, MeshBasicNodeMaterial>;
  triangles: number;
}

/** Ranges of instances an owner has in the pools. */
export type Held = { key: string; start: number; count: number }[];

/** The pools of one band of distance and one material family. */
export class KitPools {
  readonly group = new Group();
  private readonly pools = new Map<string, PoolEntry>();

  constructor(
    private readonly material: MeshBasicNodeMaterial,
    private readonly band: Vector4,
    private readonly onMesh: (mesh: Mesh) => void = () => {},
  ) {}

  /** Puts instances (`writeInstance`'s floats) of a part into its pool. */
  add(key: string, part: PartGeometry, floats: number[], slot: number): Held[number] {
    let e = this.pools.get(key);
    if (!e) this.pools.set(key, (e = this.make(key, part)));
    const count = floats.length / KIT_INSTANCE.stride;
    const start = e.pool.add(Float32Array.from(floats), 0, count, slot);
    e.mesh.visible = e.pool.used > 0;
    return { key, start, count };
  }

  free(held: Held): void {
    for (const h of held) {
      const e = this.pools.get(h.key);
      if (!e) continue;
      e.pool.remove(h.start, h.count);
      e.mesh.visible = e.pool.used > 0;
    }
  }

  private make(key: string, part: PartGeometry): PoolEntry {
    const geometry = new InstancedBufferGeometry();
    setPacked(geometry, part);
    const pool = new InstancePool(geometry, KIT_INSTANCE, 64);
    const mesh = new Mesh(geometry, this.material);
    mesh.name = `kit:${key}`;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.userData.kit = { band: this.band, level: 1 } satisfies KitMeshState;
    this.onMesh(mesh);
    this.group.add(mesh);
    return { pool, mesh, triangles: part.index.length / 3 };
  }

  /** Draws, instances and triangles the pools hold now. */
  count(): { draws: number; instances: number; triangles: number } {
    let draws = 0;
    let instances = 0;
    let triangles = 0;
    for (const e of this.pools.values()) {
      if (!e.pool.used) continue;
      draws++;
      instances += e.pool.used;
      triangles += e.pool.used * e.triangles;
    }
    return { draws, instances, triangles };
  }

  clear(): void {
    for (const e of this.pools.values()) dropMesh(e.mesh);
    this.pools.clear();
  }

  /** Gives back the empty pools whose names end so (`KitLibrary.dropFile`). */
  drop(ending: string): void {
    for (const [key, e] of this.pools) {
      if (e.pool.used || !key.endsWith(ending)) continue;
      dropMesh(e.mesh);
      this.pools.delete(key);
    }
  }
}

/** The components and packing of the shared vertex (kitMaterial.ts). */
const SHAPE: Record<string, { size: number; normalized: boolean }> = {
  position: { size: 3, normalized: false },
  kitNormal: { size: 4, normalized: true },
  kitColor: { size: 4, normalized: true },
  kitUv: { size: 2, normalized: true },
  kitId: { size: 4, normalized: true },
  kitEarth: { size: 4, normalized: true },
  kitWear: { size: 4, normalized: true },
};

/** Gives a geometry the packed vertex attributes and its index. */
export function setPacked(
  geometry: BufferGeometry,
  part: Pick<PartGeometry, 'attributes' | 'index'>,
): void {
  for (const { name, array } of part.attributes) {
    const { size, normalized } = SHAPE[name]!;
    geometry.setAttribute(name, new BufferAttribute(array, size, normalized));
  }
  geometry.setIndex(new BufferAttribute(part.index, 1));
}
