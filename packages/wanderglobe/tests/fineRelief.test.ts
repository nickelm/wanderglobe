/**
 * The fine relief's CPU function (world/fineRelief.ts, WP-2.145) on made-up data tiles: each
 * kind's shape, its gradient against differences, its calm ground, its fade by the vertices and
 * its smoothness.
 */
import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection, CubeFace } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { TILE_BORDER, TILE_STRIDE, TILE_TEXELS, tileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { detailKernelsAhead, detailKernelWgsl } from '../src/render/common/terrain/detailKernel';
import { Biome, TileCover } from '../src/world/biomes';
import {
  FINE_KINDS,
  FINE_SCALE_ONE,
  fineHeights,
  FineRelief,
  fineReliefWgsl,
  parseFineScales,
} from '../src/world/fineRelief';
import type { CalmSite, FineData, FineKind } from '../src/world/fineRelief';
import type { GpuContext } from '../src/world/gpu/gpuContext';
import type { Zones } from '../src/world/zones';
import { RockKind } from '../src/world/geology/rocks';
import type { GeologyRecord } from '../src/world/geology/record';
import { encodeStrata, NO_LAKE, STRATA_INTRUSION } from '../src/world/gpu/tileSynth';
import { dataGradient, dataHeight } from '../src/world/tileSurface';

const R = 500_000;
const KEY = tileKey(CubeFace.PosZ, 6, 40, 37);
/** Meters of a data sample (about). */
const SAMPLE = ((Math.PI / 2) * R) / (64 * TILE_TEXELS);

/** A record of one domain: 200 m of `rock` on a granite basement, level beds. */
function record(rock: number): GeologyRecord {
  return {
    domainCount: 1,
    domainColumn: Uint16Array.of(0),
    columnCount: 1,
    columnStart: Uint16Array.of(0),
    columnLength: Uint8Array.of(2),
    unitRock: Uint8Array.of(rock, RockKind.Granite),
    unitThickness: Float32Array.of(20_000, 1e9),
  } as unknown as GeologyRecord;
}

/** A plane rising `slope` along u from 800 m, all of one biome and rock code. */
function ground(o: {
  slope: number;
  biome: number;
  code?: number;
  glac?: number;
  forest?: number;
  cover?: number;
}): FineData {
  const n = TILE_STRIDE * TILE_STRIDE;
  const d: FineData = {
    key: KEY,
    height: new Float32Array(n),
    material: new Uint32Array(n),
    lake: new Float32Array(n).fill(NO_LAKE),
    strata: new Uint32Array(n),
  };
  for (let j = 0; j < TILE_STRIDE; j++)
    for (let i = 0; i < TILE_STRIDE; i++) {
      const k = j * TILE_STRIDE + i;
      const h = 800 + (i - TILE_BORDER - 128) * SAMPLE * o.slope * 0.1 + bump(i, o.slope);
      d.height[k] = h;
      d.material[k] =
        (o.biome |
          ((o.cover ?? 0) << 8) |
          ((o.glac ?? 0) << 21) |
          (Math.round((o.forest ?? 0) * 255) << 24)) >>>
        0;
      // Level beds whose top lies at 1000 m.
      d.strata![k] = encodeStrata(h - 1000, o.code ?? 0);
    }
  return d;
}
/** A long wave on the plane, so the ground reaches `slope` and stays between 100 m and 1500 m. */
const bump = (i: number, slope: number) => Math.sin(i / 16) * 16 * SAMPLE * slope * 0.9;

function world(rock: number, calm: CalmSite[] = [], wind: [number, number] = [5, 0]): FineRelief {
  const n = 4;
  return new FineRelief({
    radius: R,
    noise: new Noise3(rng(7, 'render-detail')),
    geology: record(rock),
    wind: {
      east: new Float32Array(6 * n * n).fill(wind[0]),
      north: new Float32Array(6 * n * n).fill(wind[1]),
      n,
    },
    calm,
  });
}

function reader(w: FineRelief, data: FineData, spacing = 3) {
  const s = w.sampler(data);
  const g = { x: 0, y: 0 };
  const out = { h: 0, du: 0, dv: 0 };
  const dir = new Vec3d();
  const at = (fx: number, fy: number) => {
    const u = (KEY.x + fx / TILE_TEXELS) / 64;
    const v = (KEY.y + fy / TILE_TEXELS) / 64;
    cubeFaceUvToDirection(KEY.face, u, v, dir);
    dataGradient(data, fx, fy, g);
    return s.at(fx, fy, dir, dataHeight(data, fx, fy), g.x, g.y, u, v, spacing, out);
  };
  return { at, kinds: s.kinds };
}

/** The band's RMS and the gradient's largest error against differences, over a patch. */
function patch(w: FineRelief, data: FineData, spacing = 3) {
  const { at, kinds } = reader(w, data, spacing);
  const e = 0.02 / SAMPLE;
  let sum = 0;
  let most = 0;
  let error = 0;
  let steep = 0;
  const weight = new Float64Array(FINE_KINDS.length);
  const N = 40;
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const fx = 104 + i * 0.37;
      const fy = 90 + j * 0.41;
      const p = { ...at(fx, fy) };
      for (let k = 0; k < weight.length; k++) weight[k]! += kinds[k]! / (N * N);
      sum += p.h * p.h;
      most = Math.max(most, Math.abs(p.h));
      steep = Math.max(steep, Math.hypot(p.du, p.dv));
      // The tangents' lengths per sample differ from SAMPLE by the cube's warp: take them exactly.
      const m = metersPerSample(fx, fy);
      const du = (at(fx + e, fy).h - at(fx - e, fy).h) / (2 * e * m[0]);
      const dv = (at(fx, fy + e).h - at(fx, fy - e).h) / (2 * e * m[1]);
      error = Math.max(error, Math.abs(du - p.du), Math.abs(dv - p.dv));
    }
  return { rms: Math.sqrt(sum / (N * N)), most, error, steep, weight };
}
function metersPerSample(fx: number, fy: number): [number, number] {
  const at = (x: number, y: number) =>
    cubeFaceUvToDirection(
      KEY.face,
      (KEY.x + x / TILE_TEXELS) / 64,
      (KEY.y + y / TILE_TEXELS) / 64,
      new Vec3d(),
    );
  return [
    at(fx + 0.5, fy).distanceTo(at(fx - 0.5, fy)) * R,
    at(fx, fy + 0.5).distanceTo(at(fx, fy - 0.5)) * R,
  ];
}

