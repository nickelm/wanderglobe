/**
 * The painted sea at low tide (`render/world/water/seaLevel.ts`): it lies under the water's surface
 * wherever that is drawn, at no other time does it leave its level, and it gives way without a step.
 */
import { float } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { childTiles, tileForDirection } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import {
  boundStep,
  FloodReach,
  floodShare,
  LOW_SEA,
  LowSea,
  paintedSea,
  seaDrop,
} from '../src/render/world/water/seaLevel';
import { SHEET_LOD } from '../src/render/world/water/surface/sheetTiles';
import { localFrame } from '../src/world/edits/frame';
import { HIGHEST_TIDE, tideMove, tideShare } from '../src/world/water/tides';

const R = PLANET_RADIUS;
const eye = new Vec3d(0.3, 0.5, 0.8).normalize();
const { east, north } = localFrame(eye);
const spot = (e: number, n: number) =>
  eye
    .clone()
    .addScaled(east, e / R)
    .addScaled(north, n / R)
    .normalize();
/** A coast whose range grows by a meter in 3 km. */
const coast = {
  tidalRange: (d: Readonly<Vec3d>) => 4 + (d.dot(east) * R) / 3000 - (d.dot(north) * R) / 9000,
};

describe('the painted sea at low tide', () => {
  it('stays where it is at mean tide, over it, and without a coast', () => {
    expect(seaDrop(coast, eye, R, 0)).toBeNull();
    expect(seaDrop(coast, eye, R, 0.7)).toBeNull();
    expect(seaDrop(coast, eye, R, Number.NaN)).toBeNull();
    expect(seaDrop(undefined, eye, R, -1)).toBeNull();
  });

  it('sinks under the water’s surface at every place and height near the eye', () => {
    for (const tide of [-1, -0.5, -0.05]) {
      const { drop, high } = seaDrop(coast, eye, R, tide)!;
      for (let e = -6500; e <= 6500; e += 1300)
        for (let n = -6500; n <= 6500; n += 1300) {
          if (Math.hypot(e, n) > LOW_SEA.range[1]) continue;
          const range = coast.tidalRange(spot(e, n));
          for (let level = 0; level < 4; level += 0.25) {
            const surface = -tide * 0.5 * range * tideShare(level, range);
            const paint = drop * Math.min(1, Math.max(0, 1 - level / high));
            expect(paint, `${e}, ${n} at ${level} m, tide ${tide}`).toBeGreaterThanOrEqual(surface);
          }
        }
      // But not much farther than the widest range asks.
      expect(drop).toBeLessThan(-tide * 0.5 * (4 + 7000 / 2800) * 1.1 + 0.1);
    }
  });

  it('moves without a step as the tide turns and the eye travels', () => {
    let last = 0;
    for (let tide = -0.001; tide > -1; tide -= 0.001) {
      const { drop } = seaDrop(coast, eye, R, tide)!;
      expect(drop - last).toBeGreaterThan(0);
      expect(drop - last).toBeLessThan(0.01);
      last = drop;
    }
    last = seaDrop(coast, eye, R, -1)!.drop;
    for (let e = 10; e < 3000; e += 10) {
      const { drop } = seaDrop(coast, spot(e, 0), R, -1)!;
      expect(Math.abs(drop - last)).toBeLessThan(0.01);
      last = drop;
    }
  });

  it('sinks as far out as the sheets of water reach, and no farther', () => {
    // The sheets give way to the paint between 60 and 95% of their range.
    expect(LOW_SEA.range[0]).toBeCloseTo(0.6 * SHEET_LOD.range, 6);
    expect(LOW_SEA.range[1]).toBeCloseTo(0.95 * SHEET_LOD.range, 6);
  });

  it('starts, and is put back, at no drop at all', () => {
    const low = new LowSea();
    expect(low.drop.value).toBe(0);
    low.set({ drop: 2, high: 2.2 });
    expect([low.drop.value, low.high.value]).toEqual([2, 2.2]);
    low.set({ drop: 0, high: 2.2, rise: 1.5 });
    // High tide: the sea stands over its level, and nothing has sunk.
    expect([low.drop.value, low.sunk]).toEqual([-1.5, 0]);
    low.set(null);
    expect([low.drop.value, low.sunk]).toEqual([0, 0]);
    expect(low.high.value).toBeGreaterThan(0);
  });
});

describe('the painted sea where no surface of its own is drawn over it', () => {
  it('stands at the level a body floats at, under the mean and over it', () => {
    expect(paintedSea(coast, eye, 0)).toBeNull();
    expect(paintedSea(null, eye, -1)).toBeNull();
    for (const tide of [-1, -0.4, 0.4, 1]) {
      const { drop, rise, high } = paintedSea(coast, eye, tide)!;
      expect(Math.min(drop, rise)).toBe(0);
      const range = coast.tidalRange(eye);
      for (let level = 0; level < 4; level += 0.25) {
        // As `LowSea.sink` moves a deep vertex.
        const share = Math.min(1, Math.max(0, 1 - level / high));
        expect((rise - drop) * share).toBeCloseTo(tideMove(level, 100, range, tide, 1), 9);
      }
    }
  });
});

