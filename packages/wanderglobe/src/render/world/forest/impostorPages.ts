/**
 * The far trees of many parts in a few draws (WP-2.310, D-1700).
 *
 * A part of the forest drew its impostors as a mesh of its own: some fifty draws a frame in
 * wooded country, each of which costs the page's thread as much as any other draw, for a quad a
 * tree. Here the parts share instance buffers, the pages: a part holds a run of instances in a
 * page, its slot, and a page is one draw. A slot's feet are written relative to the page's
 * origin, which lies within `PAGE_REACH` of the part's own, so a float still holds them to the
 * millimeter.
 *
 * What a page holds outside the slots' counted instances has a scale of zero (`iParams` all
 * zero), which the impostors' vertex stage collapses to nothing; so a page draws to its highest
 * counted instance and the gaps cost only their vertices. A part that is not to draw (out of the
 * wanted set, or out of range) keeps its slot with its scales negated, which collapse as well and
 * come back without another sorting. A page is not culled by the view: the parts behind the eye
 * are drawn too, and clipped.
 */
import {
  BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
} from 'three/webgpu';
import type { Group, Material } from 'three/webgpu';
import type { Vec3d } from '../../../core/vec3d';
import { placeCameraRelative } from '../../common/cameraRelative';
import { dropMesh } from '../../common/dropMesh';

/** A page's instances: 48 bytes each, so some 3 MB a page. */
export const PAGE_INSTANCES = 65536;
/** A part takes a slot only in a page whose origin lies within this of its own (m). */
export const PAGE_REACH = 20_000;
/** Slots are sized in steps of this many instances, with an eighth to spare. */
const SLOT_STEP = 64;

const ATTRIBUTES = [
  ['iBase', 3],
  ['iUp', 3],
  ['iParams', 4],
  ['iImpostor', 2],
] as const;

/** The instances of one part as they are handed over: `count` of them from the arrays' start. */
export interface ImpostorRows {
  iBase: Float32Array;
  iUp: Float32Array;
  iParams: Float32Array;
  iImpostor: Float32Array;
}

interface Page {
  mesh: Mesh;
  geometry: InstancedBufferGeometry;
  origin: Vec3d;
  capacity: number;
  arrays: Float32Array[];
  attributes: InstancedBufferAttribute[];
  /** The slots by their start. */
  slots: ImpostorSlot[];
}

/** A part's run of instances in a page. */
export interface ImpostorSlot {
  readonly page: unknown;
  readonly start: number;
  readonly capacity: number;
  /** The instances it holds. */
  readonly count: number;
  /** Whether they draw nothing for now (`hide`). */
  readonly hidden: boolean;
}

interface Slot extends ImpostorSlot {
  page: Page;
  start: number;
  capacity: number;
  count: number;
  hidden: boolean;
}

/** A free run of `size` instances among `slots` (sorted by start) of a page, or −1. */
export function freeRun(
  slots: readonly { start: number; capacity: number }[],
  capacity: number,
  size: number,
): number {
  let at = 0;
  for (const s of slots) {
    if (s.start - at >= size) return at;
    at = s.start + s.capacity;
  }
  return capacity - at >= size ? at : -1;
}

/** The instances a slot for `count` is given: a step's multiple with an eighth to spare. */
export function slotSize(count: number): number {
  return Math.ceil((count + (count >> 3)) / SLOT_STEP) * SLOT_STEP;
}

export class ImpostorPages {
  private readonly pages: Page[] = [];
  private shown = true;
  /** The pages drawn and the instances counted in them, after `place`. */
  readonly stats = { draws: 0, instances: 0, pages: 0 };

  constructor(
    private readonly group: Group,
    private readonly quad: { position: BufferAttribute; index: BufferAttribute },
    private material: Material,
  ) {}

  /** Another material for every page (the grown trees' atlas). */
  setMaterial(material: Material): void {
    this.material = material;
    for (const p of this.pages) p.mesh.material = material;
  }

  /** Shows or hides every page (a tool's switch). */
  show(on: boolean): void {
    this.shown = on;
  }

  /**
   * Writes a part's `count` instances (feet relative to `origin`) into its slot and returns the
   * slot: `slot` where they fit it, else another, with `slot` given back. None for a count of 0.
   */
  write(
    slot: ImpostorSlot | null,
    origin: Readonly<Vec3d>,
    rows: ImpostorRows,
    count: number,
  ): ImpostorSlot | null {
    let s = slot as Slot | null;
    if (count === 0) {
      if (s) this.release(s);
      return null;
    }
    // Too small, or so much too large that its gap is worth giving back.
    if (s && (count > s.capacity || slotSize(count) * 2 < s.capacity)) {
      this.release(s);
      s = null;
    }
    s ??= this.claim(origin, slotSize(count));
    const page = s.page;
    const [iBase, iUp, iParams, iImpostor] = page.arrays as [
      Float32Array,
      Float32Array,
      Float32Array,
      Float32Array,
    ];
    const at = s.start;
    // The part's origin from the page's, in float64.
    const dx = origin.x - page.origin.x;
    const dy = origin.y - page.origin.y;
    const dz = origin.z - page.origin.z;
    for (let i = 0, o = at * 3; i < count * 3; i += 3, o += 3) {
      iBase[o] = rows.iBase[i]! + dx;
      iBase[o + 1] = rows.iBase[i + 1]! + dy;
      iBase[o + 2] = rows.iBase[i + 2]! + dz;
    }
    iUp.set(rows.iUp.subarray(0, count * 3), at * 3);
    iParams.set(rows.iParams.subarray(0, count * 4), at * 4);
    iImpostor.set(rows.iImpostor.subarray(0, count * 2), at * 2);
    const was = s.count;
    if (was > count) iParams.fill(0, (at + count) * 4, (at + was) * 4);
    s.count = count;
    s.hidden = false;
    for (const [k, [, size]] of ATTRIBUTES.entries()) {
      // The scales alone reach past the count, to empty what the slot drew before.
      const n = k === 2 ? Math.max(count, was) : count;
      this.sent(page, k, at * size, n * size);
    }
    this.counted(page);
    return s;
  }