const CASES: { kind: FineKind; rock: number; ground: Parameters<typeof ground>[0] }[] = [
  {
    kind: 'bedded rock',
    rock: RockKind.Sandstone,
    ground: { slope: 0.7, biome: Biome.RockyDesert, code: 1 },
  },
  {
    kind: 'massive rock',
    rock: RockKind.Granite,
    ground: { slope: 0.7, biome: Biome.RockyDesert, code: STRATA_INTRUSION + RockKind.Granite },
  },
  {
    kind: 'moraine',
    rock: RockKind.Gneiss,
    ground: { slope: 0.05, biome: Biome.TemperateGrassland, code: 1, glac: 7 },
  },
  { kind: 'moor', rock: RockKind.Gneiss, ground: { slope: 0.05, biome: Biome.Moorland, code: 1 } },
  {
    kind: 'limestone',
    rock: RockKind.Limestone,
    ground: { slope: 0.05, biome: Biome.TemperateGrassland, code: 1 },
  },
  {
    kind: 'sand',
    rock: RockKind.Sandstone,
    ground: { slope: 0.05, biome: Biome.HotDesert, code: 1 },
  },
  {
    kind: 'terracettes',
    rock: RockKind.Gneiss,
    ground: { slope: 0.4, biome: Biome.TemperateGrassland, code: 1 },
  },
];

