import { beforeAll, describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection, directionToCubeFace } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { tileForDirection } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { Biome } from '../src/world/biomes';
import { computeDrainage } from '../src/world/drainage';
import {
  buildStampGates,
  GATE_NO_KETTLE,
  kindGate,
  LandformKind,
  stampLayout,
} from '../src/world/graph/landforms';
import { Rock } from '../src/world/lithology';
import { Province } from '../src/world/provinces';
import { extractRivers } from '../src/world/rivers';
import type { WaterPlanInput } from '../src/world/water/plan';
import { PoolKind, POOL_SITES, PR } from '../src/world/water/poolSites';
import { KETTLES } from '../src/world/water/pools';
import { WaterIndex } from '../src/world/water/waterIndex';

/**
 * A small planet with one continent on face 0: a volcanic arc on its western half, a glaciated
 * lowland on the eastern, hills and a plain.
 */
const n = 96;
const R = 150_000;
const seed = 7;

function world(): WaterPlanInput {
  const count = 6 * n * n;
  const height = new Float32Array(count).fill(-400);
  const biome = new Uint8Array(count).fill(Biome.Ocean);
  const lithology = new Uint8Array(count).fill(Rock.Granite);
  const province = new Uint8Array(count).fill(Province.None);
  const uplift = new Float32Array(count);
  for (let j = 8; j < n - 8; j++)
    for (let i = 8; i < n - 8; i++) {
      const c = j * n + i;
      const west = i < n / 2;
      // Hills in the arc, a plain in the lowland, both falling to the sea on all sides.
      const inland = Math.min(i - 8, n - 9 - i, j - 8, n - 9 - j);
      height[c] = 60 + 3 * inland + (west ? 55 : 6) * (1 + Math.sin(i * 0.9) * Math.cos(j * 0.7));
      biome[c] = west ? Biome.TemperateForest : Biome.Taiga;
      lithology[c] = west ? Rock.Basalt : Rock.Till;
      province[c] = west ? Province.VolcanicArc : Province.GlaciatedLowland;
      uplift[c] = west ? 800 : 0;
    }
  const drainage = computeDrainage(n, height, new Float32Array(count).fill(350), R);
  return {
    seed,
    n,
    radius: R,
    height,
    drainage,
    rivers: extractRivers(n, height, drainage.receiver, drainage.discharge),
    biome,
    treeline: new Float32Array(count).fill(2000),
    lithology,
    province,
    uplift,
  };
}

const input = world();
const dist = (a: readonly number[], b: readonly number[]) =>
  Math.acos(Math.min(1, a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!)) * R;
const cellAt = (p: readonly [number, number, number]) => {
  const q = directionToCubeFace(new Vec3d(...p));
  return (q.face * n + Math.floor(q.v * n)) * n + Math.floor(q.u * n);
};
const stamps = { ...input, lakeDepth: input.drainage.lakeDepth };
const make = (options: ConstructorParameters<typeof WaterIndex>[1] = {}) => {
  const index = new WaterIndex(input, options);
  const gates = buildStampGates({ ...stamps, iceSheetKettles: true });
  index.pools!.useStamps(stampLayout(seed, n, R), gates);
  return { index, pools: index.pools! };
};

describe('the kettles’ gate', () => {
  const old = buildStampGates(stamps);
  const gates = buildStampGates({ ...stamps, iceSheetKettles: true });

  it('differs from the stamps’ own only by the new flag', () => {
    let flagged = 0;
    for (let c = 0; c < old.length / 2; c++) {
      expect(gates[c * 2]).toBe(old[c * 2]);
      expect((gates[c * 2 + 1]! >>> 16) & 0xff & ~GATE_NO_KETTLE).toBe(
        (old[c * 2 + 1]! >>> 16) & 0xff,
      );
      if (((gates[c * 2 + 1]! >>> 16) & GATE_NO_KETTLE) !== 0) flagged++;
      expect(((old[c * 2 + 1]! >>> 16) & GATE_NO_KETTLE) !== 0).toBe(false);
    }
    expect(flagged).toBeGreaterThan(0);
  });

  it('is shut in a volcanic arc however cold, and open in the lowland an ice sheet left', () => {
    const at = (i: number, j: number) =>
      [gates[(j * n + i) * 2]!, gates[(j * n + i) * 2 + 1]!] as const;
    for (let j = 12; j < n - 12; j += 7) {
      for (const kind of [LandformKind.Kettle, LandformKind.Kame])
        expect(kindGate(kind, ...at(20, j))).toBe(0);
    }
    let open = 0;
    for (let j = 12; j < n - 12; j++) if (kindGate(LandformKind.Kettle, ...at(70, j)) > 0) open++;
    expect(open).toBeGreaterThan(0);
  });
});

