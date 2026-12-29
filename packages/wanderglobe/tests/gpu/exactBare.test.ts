/**
 * The ground before any water, which the rivers are planned on (`TileSynthesizer.bare`): its own
 * kernel leaves out of the drawing kernel's text what no bare height hangs on, so that both give
 * one ground bit for bit; and its exact form gives every GPU the fingerprints below (D-1010), in
 * the hardware's arithmetic and in integers. The constants stand for Mesa's software GPU and
 * SwiftShader. They move with the generator, as those of `exactGlobal.test.ts` do.
 *
 * SwiftShader takes over 8 GB to compile the drawing kernel, so what compares with it runs elsewhere.
 */
import { afterAll, describe, expect, it } from 'vitest';
import {
  tileForDirection,
  tileKey,
  tileKeyString,
  tileSampleDirection,
  tileSampleIndex,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../../src/core/tiles';
import type { TileKey } from '../../src/core/tiles';
import { Vec3d } from '../../src/core/vec3d';
import { Biome } from '../../src/world/biomes';
import { finishWorld } from '../../src/world/finishWorld';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { prepareExact } from '../../src/world/gpu/exact/exactKernel';
import type { ExactMode } from '../../src/world/gpu/exact/exactLib';
import { TILE_PART } from '../../src/world/gpu/tilePart';
import { SHORE_HOLD, shoreHeld, TileSynthesizer } from '../../src/world/gpu/tileSynth';
import type { TILE_SYNTH_TUNING, TileSettlement, TileWonder } from '../../src/world/gpu/tileSynth';
import { WonderKind } from '../../src/world/graph/graph';
import { isLayered } from '../../src/world/lithology';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { generateWorld } from '../../src/world/pipeline';
import { RiverIndex } from '../../src/world/riverIndex';
import { cellCenterDirection } from '../../src/world/rivers';
import { splineMapSampler } from '../../src/world/water/ground';
import { fingerprintOf } from '../../src/world/water/fingerprint';
import { testGpu } from './device';

const FINGERPRINTS = { 3: '145181d70b40a18a', 6: 'acd66877c4c4f9a0', shores: '5c0909a6fe07cc82' };

const gpu = await testGpu();
const own: ExactMode = gpu ? await prepareExact(gpu) : 'guarded';
const swift = /swiftshader/i.test(gpu?.device.adapterInfo.description ?? '');

describe.skipIf(!gpu)('the bare ground (GPU)', async () => {
  const params = { ...DEFAULT_PLANET_PARAMS, seed: 1983, erosionStrength: 0.05 };
  const N = 128;
  const world = generateWorld(params, { resolution: 64 });
  const g = gpu
    ? await buildGlobalWorld(gpu, params, world, {
        n: N,
        finish: async (input) => finishWorld(input),
      })
    : null;

  /** The nth cell, in a scattered order, that `ok` takes. */
  const cell = (ok: (c: number) => boolean, nth = 0): number => {
    for (let k = 0, c = 1; k < g!.height.length; k++, c = (c + 48_271) % g!.height.length) {
      const inner = c % N > 0 && c % N < N - 1;
      if (inner && ok(c) && nth-- === 0) return c;
    }
    return -1;
  };
  const land = (c: number) => g!.height[c]! > 0;
  const kinds: Record<string, (c: number) => boolean> = g
    ? {
        coast: (c) => land(c) !== land(c + 1),
        'low coast': (c) => land(c) !== land(c + 1) && Math.abs(g.height[c]!) < 40,
        sea: (c) => g.height[c]! < -200,
        shallows: (c) => g.height[c]! < 0 && g.height[c]! > -30,
        plain: (c) => land(c) && g.height[c]! < 100,
        mountain: (c) => g.height[c]! > 2500,
        ice: (c) => land(c) && g.finish.biome[c] === Biome.IceSheet,
        'layered rock': (c) => land(c) && isLayered(g.finish.lithology![c]!),
        lake: (c) => g.finish.drainage.lakeDepth[c]! > 0,
        'closed basin': (c) => (g.finish.drainage.basinCell?.[c] ?? 0) > 0,
      }
    : {};
  const at = (c: number) => cellCenterDirection(N, c, new Vec3d());
  const wonders: TileWonder[] = g
    ? Object.values(WonderKind).map((kind) => {
        const wet = kind === WonderKind.BlueHole || kind === WonderKind.KarstBay;
        const c = cell(wet ? kinds.shallows! : (q) => land(q) && g.height[q]! < 900, 5 + kind);
        const d = at(c);
        return { kind, dir: [d.x, d.y, d.z], base: g.height[c]! };
      })
    : [];
  const settlements: TileSettlement[] = g
    ? [
        ...[3, 40, 90].map((nth) => {
          const d = at(cell(kinds.plain!, nth));
          return { dir: [d.x, d.y, d.z] as const, radius: 900 };
        }),
        // On the shore: two towns and two hamlets, which come last.
        ...[4, 11, 17, 23].map((nth, i) => {
          const d = at(cell(kinds['low coast']!, nth));
          const dir = [d.x, d.y, d.z] as const;
          return i < 2 ? { dir, radius: 900 } : { dir, radius: 85, hamlet: true as const };
        }),
      ]
    : [];
  const shores = settlements.slice(3);

  const make = (
    tuning?: Partial<typeof TILE_SYNTH_TUNING>,
    rock = true,
    settled: readonly TileSettlement[] = settlements,
  ) =>
    new TileSynthesizer(g!.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: params.radius,
      biome: g!.finish.biome,
      lakeDepth: g!.finish.drainage.lakeDepth,
      height: g!.height,
      forest: g!.finish.forest,
      treeline: g!.finish.treeline,
      valleyFloor: g!.finish.display.valleyFloor,
      lithology: g!.finish.lithology,
      geology: rock ? g!.geology : undefined,
      province: g!.finish.province,
      basinCell: g!.finish.drainage.basinCell,
      basinLevel: g!.finish.drainage.basinLevel,
      index: new RiverIndex(g!.finish.rivers, { height: g!.height, radius: params.radius }),
      water: 'planned',
      wonders,
      settlements: settled,
      tuning,
    });
  const synth = g ? make() : null;
  // Without the settlements of the shore, whose tiles have a fingerprint of their own.
  const inland = g ? make(undefined, true, settlements.slice(0, 3)) : null;

  /** The tiles of a level round every kind of ground, the wonders and the settlements. */
  const tiles = (level: number): TileKey[] => {
    const dirs = [
      ...Object.values(kinds).flatMap((ok) => [at(cell(ok)), at(cell(ok, 7))]),
      ...[...wonders, ...settlements].map((w) => new Vec3d(...w.dir)),
    ];
    const keys = dirs.map((d) => tileForDirection(d, level));
    return [...new Map(keys.map((k) => [tileKeyString(k), k])).values()];
  };

  /** How many samples of the bare kernel differ from the drawing kernel's, and by how much. */
  const against = async (s: TileSynthesizer, keys: readonly TileKey[], exact: boolean) => {
    let differ = 0;
    let most = 0;
    for (let i = 0; i < keys.length; i += 8) {
      const some = keys.slice(i, i + 8);
      const bare = await s.bare(some, !exact);
      const drawn = await s.dry(some, exact);
      bare.forEach(({ key, height }, k) => {
        expect(key).toEqual(some[k]);
        height.forEach((h, q) => {
          const off = Math.abs(h - drawn[k]!.height[q]!);
          if (off === 0) return;
          differ++;
          most = Math.max(most, off);
        });
      });
    }
    return { differ, most, share: differ / (keys.length * TILE_STRIDE * TILE_STRIDE) };
  };

  afterAll(async () => {
    if (gpu) await prepareExact(gpu, own);
  });

  it('has every kind of ground to stand on', () => {
    for (const [name, ok] of Object.entries(kinds)) expect(cell(ok), name).toBeGreaterThan(0);
  });

  // In exact arithmetic, where a compiler has no say in the last bits.
  it.skipIf(swift)(
    "is the drawing kernel's ground without water, bit for bit",
    async () => {
      for (const level of [3, 6])
        expect((await against(synth!, tiles(level), true)).differ, `level ${level}`).toBe(0);
    },
    600_000,
  );

  it.skipIf(swift)(
    'is so with the hill country, the stamps or the layered rock off',
    async () => {
      const keys = [...tiles(3).slice(0, 6), ...tiles(6).slice(0, 6)];
      for (const s of [
        make({ hillRelief: 0, layeredRemap: 0 }),
        make({ landformStamps: 0 }),
        make({ microRelief: 0 }, false),
      ])
        expect((await against(s, keys, true)).differ).toBe(0);
    },
    600_000,
  );

  // The compiler orders the two texts' sums its own way: here and there a last place apart.
  it.skipIf(swift)(
    'is so to the last place in the arithmetic of the GPU',
    async () => {
      for (const level of [3, 6]) {
        const { most, share } = await against(synth!, tiles(level), false);
        expect(most, `level ${level}`).toBeLessThan(0.002);
        expect(share, `level ${level}`).toBeLessThan(0.02);
      }
    },
    300_000,
  );

  it.skipIf(swift)(
    'gives the height over the water that is drawn, bit for bit',
    async () => {
      const high = 0.75;
      const keys = tiles(6);
      let wet = 0;
      let lakes = 0;
      let differ = 0;
      for (let i = 0; i < keys.length; i += 8) {
        const some = keys.slice(i, i + 8);
        const drawn = await synth!.dry(some, true);
        (await synth!.freeboard(some, high)).forEach(({ height }, k) => {
          const { height: h, lake } = drawn[k]!;
          height.forEach((z, q) => {
            if (z <= 0) wet++;
            if (z <= 0 && h[q]! > high) lakes++;
            const over = Math.min(Math.fround(h[q]! - high), Math.fround(h[q]! - lake[q]!));
            if (z !== over) differ++;
          });
        });
      }
      expect(differ).toBe(0);
      expect(wet).toBeGreaterThan(1000);
      expect(lakes).toBeGreaterThan(100);
    },
    600_000,
  );

  it("gives a tile's part as the tile has it, bit for bit", async () => {
    const some = tiles(6).slice(0, 12);
    const whole = await synth!.freeboard(some, 0.75);
    const { deeper, texels, samples } = TILE_PART;
    const per = 1 << deeper;
    const parts = some.flatMap((k, i) =>
      [0, i % per, per - 1].map((x) =>
        tileKey(k.face, 6 + deeper, k.x * per + x, k.y * per + ((3 * x + i) % per)),
      ),
    );
    let differ = 0;
    const got = await synth!.freeboardParts(parts, 6, 0.75);
    const bare = await synth!.bareParts(parts, 6);
    const ground = await synth!.bare(some);
    got.forEach(({ key, height }, i) => {
      expect(key).toEqual(parts[i]);
      expect(height).toHaveLength(samples * samples);
      const tile = whole[Math.floor(i / 3)]!.height;
      const [x, y] = [(key.x % per) * texels, (key.y % per) * texels];
      const under = ground[Math.floor(i / 3)]!.height;
      height.forEach((h, q) => {
        const at = tileSampleIndex(x + (q % samples), y + Math.floor(q / samples));
        if (h !== tile[at] || bare[i]!.height[q] !== under[at]) differ++;
      });
    });
    expect(differ).toBe(0);
  }, 600_000);

  it("holds a settlement's shore over high water, and builds no wall at its edge", async () => {
    // The same settlements with their folds, whose shores are not held.
    const wild = make(undefined, true);
    (wild as unknown as { shoreHeights: Float32Array }).shoreHeights.fill(0);
    const globalAt = splineMapSampler(g!.height, N);
    let raised = 0;
    for (const [k, s] of shores.entries()) {
      const id = 3 + k;
      const c = new Vec3d(...s.dir);
      const key = tileForDirection(c, 6);
      const [held] = await synth!.bare([key]);
      const [was] = await wild.bare([key]);
      const least = synth!.highWater(id);
      let land = 0;
      let dry = 0;
      let rise = 0;
      for (let j = 0; j < TILE_TEXELS; j++)
        for (let i = 0; i < TILE_TEXELS; i++) {
          const d = tileSampleDirection(key, i, j);
          const far = d.distanceTo(c) * params.radius;
          const q = tileSampleIndex(i, j);
          const h = held!.height[q]!;
          if (far > shoreHeld(s.radius) + SHORE_HOLD.fade + 10) {
            // Past the hold the coast is its own.
            if (
              settlements.every(
                (o) =>
                  new Vec3d(...o.dir).distanceTo(d) * params.radius >
                  shoreHeld(o.radius) + SHORE_HOLD.fade + 10,
              )
            )
              expect(h).toBe(was!.height[q]);
            continue;
          }
          raised = Math.max(raised, h - was!.height[q]!);
          rise = Math.max(rise, h - held!.height[tileSampleIndex(i + 1, j)]!);
          if (far > shoreHeld(s.radius)) continue;
          // The land of the global grid, off its shoreline.
          if (globalAt(d) < 3) continue;
          land++;
          if (h > least) dry++;
        }
      if (land > 0) expect(dry / land, `settlement ${id}`).toBe(1);
      expect(rise, `settlement ${id}`).toBeLessThan(60);
    }
    expect(raised).toBeGreaterThan(1);
  }, 300_000);

  it('leaves out what the tiles of a level cannot draw', () => {
    const wide = synth!.bareWgsl(3);
    const fine = synth!.bareWgsl(6);
    expect(wide).not.toContain('microHollows(d,');
    expect(fine).toContain('microHollows(d,');
    for (const text of [wide, fine]) expect(text).not.toContain('carveRivers');
  });

  it('names nothing of its world, so that the next one finds it compiled', () => {
    const other = new TileSynthesizer(g!.grid, {
      seed: 4,
      reliefScale: params.reliefScale,
      radius: params.radius,
      biome: g!.finish.biome,
      lakeDepth: g!.finish.drainage.lakeDepth,
      height: g!.height,
      forest: g!.finish.forest,
      treeline: g!.finish.treeline,
      valleyFloor: g!.finish.display.valleyFloor,
      lithology: g!.finish.lithology,
      geology: g!.geology,
      province: g!.finish.province,
      basinCell: g!.finish.drainage.basinCell,
      basinLevel: g!.finish.drainage.basinLevel,
      index: new RiverIndex(g!.finish.rivers, { height: g!.height, radius: params.radius }),
      water: 'planned',
      wonders: wonders.slice(0, 2),
      settlements: [],
    });
    for (const level of [3, 6]) expect(other.bareWgsl(level)).toBe(synth!.bareWgsl(level));
    expect(other.own).not.toBe(synth!.own);
  });

  it('gives a batch the heights of its tiles one by one, whatever their levels', async () => {
    const keys = [tiles(3)[0]!, tiles(6)[1]!, tiles(3)[2]!, tiles(6)[3]!];
    const all = await synth!.bare(keys, true);
    for (const [i, key] of keys.entries()) {
      const [one] = await synth!.bare([key], true);
      expect(all[i]!.key).toEqual(key);
      expect(fingerprintOf(all[i]!.height)).toBe(fingerprintOf(one!.height));
    }
  }, 300_000);

  /** The tiles' heights in one array. */
  const heights = async (s: TileSynthesizer, keys: readonly TileKey[], inexact = false) => {
    const size = TILE_STRIDE * TILE_STRIDE;
    const out = new Float32Array(keys.length * size);
    for (let i = 0; i < keys.length; i += 4)
      (await s.bare(keys.slice(i, i + 4), inexact)).forEach((t, k) =>
        out.set(t.height, (i + k) * size),
      );
    return out;
  };

  it('has the fingerprints of every GPU in its exact form', async () => {
    const prints: Record<string, string> = {};
    for (const [name, s, keys] of [
      ['3', inland!, tiles(3).slice(0, 24)],
      ['6', inland!, tiles(6).slice(0, 24)],
      ['shores', synth!, shores.map((t) => tileForDirection(new Vec3d(...t.dir), 6))],
    ] as const) {
      const exact = await heights(s, keys);
      prints[name] = fingerprintOf(exact);
      // The ground of the plain kernel, but for its rounding.
      const plain = await heights(s, keys, true);
      const offs = exact.map((h, q) => Math.abs(h - plain[q]!)).sort();
      expect(offs[Math.floor(0.9 * offs.length)], name).toBeLessThan(2);
    }
    expect(prints).toEqual(FINGERPRINTS);
  }, 600_000);

  it('has them in integers too', async () => {
    const guarded = fingerprintOf(await heights(synth!, tiles(3).slice(0, 4)));
    await prepareExact(gpu!, 'integer');
    const integer = fingerprintOf(await heights(synth!, tiles(3).slice(0, 4)));
    await prepareExact(gpu!, own);
    expect(integer).toBe(guarded);
  }, 600_000);
});
