/**
 * The far trees' shared pages (WP-2.310): a part's instances stand where its own mesh had them,
 * what a slot no longer counts draws nothing, and the slots find their room.
 */
import { describe, expect, it } from 'vitest';
import { BufferAttribute, Group } from 'three/webgpu';
import type { InstancedBufferGeometry, Material, Mesh } from 'three/webgpu';
import { Vec3d } from '../src/core/vec3d';
import {
  freeRun,
  ImpostorPages,
  PAGE_INSTANCES,
  PAGE_REACH,
  slotSize,
} from '../src/render/world/forest/impostorPages';
import type { ImpostorRows } from '../src/render/world/forest/impostorPages';

const quad = {
  position: new BufferAttribute(new Float32Array(12), 3),
  index: new BufferAttribute(new Uint16Array(6), 1),
};

function rows(n: number, seed: number): ImpostorRows {
  const f = (size: number) =>
    Float32Array.from({ length: n * size }, (_, i) => 1 + ((i * 7 + seed * 13) % 97));
  return { iBase: f(3), iUp: f(3), iParams: f(4), iImpostor: f(2) };
}

interface PageArrays {
  iBase: Float32Array;
  iUp: Float32Array;
  iParams: Float32Array;
  iImpostor: Float32Array;
  count: number;
}

function arraysOf(group: Group, page = 0): PageArrays {
  const g = (group.children[page] as Mesh).geometry as InstancedBufferGeometry;
  const of = (name: string) => g.getAttribute(name).array as Float32Array;
  return {
    iBase: of('iBase'),
    iUp: of('iUp'),
    iParams: of('iParams'),
    iImpostor: of('iImpostor'),
    count: g.instanceCount,
  };
}

function pages(): { group: Group; p: ImpostorPages } {
  const group = new Group();
  return { group, p: new ImpostorPages(group, quad, {} as Material) };
}

