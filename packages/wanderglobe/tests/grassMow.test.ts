/**
 * The carpet's grass on a town planned after the patch was made: it is mown off the streets and the
 * houses in a few frames, ahead of the whole patch's recomputation (a ring of blades stood on a
 * square for a moment after a jump).
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { CityLayer } from '../src/render/world/city/cityLayer';
import { mowNext } from '../src/render/world/ground/grassLayer';
import { SettlementFrame } from '../src/world/settlements/frame';
import { growSettlement } from '../src/world/settlements/grown';
import { packForStyle } from '../src/world/settlements/grown/packs';
import { packPlan } from '../src/world/settlements/pack';
import { recorded } from './grownSites';

const R = 500_000;

describe('mowing', () => {
  it('visits every node with grass once, over any number of slices', () => {
    const grass = Array.from({ length: 500 }, (_, k) => k % 3 !== 0);
    const asked: number[] = [];
    let from = 0;
    let slices = 0;
    while (from < 500) {
      let calls = 0;
      from = mowNext(
        from,
        500,
        (k) => grass[k]!,
        (k) => (asked.push(k), k % 2 === 0),
        (k) => (grass[k] = false),
        () => calls++ >= 2,
      );
      slices++;
    }
    expect(slices).toBeGreaterThan(5);
    expect(asked).toEqual([...Array(500).keys()].filter((k) => k % 3 !== 0));
    expect(grass.every((g, k) => g === (k % 3 !== 0 && k % 2 === 1))).toBe(true);
  });

  it('leaves no grass on a grown town’s streets', () => {
    const site = recorded(69);
    const pack = packForStyle(site.input.style)!;
    const plan = packPlan(growSettlement(site.input, site.patch, site.seed, pack, { radius: R }));
    const frame = new SettlementFrame([0.6, 0.3, 0.74], R);
    const at = (x: number, y: number) => new Vec3d(...frame.toSphere(x, y));
    const middle = at(0, 0);
    const layer = { plans: new Map([[69, { plan, frame }]]) };
    const tester = CityLayer.prototype.grassTester.call(layer as never, middle, 62)!;
    const n = 125;
    const dirs = Array.from({ length: n * n }, (_, k) => at((k % n) - 62, Math.floor(k / n) - 62));
    const grass = new Uint8Array(n * n).fill(1);
    const t0 = performance.now();
    const end = mowNext(
      0,
      n * n,
      (k) => grass[k] === 1,
      (k) => tester(dirs[k]!) === 0,
      (k) => (grass[k] = 0),
      () => false,
    );
    if (process.env.TIMES) console.log(`the whole patch mown in ${performance.now() - t0} ms`);
    expect(end).toBe(n * n);
    const bare = grass.reduce((s, g) => s + (g === 0 ? 1 : 0), 0);
    expect(bare).toBeGreaterThan(500);
    dirs.forEach((d, k) => expect(tester(d) === 0).toBe(grass[k] === 0));
  });
});