/** A shader expression's value: the arithmetic `LowSea` is made of, on constants and uniforms. */
function valueOf(node: Node): number {
  const n = node as unknown as Record<string, Node> & {
    op?: string;
    method?: string;
    node?: Node;
    value?: number;
  };
  const [a, b, c] = [n.aNode, n.bNode, n.cNode].map((x) => (x ? valueOf(x) : NaN)) as [
    number,
    number,
    number,
  ];
  if (n.op) {
    const by: Record<string, number> = { '+': a + b, '-': a - b, '*': a * b, '/': a / b };
    if (n.op in by) return by[n.op]!;
  } else if (n.method) {
    const t = Math.min(1, Math.max(0, (c - a) / (b - a)));
    const by: Record<string, number> = {
      max: Math.max(a, b),
      min: Math.min(a, b),
      clamp: Math.min(c, Math.max(b, a)),
      negate: -a,
      smoothstep: t * t * (3 - 2 * t),
    };
    if (n.method in by) return by[n.method]!;
  } else if (typeof n.value === 'number') return n.value;
  else if (n.node) return valueOf(n.node);
  throw new Error(`No value for ${node.constructor.name} ${n.op ?? n.method ?? ''}`);
}
const at = (m: number) => float(m) as Node<'float'>;

describe('the painted sea at high tide', () => {
  it('is drawn in full at every level it rises to, and not up a cliff', () => {
    const low = new LowSea();
    for (let rise = 0; rise <= HIGHEST_TIDE; rise += 0.25) {
      low.set({ drop: 0, high: Math.max(0.05, rise), rise });
      // The sea's surface, and up to a meter of a steep shore's triangle over it.
      for (const over of [-rise, -0.5 * rise, 0, 1])
        expect(valueOf(low.gate(at(rise + over))), `${rise} m, ${over}`).toBe(1);
      expect(valueOf(low.gate(at(rise + 3)))).toBe(0);
    }
    // At mean and low tide the gate is where it always was.
    for (const drop of [0, 2]) {
      low.set({ drop, high: 2 });
      expect(valueOf(low.gate(at(1)))).toBe(1);
      expect(valueOf(low.gate(at(2)))).toBe(0.5);
      expect(valueOf(low.gate(at(3)))).toBe(0);
    }
  });

  it('covers low ground near the eye to the level a body floats at, and none far away', () => {
    const low = new LowSea();
    for (const tide of [0.25, 0.5, 1]) {
      low.set(paintedSea(coast, eye, tide));
      const level = tideMove(0, 0, coast.tidalRange(eye), tide, 1);
      expect(valueOf(low.risenAt(at(100)))).toBeCloseTo(level, 9);
      expect(low.risen).toBeCloseTo(level, 9);
      expect(valueOf(low.risenAt(at(LOW_SEA.range[1])))).toBe(0);
    }
    for (const tide of [-1, -0.3, 0]) {
      low.set(paintedSea(coast, eye, tide));
      expect(valueOf(low.risenAt(at(100))) + 0).toBe(0);
      expect(low.risen).toBe(0);
    }
  });

  it('gives the terrain bounds that hold it and stand still for most of a tide', () => {
    const steps = new Set<number>();
    for (let m = 0; m <= HIGHEST_TIDE; m += 0.01) {
      expect(boundStep(m)).toBeGreaterThanOrEqual(m);
      expect(boundStep(m) - m).toBeLessThan(0.25);
      steps.add(boundStep(m));
    }
    expect(boundStep(0)).toBe(0);
    expect(steps.size).toBe(1 + 4 * HIGHEST_TIDE);
  });
});

describe('the reach of the painted sea over dry ground', () => {
  // Sea west of a line through the eye, land east of it.
  const shore = { heightAt: (d: Readonly<Vec3d>) => d.dot(east) * R };
  const reach = new FloodReach(shore, R, Infinity);
  /** The share at a direction, as the vertex shader has it on the tile of `level` there. */
  const share = (e: number, level: number): number => {
    const t = tileForDirection(spot(e, 300), level);
    const packed = reach.tile(t);
    return Math.max(...[0, 1, 2, 3].map((k) => floodShare(packed, k)));
  };

  it('takes the ground within 1.5 km of the sea and leaves what lies farther', () => {
    for (const level of [10, 11, 12]) {
      for (const e of [-3000, -100, 100, 700]) expect(share(e, level)).toBe(1);
      for (const e of [2700, 5000, 20_000]) expect(share(e, level)).toBe(0);
    }
  });

  it('agrees along the edges of tiles, whatever their level', () => {
    // A tile's corner is its child's, and the child's others lie even between them.
    let between = 0;
    for (let e = -500; e <= 3000; e += 250) {
      const parent = tileForDirection(spot(e, 0), 10);
      const check = (t: TileKey) => {
        if (t.level === 12) return;
        const own = reach.tile(t);
        childTiles(t).forEach((c) => {
          const kid = reach.tile(c);
          for (let k = 0; k < 4; k++) {
            const x = ((c.x & 1) + (k & 1)) / 2;
            const y = ((c.y & 1) + (k >> 1)) / 2;
            const f = [0, 1, 2, 3].map((q) => floodShare(own, q)) as [
              number,
              number,
              number,
              number,
            ];
            const even = (f[0] * (1 - x) + f[1] * x) * (1 - y) + (f[2] * (1 - x) + f[3] * x) * y;
            expect(floodShare(kid, k)).toBe(even);
            if (even > 0 && even < 1) between++;
          }
          check(c);
        });
      };
      check(parent);
    }
    expect(between).toBeGreaterThan(0);
  });

  it('asks for some of a view each frame, and reads as dry until it has asked', () => {
    let asked = 0;
    const slow = new FloodReach({ heightAt: () => (asked++, -1) }, R, 5);
    const tiles = Array.from({ length: 6 }, (_, k) => tileForDirection(spot(3000 * k, 0), 10));
    const wet = () => tiles.filter((t) => slow.tile(t) === reachAll).length;
    const reachAll = reach.tile(tileForDirection(spot(-5000, 0), 10));
    let frames = 0;
    do {
      slow.beginFrame();
      const before = asked;
      wet();
      expect(asked - before).toBeLessThanOrEqual(5);
    } while (slow.pending && ++frames < 20);
    expect(frames).toBeGreaterThan(1);
    expect(wet()).toBe(6);
  });
});
