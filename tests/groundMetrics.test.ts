/**
 * The ground detail's metrics (src/app/bench/groundMetrics.ts, P-022) and the benchmark's adapter
 * check (src/app/bench/adapter.ts, D-120) on synthetic input.
 */
import { describe, expect, it } from 'vitest';
import { adapterFacts, adapterInfoFields, classifyAdapter } from '../src/app/bench/adapter';
import {
  largestFlatPane,
  latticePatch,
  PANE_RADIUS,
  PassingCounter,
} from '../src/app/bench/groundMetrics';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { localFrame } from '../src/world/edits/frame';

const R = 500_000;
const spot = latLonToDirection(12.3 * DEG, 45.6 * DEG);
const disk = Math.PI * PANE_RADIUS * PANE_RADIUS;

describe('the largest flat pane', () => {
  it('is the whole disk on level ground', () => {
    for (const level of [9, 12, 14]) {
      const p = latticePatch(spot, { radius: R, level, height: () => 100 })!;
      const r = largestFlatPane(p);
      expect(r.area).toBeGreaterThan(disk * 0.98);
      expect(r.area).toBeLessThan(disk * 1.02);
      expect(r.exemptArea).toBe(0);
    }
  });

  it('is the whole disk on an even slope, and smaller where the ground bends', () => {
    const { east } = localFrame(spot);
    // A 10% slope toward the east: one plane, one pane.
    const slope = (d: Readonly<Vec3d>) => 100 + 0.1 * d.dot(east) * R;
    const even = largestFlatPane(latticePatch(spot, { radius: R, level: 12, height: slope })!);
    expect(even.area).toBeGreaterThan(disk * 0.98);
    // A ridge along the north through the spot: the two sides differ by more than 2°.
    const ridge = (d: Readonly<Vec3d>) => 100 - 0.1 * Math.abs(d.dot(east) * R);
    const bent = largestFlatPane(latticePatch(spot, { radius: R, level: 12, height: ridge })!);
    expect(bent.area).toBeLessThan(disk * 0.6);
    expect(bent.area).toBeGreaterThan(disk * 0.4);
  });

  it('is about a triangle on ground that bends at every vertex', () => {
    // Every other lattice vertex 0.3 m up on 3 m quads: neighbors differ by several degrees.
    const level = 12;
    const N = 64 * 2 ** level;
    const bumpy = (d: Readonly<Vec3d>) => {
      const x = Math.atan2(d.x, d.z);
      const y = Math.asin(d.y);
      const i = Math.round((x * N * 2) / Math.PI);
      const j = Math.round((y * N * 2) / Math.PI);
      return 100 + ((i * 7 + j * 13) % 3 === 0 ? 0.3 : 0);
    };
    const r = largestFlatPane(latticePatch(spot, { radius: R, level, height: bumpy })!);
    expect(r.area).toBeLessThan(30);
    expect(r.meanFace).toBeGreaterThan(2);
    expect(r.meanFace).toBeLessThan(6);
  });

  it('leaves exempt ground out', () => {
    const { east } = localFrame(spot);
    const p = latticePatch(spot, {
      radius: R,
      level: 12,
      height: () => 50,
      exempt: (d) => d.dot(east) > 0,
    })!;
    const r = largestFlatPane(p);
    expect(r.exemptArea).toBeGreaterThan(disk * 0.45);
    expect(r.area).toBeLessThan(disk * 0.55);
    expect(r.area + r.exemptArea).toBeGreaterThan(disk * 0.98);
  });

  it('knows no height where none is known', () => {
    expect(latticePatch(spot, { radius: R, level: 9, height: () => null })).toBeNull();
  });
});

