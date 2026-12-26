/** The instance pool: ranges handed out, freed, joined and grown without touching each other. */
import { InstancedBufferGeometry } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { InstancePool } from '../src/render/common/instancePool';

const LAYOUT = {
  stride: 4,
  fields: [
    { name: 'a', size: 3, at: 0 },
    { name: 'b', size: 1, at: 3 },
  ],
  slotAt: 3,
} as const;
const pool = (capacity = 4) => new InstancePool(new InstancedBufferGeometry(), LAYOUT, capacity);
/** `n` instances whose first three floats are `v`. */
const some = (n: number, v: number) =>
  Float32Array.from({ length: n * 4 }, (_, i) => (i % 4 === 3 ? 0 : v));
const at = (p: InstancePool, i: number) => [...p.data.slice(i * 4, i * 4 + 4)];

describe('an instance pool', () => {
  it('writes a range with its slot and draws up to it', () => {
    const p = pool();
    const a = p.add(some(2, 1), 0, 2, 7);
    const b = p.add(some(3, 2), 1, 2, 9);
    expect([a, b]).toEqual([0, 2]);
    expect(at(p, 1)).toEqual([1, 1, 1, 7]);
    expect(at(p, 2)).toEqual([2, 2, 2, 9]);
    expect([p.high, p.used, p.geometry.instanceCount]).toEqual([4, 4, 4]);
  });

  it('zeroes a freed range, hands it out again and joins neighbors', () => {
    const p = pool(8);
    const [a, b, c] = [1, 2, 3].map((v) => p.add(some(2, v), 0, 2, v));
    p.remove(a!, 2);
    expect(at(p, 0)).toEqual([0, 0, 0, 0]);
    p.remove(b!, 2);
    // Four free side by side take one range of four; the last range has not moved.
    expect(p.add(some(4, 5), 0, 4, 5)).toBe(0);
    expect(at(p, c!)).toEqual([3, 3, 3, 3]);
    expect(p.used).toBe(6);
  });

  it('gives the tail back', () => {
    const p = pool(8);
    const a = p.add(some(2, 1), 0, 2);
    const b = p.add(some(2, 2), 0, 2);
    p.remove(a, 2);
    expect(p.high).toBe(4);
    p.remove(b, 2);
    expect([p.high, p.used, p.geometry.instanceCount]).toEqual([0, 0, 0]);
  });

  it('grows and keeps what it holds', () => {
    const p = pool(2);
    p.add(some(2, 1), 0, 2, 1);
    const before = p.buffer;
    p.add(some(5, 2), 0, 5, 2);
    expect(p.capacity).toBeGreaterThanOrEqual(7);
    expect(p.buffer).not.toBe(before);
    expect(at(p, 0)).toEqual([1, 1, 1, 1]);
    expect(at(p, 6)).toEqual([2, 2, 2, 2]);
    expect(p.geometry.getAttribute('a').count).toBe(p.capacity);
  });

  it('uploads only what changed', () => {
    const p = pool(64);
    p.add(some(10, 1), 0, 10);
    p.buffer.clearUpdateRanges();
    p.add(some(3, 2), 0, 3);
    expect(p.buffer.updateRanges).toEqual([{ start: 40, count: 12 }]);
  });

  it('survives any order of adds and removes', () => {
    const p = pool(2);
    const held = new Map<number, { start: number; n: number; v: number }>();
    let seed = 1;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let k = 1; k < 400; k++) {
      if (held.size && next(5) < 2) {
        const key = [...held.keys()][next(held.size)]!;
        const h = held.get(key)!;
        p.remove(h.start, h.n);
        held.delete(key);
      } else {
        const n = 1 + next(6);
        held.set(k, { start: p.add(some(n, k), 0, n, k), n, v: k });
      }
    }
    let used = 0;
    for (const h of held.values()) {
      used += h.n;
      for (let i = 0; i < h.n; i++) expect(at(p, h.start + i)).toEqual([h.v, h.v, h.v, h.v]);
    }
    expect(p.used).toBe(used);
    // Whatever is not held is zero, so its instances fold away.
    const sum = p.data.reduce((s, v) => s + (v !== 0 ? 1 : 0), 0);
    expect(sum).toBe(used * 4);
  });
});