describe('the fine relief', () => {
  it('tells the unit of a wall a fan’s rubble comes from', () => {
    const w = world(RockKind.Sandstone);
    // One column of 20 km over the basement; a code past the domains, an intrusion and none.
    expect(w.rockOf(encodeStrata(-200, 1))).toBe(1);
    expect(w.rockOf(encodeStrata(30, 1))).toBe(1);
    expect(w.rockOf(encodeStrata(-20_100, 1))).toBe(1 | (1 << 16));
    expect(w.rockOf(encodeStrata(-200, 700))).toBe(700);
    expect(w.rockOf(encodeStrata(-200, STRATA_INTRUSION + 3))).toBe(STRATA_INTRUSION + 3);
    expect(w.rockOf(0)).toBe(0);
  });

  it.each(CASES)('shapes $kind smoothly, with its gradient in closed form', (c) => {
    const r = patch(world(c.rock), ground(c.ground));
    const k = FINE_KINDS.indexOf(c.kind);
    expect(r.weight[k]!, 'the kind is there').toBeGreaterThan(0.25);
    expect(r.rms).toBeGreaterThan(0.08);
    // Rounded: decimeters to meters, never a spike.
    expect(r.most).toBeLessThan(5);
    expect(r.steep).toBeLessThan(1.6);
    // The closed form leaves out the kinds' own change, h · ∇w, and a weight w turns over a third
    // of a 48 m sample at the soonest.
    expect(r.error).toBeLessThan(0.05 + r.most / 16);
  });

  it('steps only bedded rock, and lays sand across the wind', () => {
    const g = { slope: 0.7, biome: Biome.RockyDesert, code: 1 };
    const bedded = patch(world(RockKind.Sandstone), ground(g));
    const granite = patch(world(RockKind.Granite), ground(g));
    expect(bedded.weight[0]!).toBeGreaterThan(0.3);
    expect(granite.weight[0]!).toBe(0);
    // Sand: the rise along the wind (east, about u here) is larger than across it.
    for (const [wind, along] of [
      [[6, 0], 0],
      [[0, 6], 1],
    ] as const) {
      const { at } = reader(
        world(RockKind.Sandstone, [], [wind[0], wind[1]]),
        ground({ slope: 0.02, biome: Biome.HotDesert, code: 1 }),
      );
      const s = [0, 0];
      for (let k = 0; k < 900; k++) {
        const p = at(100 + (k % 30) * 0.4, 100 + Math.floor(k / 30) * 0.4);
        s[0]! += p.du * p.du;
        s[1]! += p.dv * p.dv;
      }
      expect(s[along]!).toBeGreaterThan(1.5 * s[1 - along]!);
    }
  });

  it('keeps calm ground calm', () => {
    const w = world(RockKind.Gneiss);
    const open = patch(w, ground({ slope: 0.1, biome: Biome.TemperateGrassland, code: 1 }));
    const river = patch(
      w,
      ground({ slope: 0.1, biome: Biome.TemperateGrassland, code: 1, cover: 60 }),
    );
    const marsh = patch(w, ground({ slope: 0.1, biome: TileCover.Marsh, code: 1 }));
    expect(open.rms).toBeGreaterThan(0.05);
    expect(river.most).toBe(0);
    expect(marsh.most).toBeLessThan(0.1);
    // A settlement at the patch's middle: nothing within its built-up ground, a little in its fields.
    const dir = cubeFaceUvToDirection(KEY.face, (KEY.x + 111 / 256) / 64, (KEY.y + 98 / 256) / 64);
    const site = (inner: number, field: number) => ({
      dir,
      inner,
      outer: inner + 100,
      fieldInner: field,
      fieldOuter: field + 1,
    });
    const g = ground({ slope: 0.1, biome: Biome.TemperateGrassland, code: 1, glac: 7 });
    expect(patch(world(RockKind.Gneiss, [site(2000, 0)]), g).most).toBe(0);
    const fields = patch(world(RockKind.Gneiss, [site(-200, 3000)]), g);
    expect(fields.most).toBeGreaterThan(0);
    expect(fields.rms).toBeLessThan(0.2 * patch(w, g).rms);
  });

  it('rolls under trees, beside a village as anywhere (WP-2.158)', () => {
    const at = { slope: 0.05, biome: Biome.TemperateForest, code: 1 };
    const w = world(RockKind.Gneiss);
    const open = patch(w, ground(at));
    const wood = patch(w, ground({ ...at, forest: 0.8 }));
    const k = FINE_KINDS.indexOf('woods');
    expect(open.weight[k]!).toBe(0);
    expect(wood.weight[k]!).toBeGreaterThan(0.9);
    expect(open.rms).toBeLessThan(0.2);
    // Most of a meter up and down on average, never so steep that a body slides.
    expect(wood.rms).toBeGreaterThan(0.6);
    expect(wood.most).toBeLessThan(4.5);
    expect(wood.steep).toBeLessThan(0.75);
    expect(wood.error).toBeLessThan(0.05 + wood.most / 16);
    // In a village's fields the open ground lies level and the wood does not.
    const dir = cubeFaceUvToDirection(KEY.face, (KEY.x + 111 / 256) / 64, (KEY.y + 98 / 256) / 64);
    const village = world(RockKind.Gneiss, [
      { dir, inner: -200, outer: -100, fieldInner: 3000, fieldOuter: 3001 },
    ]);
    expect(patch(village, ground(at)).rms).toBeLessThan(0.03);
    expect(patch(village, ground({ ...at, forest: 0.8 })).rms).toBeCloseTo(wood.rms, 6);
  });

  it('scales as a whole and by kind, and by 1 not at all (D-895)', () => {
    const w = world(RockKind.Limestone);
    const g = ground({ slope: 0.05, biome: Biome.TemperateGrassland, code: 1 });
    const { at } = reader(w, g);
    const line = () => Array.from({ length: 60 }, (_, i) => at(100 + i * 0.31, 90 + i * 0.17).h);
    const text = () => fineReliefWgsl(0, w.domainCount, w.heights);
    const one = line();
    const wgsl = text();
    expect(wgsl).toBe(fineReliefWgsl(0, w.domainCount));
    expect(w.setScales(FINE_SCALE_ONE)).toBe(false);
    expect(w.version).toBe(0);

    expect(w.setScales({ all: 2 })).toBe(true);
    expect(w.version).toBe(1);
    line().forEach((h, i) => expect(h).toBeCloseTo(2 * one[i]!, 9));
    expect(text()).not.toBe(wgsl);

    // Limestone is its pits and clints over the soil's swell: the two scale apart and add up.
    w.setScales({ all: 1, soil: 0 });
    const pits = line();
    w.setScales({ soil: 1, limestone: 0 });
    const soil = line();
    w.setScales({ limestone: 1.5 });
    line().forEach((h, i) => expect(h).toBeCloseTo(1.5 * pits[i]! + soil[i]!, 9));
    // Another ground's scale is nothing to it, and back at 1 it is what it was.
    w.setScales({ limestone: 1, moor: 3 });
    expect(line()).toEqual(one);
    w.setScales({ moor: 1 });
    expect(text()).toBe(wgsl);
    w.setScales({ all: 9 });
    expect(w.scales.all).toBe(3);
  });

  it('reads the scales switch', () => {
    expect(parseFineScales(null)).toEqual({ scales: {}, unknown: [] });
    expect(parseFineScales('1.5').scales).toEqual({ all: 1.5 });
    expect(parseFineScales('limestone:2, scree:7,all:0')).toEqual({
      scales: { limestone: 2, scree: 3, all: 0 },
      unknown: [],
    });
    expect(parseFineScales('gravel:2,moor:,x').unknown).toEqual(['gravel:2', 'moor:', 'x']);
  });

  it('draws only what the vertices carry', () => {
    const w = world(RockKind.Gneiss);
    const g = ground({ slope: 0.05, biome: Biome.Moorland, code: 1, glac: 7 });
    const rms = [3, 6, 12, 24].map((s) => patch(w, g, s).rms);
    expect(rms[0]!).toBeGreaterThan(rms[1]!);
    expect(rms[1]!).toBeGreaterThan(rms[2]!);
    expect(rms[2]!).toBeGreaterThan(0);
    expect(rms[3]!).toBe(0);
  });
});