describe('the passing rate', () => {
  it('counts each object once, within the radius, by the ground under the walker', () => {
    const { east, north } = localFrame(spot);
    const at = (e: number, n: number) =>
      spot
        .clone()
        .addScaled(east, e / R)
        .addScaled(north, n / R)
        .normalize()
        .scale(R + 20);
    // Objects every 10 m along a 100 m walk north: 3 m to the east (pass) and 7 m to the west.
    const objects = Array.from({ length: 10 }, (_, k) => [
      { id: `near${k}`, kind: 'cover-boulder', at: at(3, k * 10 + 5) },
      { id: `far${k}`, kind: 'cover-boulder', at: at(-7, k * 10 + 5) },
      { id: `tuft${k}`, kind: 'cover-tuft', at: at(1, k * 10 + 5), counts: false },
    ]).flat();
    const c = new PassingCounter(R);
    for (let m = 0; m <= 100; m += 0.5) {
      const here = spot
        .clone()
        .addScaled(north, m / R)
        .normalize();
      c.sample(here, m === 0 ? 0 : 0.5, m < 50 ? 'open' : 'forest', objects);
    }
    const s = c.summary();
    expect(s.objects).toBe(10);
    expect(s.meters).toBeCloseTo(100, 6);
    expect(s.metersPerObject).toBeCloseTo(10, 6);
    expect(s.byGround.open!.objects).toBe(5);
    expect(s.byGround.forest!.objects).toBe(5);
    expect(s.byKind).toEqual({ 'cover-boulder': 10 });
    expect(s.notCounted).toEqual({ 'cover-tuft': 10 });
  });
});

describe('the adapter check', () => {
  it('classes adapters by what they say of themselves', () => {
    const lavapipe = {
      vendor: 'mesa',
      architecture: 'software',
      device: 'llvmpipe-llvm-20-1-2-256-bits-',
      description: 'llvmpipe: Mesa 25.2.8 (LLVM 20.1.2)',
    };
    expect(classifyAdapter(lavapipe).class).toBe('software');
    expect(classifyAdapter({ vendor: 'google', isFallbackAdapter: true }).class).toBe('software');
    // What Chromium tells a page by default on the G14: vendor and architecture only.
    expect(classifyAdapter({ vendor: 'amd', architecture: 'rdna-3' }).class).toBe('unknown');
    expect(classifyAdapter({ vendor: 'nvidia', architecture: 'blackwell' }).class).toBe('discrete');
    // With the developer features on, or from Dawn: the description and Chromium's type.
    expect(
      classifyAdapter({
        vendor: 'amd',
        architecture: 'rdna-3',
        description: 'AMD Radeon(TM) 890M Graphics',
      }).class,
    ).toBe('integrated');
    expect(classifyAdapter({ vendor: 'amd', description: 'AMD Radeon RX 7600S' }).class).toBe(
      'discrete',
    );
    expect(classifyAdapter({ vendor: 'amd', type: 'integrated GPU' }).class).toBe('integrated');
    expect(
      classifyAdapter({ vendor: 'nvidia', description: 'NVIDIA GeForce RTX 5070 Ti Laptop GPU' })
        .class,
    ).toBe('discrete');
    expect(classifyAdapter({ vendor: 'intel', description: 'Intel(R) UHD Graphics' }).class).toBe(
      'integrated',
    );
    expect(classifyAdapter({ vendor: 'apple', architecture: 'metal-3' }).class).toBe('integrated');
    expect(classifyAdapter(null).class).toBe('unknown');
  });

  it('records every field the platform gives, getters on the prototype included', () => {
    class Info {
      get vendor() {
        return 'nvidia';
      }
      get architecture() {
        return 'blackwell';
      }
      get subgroupMinSize() {
        return 32;
      }
    }
    Object.defineProperty(Info.prototype, 'vendor', { enumerable: true });
    Object.defineProperty(Info.prototype, 'architecture', { enumerable: true });
    Object.defineProperty(Info.prototype, 'subgroupMinSize', { enumerable: true });
    const info = new Info();
    expect(adapterInfoFields(info)).toEqual({
      vendor: 'nvidia',
      architecture: 'blackwell',
      subgroupMinSize: 32,
    });
    const f = adapterFacts(info);
    expect(f.name).toBe('nvidia blackwell');
    expect(f.class).toBe('discrete');
    expect(adapterFacts(undefined).name).toBe('unknown GPU');
  });
});
