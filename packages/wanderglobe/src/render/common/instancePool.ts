/**
 * Instances in one buffer that is never copied whole (the pattern of the fields' boundaries,
 * render/world/fields/boundaryLayer.ts, D-769): a mesh's instances are ranges of one interleaved
 * float array that grows by doubling. A range is handed out first-fit, written once and uploaded
 * alone, and freed by zeroing it, so that its instances fold to a point in the vertex stage until
 * the range is used again. Owners keep the range's start and its length.
 *
 * The layout is the caller's: `stride` floats an instance, read as the attributes `fields`. One
 * float may hold a slot (`slotAt`) that every write sets: the owner's index into a uniform array
 * of offsets from the eye, so that nothing is rewritten as the camera moves (Rule 4).
 */
import { InstancedInterleavedBuffer, InterleavedBufferAttribute } from 'three/webgpu';
import type { InstancedBufferGeometry } from 'three/webgpu';

export interface InstanceField {
  name: string;
  /** Floats, 1 to 4, and where they start in an instance. */
  size: number;
  at: number;
}

export interface InstanceLayout {
  stride: number;
  fields: readonly InstanceField[];
  /** The float that holds the owner's slot, or none. */
  slotAt?: number;
}

export class InstancePool {
  data: Float32Array;
  buffer: InstancedInterleavedBuffer;
  /** One past the last instance in use: what is drawn. */
  high = 0;
  /** Instances in use. */
  used = 0;
  /** Instances written since the caller last set this to 0 (stats). */
  written = 0;
  /** Free ranges under `high`, ascending, never touching. */
  private free: { start: number; count: number }[] = [];

  constructor(
    readonly geometry: InstancedBufferGeometry,
    readonly layout: InstanceLayout,
    capacity: number,
  ) {
    this.data = new Float32Array(Math.max(1, capacity) * layout.stride);
    this.buffer = this.attach();
  }

  private attach(): InstancedInterleavedBuffer {
    const { stride, fields } = this.layout;
    const buffer = new InstancedInterleavedBuffer(this.data, stride);
    for (const f of fields)
      this.geometry.setAttribute(f.name, new InterleavedBufferAttribute(buffer, f.size, f.at));
    this.geometry.instanceCount = this.high;
    return buffer;
  }

  get capacity(): number {
    return this.data.length / this.layout.stride;
  }

  /** Writes `n` instances of `src`, from its instance `from`, into a range; its start. */
  add(src: Float32Array, from: number, n: number, slot = 0): number {
    if (n <= 0) return -1;
    const { stride, slotAt } = this.layout;
    const start = this.take(n);
    this.data.set(src.subarray(from * stride, (from + n) * stride), start * stride);
    if (slotAt !== undefined)
      for (let i = 0; i < n; i++) this.data[(start + i) * stride + slotAt] = slot;
    this.touch(start, n);
    this.used += n;
    return start;
  }

  /** A range of `n`: the first free one that holds it, else past the end. */
  private take(n: number): number {
    for (let k = 0; k < this.free.length; k++) {
      const f = this.free[k]!;
      if (f.count < n) continue;
      const start = f.start;
      f.start += n;
      f.count -= n;
      if (f.count === 0) this.free.splice(k, 1);
      return start;
    }
    if (this.high + n > this.capacity) this.grow(this.high + n);
    const start = this.high;
    this.high += n;
    this.geometry.instanceCount = this.high;
    return start;
  }

  /** Frees the range `add` gave. */
  remove(start: number, n: number): void {
    if (n <= 0 || start < 0) return;
    const { stride } = this.layout;
    this.data.fill(0, start * stride, (start + n) * stride);
    this.touch(start, n);
    this.used -= n;
    this.release(start, n);
    // The top range goes back to the unused tail.
    const top = this.free[this.free.length - 1];
    if (top && top.start + top.count === this.high) {
      this.high = top.start;
      this.free.pop();
      this.geometry.instanceCount = this.high;
    }
  }

  /** Into the sorted free list by bisection, joined with its neighbors. */
  private release(start: number, n: number): void {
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
    const joinsPrev = prev !== undefined && prev.start + prev.count === start;
    const joinsNext = next !== undefined && start + n === next.start;
    if (joinsPrev) {
      prev.count += n;
      if (joinsNext) {
        prev.count += next.count;
        free.splice(lo, 1);
      }
    } else if (joinsNext) {
      next.start = start;
      next.count += n;
    } else free.splice(lo, 0, { start, count: n });
  }

  /** Frees every range at once. */
  clear(): void {
    this.data.fill(0, 0, this.high * this.layout.stride);
    this.touch(0, this.high);
    this.free = [];
    this.high = 0;
    this.used = 0;
    this.geometry.instanceCount = 0;
  }

  private touch(start: number, n: number): void {
    if (n <= 0) return;
    this.written += n;
    this.buffer.addUpdateRange(start * this.layout.stride, n * this.layout.stride);
    this.buffer.needsUpdate = true;
  }

  /** A larger array (twice, or what is needed): a whole upload, rare. */
  private grow(need: number): void {
    const old = this.data;
    this.data = new Float32Array(Math.max(need, this.capacity * 2) * this.layout.stride);
    this.data.set(old);
    this.geometry.dispose();
    this.buffer = this.attach();
  }
}