describe('the detail kernel compiled ahead of its world', () => {
  it('has the text its world asks for, whatever the world', async () => {
    const shape = { radius: R, reliefScale: 0.7, probes: [], wgsl: 'current' as const };
    const n = 8;
    /** A world with so many zones and domains, which move the tables' starts. */
    const text = (zones: number, w: FineRelief) =>
      detailKernelWgsl({
        ...shape,
        detail: new Noise3(rng(zones, 'render-detail')),
        octaves: () => 3,
        zones: {
          n,
          zones: {
            zone: Uint16Array.from({ length: 6 * n * n }, (_, c) => c % zones),
            edge: new Uint8Array(6 * n * n),
            records: [],
          } as unknown as Zones,
        },
        geology: {
          ...record(RockKind.Sandstone),
          domainAnchor: new Float32Array(3),
          domainDip: new Float32Array(3),
          domainFoldAxis: new Float32Array(3),
          domainFoldAmp: new Float32Array(1),
          domainFoldWave: new Float32Array(1),
          domainFoldPhase: new Float32Array(1),
        } as unknown as GeologyRecord,
        fineRelief: w,
      });
    const small = text(3, world(RockKind.Sandstone));
    const asked: string[] = [];
    const gpu = { kernelSoon: async (code: string) => asked.push(code) } as unknown as GpuContext;
    const heights = fineHeights(FINE_SCALE_ONE);
    for (const make of detailKernelsAhead(gpu, shape, {
      zones: n,
      bed: true,
      fine: heights,
      forms: false,
    }))
      await make();
    expect(asked).toEqual([small.main, small.edge]);
    expect(text(40, world(RockKind.Granite)).main).toBe(small.main);
  });
});