  /** Gives a slot back: its instances draw nothing, and a page without slots goes. */
  release(slot: ImpostorSlot): void {
    const s = slot as Slot;
    const page = s.page;
    const i = page.slots.indexOf(s);
    if (i < 0) return;
    page.slots.splice(i, 1);
    if (page.slots.length === 0) {
      this.drop(page);
      return;
    }
    if (s.count > 0) {
      page.arrays[2]!.fill(0, s.start * 4, (s.start + s.count) * 4);
      this.sent(page, 2, s.start * 4, s.count * 4);
    }
    s.count = 0;
    this.counted(page);
  }

  /** Has a slot's instances draw nothing (`hidden`), or draw again as they were written. */
  hide(slot: ImpostorSlot, hidden: boolean): void {
    const s = slot as Slot;
    if (s.hidden === hidden) return;
    s.hidden = hidden;
    const params = s.page.arrays[2]!;
    // The scale's sign: the vertex stage collapses a tree whose scale is below zero.
    for (let i = s.start * 4 + 1, end = (s.start + s.count) * 4; i < end; i += 4)
      params[i] = hidden ? -Math.abs(params[i]!) : Math.abs(params[i]!);
    this.sent(s.page, 2, s.start * 4, s.count * 4);
  }

  /** Places the pages round the eye and counts what they draw. */
  place(eye: Readonly<Vec3d>): void {
    let draws = 0;
    let instances = 0;
    for (const p of this.pages) {
      p.mesh.visible = this.shown && p.geometry.instanceCount > 0;
      if (!p.mesh.visible) continue;
      draws++;
      for (const s of p.slots) if (!s.hidden) instances += s.count;
      placeCameraRelative(p.mesh, p.origin, eye);
    }
    this.stats.draws = draws;
    this.stats.instances = instances;
    this.stats.pages = this.pages.length;
  }

  /** A mesh of one instance with the pages' material, for a pipeline made ahead. */
  sample(): Mesh {
    const g = this.geometry(1).geometry;
    g.instanceCount = 1;
    const mesh = new Mesh(g, this.material);
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Drops every page. */
  clear(): void {
    for (const p of [...this.pages]) this.drop(p);
  }

  private claim(origin: Readonly<Vec3d>, size: number): Slot {
    for (const page of this.pages) {
      if (page.origin.distanceTo(origin) > PAGE_REACH) continue;
      const start = freeRun(page.slots, page.capacity, size);
      if (start >= 0) return this.slot(page, start, size);
    }
    const capacity = Math.max(PAGE_INSTANCES, size);
    const { geometry, arrays, attributes } = this.geometry(capacity);
    const mesh = new Mesh(geometry, this.material);
    mesh.userData.triangles = 2;
    mesh.frustumCulled = false;
    mesh.visible = false;
    this.group.add(mesh);
    const page: Page = {
      mesh,
      geometry,
      origin: origin.clone(),
      capacity,
      arrays,
      attributes,
      slots: [],
    };
    this.pages.push(page);
    return this.slot(page, 0, size);
  }

  private slot(page: Page, start: number, capacity: number): Slot {
    const s: Slot = { page, start, capacity, count: 0, hidden: false };
    const i = page.slots.findIndex((o) => o.start > start);
    page.slots.splice(i < 0 ? page.slots.length : i, 0, s);
    return s;
  }

  private geometry(capacity: number): {
    geometry: InstancedBufferGeometry;
    arrays: Float32Array[];
    attributes: InstancedBufferAttribute[];
  } {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', this.quad.position);
    geometry.setIndex(this.quad.index);
    const arrays: Float32Array[] = [];
    const attributes: InstancedBufferAttribute[] = [];
    for (const [name, size] of ATTRIBUTES) {
      const array = new Float32Array(capacity * size);
      const a = new InstancedBufferAttribute(array, size);
      geometry.setAttribute(name, a);
      arrays.push(array);
      attributes.push(a);
    }
    geometry.instanceCount = 0;
    return { geometry, arrays, attributes };
  }

  /** Marks `length` floats from `offset` of a page's attribute `k` to be sent. */
  private sent(page: Page, k: number, offset: number, length: number): void {
    if (length <= 0) return;
    const a = page.attributes[k]!;
    a.addUpdateRange(offset, length);
    a.needsUpdate = true;
  }

  /** A page draws to its highest counted instance. */
  private counted(page: Page): void {
    let high = 0;
    for (const s of page.slots) if (s.count > 0) high = Math.max(high, s.start + s.count);
    page.geometry.instanceCount = high;
  }

  private drop(page: Page): void {
    const i = this.pages.indexOf(page);
    if (i >= 0) this.pages.splice(i, 1);
    // The quad is shared, as it was among the parts' own meshes.
    dropMesh(page.mesh);
  }
}