describe('the far trees’ pages (WP-2.310)', () => {
  it('finds the first free run and sizes a slot with room to spare', () => {
    expect(freeRun([], 100, 40)).toBe(0);
    expect(freeRun([{ start: 0, capacity: 40 }], 100, 40)).toBe(40);
    expect(freeRun([{ start: 40, capacity: 40 }], 100, 40)).toBe(0);
    expect(
      freeRun(
        [
          { start: 0, capacity: 30 },
          { start: 40, capacity: 40 },
        ],
        100,
        20,
      ),
    ).toBe(80);
    expect(freeRun([{ start: 0, capacity: 90 }], 100, 20)).toBe(-1);
    for (const n of [1, 63, 64, 1000, 40_000]) {
      expect(slotSize(n)).toBeGreaterThanOrEqual(n + (n >> 3));
      expect(slotSize(n) % 64).toBe(0);
    }
  });

  it('writes a part’s instances relative to the page’s origin', () => {
    const { group, p } = pages();
    const a = new Vec3d(500_000, 10, -20);
    const b = new Vec3d(500_700, -30, 450);
    const ra = rows(100, 1);
    const rb = rows(50, 2);
    const sa = p.write(null, a, ra, 100)!;
    const sb = p.write(null, b, rb, 50)!;
    expect(group.children.length).toBe(1);
    const got = arraysOf(group);
    expect(sa.start).toBe(0);
    expect(sb.start).toBe(sa.capacity);
    expect(got.count).toBe(sb.start + 50);
    // The first part's origin is the page's.
    expect([...got.iBase.subarray(0, 300)]).toEqual([...ra.iBase]);
    for (let i = 0; i < 50; i++) {
      const o = (sb.start + i) * 3;
      expect(got.iBase[o]).toBeCloseTo(rb.iBase[i * 3]! + 700, 3);
      expect(got.iBase[o + 1]).toBeCloseTo(rb.iBase[i * 3 + 1]! - 40, 3);
      expect(got.iBase[o + 2]).toBeCloseTo(rb.iBase[i * 3 + 2]! + 470, 3);
    }
    expect([...got.iParams.subarray(sb.start * 4, sb.start * 4 + 200)]).toEqual([...rb.iParams]);
    expect([...got.iUp.subarray(sb.start * 3, sb.start * 3 + 150)]).toEqual([...rb.iUp]);
    expect([...got.iImpostor.subarray(sb.start * 2, sb.start * 2 + 100)]).toEqual([
      ...rb.iImpostor,
    ]);
    // Between the slots nothing draws.
    expect(got.iParams.subarray(100 * 4, sb.start * 4).every((x) => x === 0)).toBe(true);
    p.place(new Vec3d(500_000, 0, 0));
    expect(p.stats).toEqual({ draws: 1, instances: 150, pages: 1 });
    const mesh = group.children[0]!;
    expect([mesh.position.x, mesh.position.y, mesh.position.z]).toEqual([0, 10, -20]);
  });

  it('empties what a slot no longer counts, and keeps the slot while the count fits', () => {
    const { group, p } = pages();
    const o = new Vec3d(1, 2, 3);
    const s = p.write(null, o, rows(1000, 1), 1000)!;
    const again = p.write(s, o, rows(1000, 3), 700)!;
    expect(again).toBe(s);
    const got = arraysOf(group);
    expect(got.count).toBe(700);
    expect(got.iParams.subarray(700 * 4, 1000 * 4).every((x) => x === 0)).toBe(true);
    expect(got.iParams.subarray(0, 700 * 4).every((x) => x > 0)).toBe(true);
    // Much smaller, or larger than its room: another slot.
    const small = p.write(again, o, rows(1000, 3), 100)!;
    expect(small).not.toBe(s);
    expect(small.capacity).toBe(slotSize(100));
    const large = p.write(small, o, rows(5000, 3), 5000)!;
    expect(large.capacity).toBe(slotSize(5000));
    expect(p.write(large, o, rows(1, 1), 0)).toBeNull();
    expect(group.children.length).toBe(0);
  });

  it('hides a slot by its scales’ sign and shows it as it was', () => {
    const { group, p } = pages();
    const o = new Vec3d();
    const r = rows(40, 5);
    const s = p.write(null, o, r, 40)!;
    p.hide(s, true);
    const got = arraysOf(group);
    for (let i = 0; i < 40; i++) {
      expect(got.iParams[i * 4 + 1]).toBe(-r.iParams[i * 4 + 1]!);
      expect(got.iParams[i * 4]).toBe(r.iParams[i * 4]!);
    }
    p.place(o);
    expect(p.stats.instances).toBe(0);
    p.hide(s, false);
    expect([...got.iParams.subarray(0, 160)]).toEqual([...r.iParams]);
    // Written while hidden, it shows.
    p.hide(s, true);
    expect(p.write(s, o, r, 40)!.hidden).toBe(false);
    expect([...got.iParams.subarray(0, 160)]).toEqual([...r.iParams]);
  });

  it('gives a released slot’s room to the next and drops an empty page', () => {
    const { group, p } = pages();
    const o = new Vec3d();
    const a = p.write(null, o, rows(100, 1), 100)!;
    const b = p.write(null, o, rows(100, 2), 100)!;
    p.release(a);
    const got = arraysOf(group);
    expect(got.iParams.subarray(0, 400).every((x) => x === 0)).toBe(true);
    const c = p.write(null, o, rows(90, 3), 90)!;
    expect(c.start).toBe(0);
    p.release(b);
    expect(arraysOf(group).count).toBe(90);
    p.release(c);
    expect(group.children.length).toBe(0);
  });

  it('opens another page for a part far from the first, or when one is full', () => {
    const { group, p } = pages();
    const o = new Vec3d(400_000, 0, 0);
    p.write(null, o, rows(10, 1), 10);
    p.write(null, new Vec3d(400_000, PAGE_REACH + 1, 0), rows(10, 1), 10);
    expect(group.children.length).toBe(2);
    const big = rows(PAGE_INSTANCES, 2);
    p.write(null, o, big, PAGE_INSTANCES - 4096);
    expect(group.children.length).toBe(3);
    // One part larger than a page has a page of its own size.
    const huge = p.write(null, o, rows(PAGE_INSTANCES + 10, 2), PAGE_INSTANCES + 10)!;
    expect(huge.capacity).toBe(slotSize(PAGE_INSTANCES + 10));
    p.clear();
    expect(group.children.length).toBe(0);
  });
});