describe('small waters', () => {
  let index: WaterIndex;
  let pools: NonNullable<WaterIndex['pools']>;
  beforeAll(() => {
    ({ index, pools } = make());
  }, 60_000);

  it('lists the same features for the same world', () => {
    const again = make().pools;
    expect(again.features).toEqual(pools.features);
    const k = tileForDirection(new Vec3d(...pools.features[0]!.point), 6);
    expect(again.block(k)).toEqual(pools.block(k));
  }, 60_000);

  it('keeps crater lakes and hot springs to volcanic ground, at their densities', () => {
    const craters = pools.features.filter((f) => f.kind === 'crater-lake');
    const springs = pools.features.filter((f) => f.kind === 'hot-spring');
    expect(craters.length).toBeGreaterThan(3);
    expect(springs.length).toBeGreaterThan(3);
    // At most a feature for its share of the ground; the synthetic arc has room for most of them.
    expect(craters.length).toBeLessThanOrEqual(
      Math.round(pools.volcanicKm2 / POOL_SITES.craterArea),
    );
    expect(springs.length).toBeLessThanOrEqual(
      Math.round(pools.volcanicKm2 / POOL_SITES.springArea),
    );
    for (const f of pools.features) {
      const c = cellAt(f.point);
      expect(input.province![c]).toBe(Province.VolcanicArc);
      expect(Number.isFinite(f.level)).toBe(true);
    }
    for (const f of craters) {
      expect(f.radius).toBeGreaterThanOrEqual(POOL_SITES.radius[0]);
      expect(f.radius).toBeLessThanOrEqual(POOL_SITES.radius[1]);
      expect(f.rim!).toBeGreaterThan(4);
    }
  });

  it('steps a hot-spring field’s pools down the slope with dry ground between them', () => {
    for (const f of pools.features) {
      if (!f.pools) continue;
      for (let i = 0; i < f.pools.length; i++)
        for (let j = 0; j < i; j++) {
          const [a, b] = [f.pools[j]!, f.pools[i]!];
          expect(a.level).toBeGreaterThanOrEqual(b.level);
          expect(dist(a.point, b.point) - a.radius - b.radius).toBeGreaterThan(60);
        }
    }
  });

  it('keeps clear of settlements and lets no stream run through a crater', () => {
    const f = pools.features.find((q) => q.kind === 'crater-lake')!;
    const moved = make({ settlements: [{ dir: f.point, radius: 300 }] }).pools;
    for (const q of moved.features) expect(dist(q.point, f.point)).toBeGreaterThan(1.6 * 300 + 350);
    for (const q of pools.features) {
      const p = new Vec3d(...q.point);
      const near = q.kind === 'crater-lake' ? q.radius : 60;
      expect(index.source.streams!.linksAt(p, near)).toEqual([]);
    }
  });

  it('draws kettles of a skewed size in glacial country only, none in another’s bank', () => {
    const radii: number[] = [];
    let forms = 0;
    for (let j = 14; j < n - 14; j += 4)
      for (let i = 12; i < n - 12; i += 4) {
        const d = cubeFaceUvToDirection(0 as CubeFace, (i + 0.5) / n, (j + 0.5) / n);
        const near = pools.near(d, 4500).filter((f) => f.kind === 'kettle');
        if (i < n / 2 - 5) expect(near).toEqual([]);
        near.forEach((a, k) => {
          radii.push(a.radius);
          for (const b of near.slice(0, k))
            expect(dist(a.point, b.point)).toBeGreaterThan(a.radius + b.radius + KETTLES.apart);
        });
        for (const r of pools.records(tileForDirection(d, 6)))
          if (r[PR.kind] === PoolKind.DryHollow || r[PR.kind] === PoolKind.Bog) forms++;
      }
    expect(radii.length).toBeGreaterThan(20);
    expect(forms).toBeGreaterThan(0);
    radii.sort((a, b) => a - b);
    const mean = radii.reduce((a, b) => a + b, 0) / radii.length;
    expect(radii[radii.length >> 1]!).toBeLessThan(mean);
    expect(radii[0]!).toBeGreaterThanOrEqual(KETTLES.radius[0]);
    expect(radii.at(-1)!).toBeLessThanOrEqual(KETTLES.radius[1]);
  });
});
