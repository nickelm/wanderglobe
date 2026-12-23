/**
 * The fine relief by kind of ground (WP-2.145, D-869): the detail kernel's band against its CPU
 * twin within a centimeter at levels 10 to 12, in both edit walks, over every kind the test world
 * has; the band in the normals; the tiles' shared edges; and the ground without it unchanged.
 */
import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../../src/core/coords';
import type { CubeFace } from '../../src/core/coords';
import { Noise3 } from '../../src/core/noise';
import { rng } from '../../src/core/rng';
import { tileForDirection } from '../../src/core/tiles';
import type { TileKey } from '../../src/core/tiles';
import { Vec3d } from '../../src/core/vec3d';
import {
  CUT_VERTEX_WORDS,
  CUT_VERTICES,
  packCutVertices,
  SLOT_BYTES,
  unpackCutNormals,
  unpackCutGround,
  unpackCutVertex,
  unpackSlopeGap,
} from '../../src/render/common/terrain/cutGrid';
import { detailKernelWgsl, TileDetailKernel } from '../../src/render/common/terrain/detailKernel';
import type { DetailOptions } from '../../src/render/common/terrain/detailKernel';
import {
  buildTileMesh,
  dataTileFor,
  renderDetailOctaves,
} from '../../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../../src/render/common/terrain/tileMesh';
import { Biome } from '../../src/world/biomes';
import { globalMapSampler, offsetPoint, TerrainEdits } from '../../src/world/edits';
import { fineReliefOf } from '../../src/world/fineRelief';
import type { FineScales } from '../../src/world/fineRelief';
import { finishWorld } from '../../src/world/finishWorld';
import { bedSlopeTable } from '../../src/world/geology/layeredRock';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { TilePagePool, TileSamplePool } from '../../src/world/gpu/tilePages';
import { TileSynthesizer } from '../../src/world/gpu/tileSynth';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { generateWorld } from '../../src/world/pipeline';
import { RiverIndex } from '../../src/world/riverIndex';
import { testGpu } from './device';

const gpu = await testGpu();

describe.skipIf(!gpu)('the fine relief on the GPU and the CPU (GPU)', async () => {
  const params = { ...DEFAULT_PLANET_PARAMS, erosionStrength: 0.3 };
  const R = params.radius;
  const detail = new Noise3(rng(params.seed, 'render-detail'));
  const w = gpu ? await setup() : null;

  async function setup() {
    const world = generateWorld(params, { resolution: 64 });
    const g = await buildGlobalWorld(gpu!, params, world, {
      n: 256,
      finish: async (input) => finishWorld(input),
    });
    const synth = new TileSynthesizer(g.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome: g.finish.biome,
      lakeDepth: g.finish.drainage.lakeDepth,
      height: g.height,
      forest: g.finish.forest,
      treeline: g.finish.treeline,
      lithology: g.finish.lithology,
      geology: g.geology,
      province: g.finish.province,
      basinCell: g.finish.drainage.basinCell,
      basinLevel: g.finish.drainage.basinLevel,
      index: new RiverIndex(g.finish.rivers, {
        height: g.height,
        radius: R,
        lakeDepth: g.finish.drainage.lakeDepth,
      }),
    });
    return {
      world,
      g,
      synth,
      pages: new TilePagePool(gpu!, 1, R),
      pool: new TileSamplePool(gpu!, 1),
    };
  }

  const cellDir = (c: number, n: number) =>
    cubeFaceUvToDirection(
      Math.floor(c / (n * n)) as CubeFace,
      ((c % n) + 0.5) / n,
      ((Math.floor(c / n) % n) + 0.5) / n,
    );
  /** Per wanted biome the dry cell of the steepest ground, and one of the gentlest. */
  function spots(): Vec3d[] {
    const { g } = w!;
    const n = g.n;
    const out: Vec3d[] = [];
    for (const b of [
      Biome.Alpine,
      Biome.Tundra,
      Biome.Moorland,
      Biome.HotDesert,
      Biome.RockyDesert,
      Biome.TemperateGrassland,
      Biome.IceSheet,
    ]) {
      let steep = -1;
      let most = -1;
      for (let c = 0; c < g.height.length; c++) {
        if (g.finish.biome[c] !== b || g.height[c]! < 20) continue;
        const i = c % n;
        const j = Math.floor(c / n) % n;
        if (i < 2 || j < 2 || i > n - 3 || j > n - 3) continue;
        const s = Math.hypot(
          g.height[c + 1]! - g.height[c - 1]!,
          g.height[c + n]! - g.height[c - n]!,
        );
        if (s > most) {
          most = s;
          steep = c;
        }
      }
      if (steep >= 0) out.push(cellDir(steep, n));
    }
    return out;
  }

  async function both(
    t: TileKey,
    edits: TerrainEdits | null,
    town: Vec3d,
    scales: Partial<FineScales> = {},
  ) {
    const { world, g, synth, pages, pool } = w!;
    const key = dataTileFor(t);
    const [r] = await synth.synthesize([{ key, page: null, cpu: true, samples: 0 }], null, pool);
    const data = r!.data!;
    const fine = fineReliefOf({
      seed: params.seed,
      radius: R,
      geology: g.geology,
      maps: world.maps,
      mapsN: world.info.resolution,
      // A hamlet of 60 people whose built-up ground and fields end inside the tiles round it.
      settlements: {
        points: Float64Array.from([town.x, town.y, town.z]),
        population: Float32Array.of(60),
      },
    });
    fine.setScales(scales);
    const opts: MeshOptions = {
      radius: R,
      reliefScale: params.reliefScale,
      mode: 'biome',
      detail,
      lakeShore: true,
      edits,
      bedSlopes: g.geology ? { table: bedSlopeTable(g.geology), radius: R } : null,
    };
    const without = buildTileMesh(t, { data, parentData: null }, opts);
    const mesh = buildTileMesh(t, { data, parentData: null }, { ...opts, fineRelief: fine });
    const run = async (wgsl: 'current' | 'flat') => {
      const o: DetailOptions = {
        radius: R,
        reliefScale: params.reliefScale,
        detail,
        edits,
        fineRelief: fine,
        anchorGround: globalMapSampler(g.height, g.n),
        octaves: (level) => renderDetailOctaves(level, R).length,
        geology: g.geology,
        wgsl,
      };
      const kernel = new TileDetailKernel(gpu!, pool, pages, o);
      const out = gpu!.storage(SLOT_BYTES, 'test.fine');
      await kernel.build(t, { dataKey: key, dataSlot: 0, parentPage: null, data }, out, 0);
      const words = new Uint32Array(await gpu!.read(out));
      out.destroy();
      kernel.dispose();
      return words;
    };
    return {
      cpu: packCutVertices(mesh),
      current: await run('current'),
      flat: await run('flat'),
      mesh,
      without,
      data,
      fine,
    };
  }

  /** The hollows compared, the most two differ and the largest; the same of the fans' share. */
  let gaps = 0;
  const hollows = { apart: 0, most: 0 };
  const shares = { apart: 0, most: 0 };

  /** The most the two differ: heights (m), the parent's, and the normals (radians). */
  function apart(cpu: Uint32Array, gpuWords: Uint32Array): [number, number, number] {
    let height = 0;
    let parent = 0;
    let angle = 0;
    for (let v = 0; v < CUT_VERTICES; v++) {
      const o = v * CUT_VERTEX_WORDS;
      const a = unpackCutVertex(cpu, o);
      const b = unpackCutVertex(gpuWords, o);
      height = Math.max(height, Math.abs(a[0]! - b[0]!));
      parent = Math.max(parent, Math.abs(a[6]! - b[6]!));
      // The shading's slope (half floats, by its own size), in the angle's place.
      const steep = 1 + Math.hypot(a[7]!, a[8]!);
      for (let k = 7; k < 9; k++) angle = Math.max(angle, Math.abs(a[k]! - b[k]!) / steep);
      // What the slope of the parent's level differs by: a step of its 8 bits at most.
      const [ga, gb] = [unpackSlopeGap(cpu, o), unpackSlopeGap(gpuWords, o)];
      for (const k of [0, 1] as const) {
        expect(Math.abs(ga[k] - gb[k]), "the parent's slope").toBeLessThan(0.017);
        gaps = Math.max(gaps, Math.abs(ga[k]));
      }
      // What the snow keeps to, and what the rubble covers.
      const [ha, hb] = [unpackCutGround(cpu, o), unpackCutGround(gpuWords, o)];
      expect([hb.farm, hb.aridity, hb.glaciation]).toEqual([ha.farm, ha.aridity, ha.glaciation]);
      if (ha.fan > 0.02 && hb.fan > 0.02) expect(hb.unit, 'unit').toBe(ha.unit);
      for (const [k, seen] of [
        ['hollow', hollows],
        ['hollowParent', hollows],
        ['fan', shares],
        ['fanParent', shares],
      ] as const) {
        seen.apart = Math.max(seen.apart, Math.abs(ha[k] - hb[k]));
        seen.most = Math.max(seen.most, Math.abs(ha[k]));
      }
      const [n0, p0] = unpackCutNormals(cpu, o);
      const [n1, p1] = unpackCutNormals(gpuWords, o);
      angle = Math.max(
        angle,
        Math.acos(Math.min(1, n0.x * n1.x + n0.y * n1.y + n0.z * n1.z)),
        Math.acos(Math.min(1, p0.x * p1.x + p0.y * p1.y + p0.z * p1.z)),
      );
    }
    return [height, parent, angle];
  }

  it('cuts the gullies and lays the talus fans alike on both, at levels 9 to 12', async () => {
    let gullies = 0;
    let fans = 0;
    let most = 0;
    for (const at of spots()) {
      const far = offsetPoint(at, 0.7, 60_000, 0, R);
      const first = await both(tileForDirection(at, 12), null, far);
      const all = first.fine.stamps!.all(first.data);
      // A gully and a fan of the region, at every level that draws stamps.
      for (const s of [all.gullies[all.gullies.length >> 1], all.fans[all.fans.length >> 1]]) {
        if (!s) continue;
        if ('line' in s) gullies++;
        else fans++;
        const p =
          'line' in s
            ? s.at
                .clone()
                .addScaled(s.along, (0.5 * s.length) / R)
                .normalize()
            : s.at;
        for (const level of [9, 10, 11, 12]) {
          const t = tileForDirection(p, level);
          const r = await both(t, null, far);
          const [height, parent, angle] = apart(r.cpu, r.current);
          for (let v = 0; v < CUT_VERTICES; v++)
            most = Math.max(most, Math.abs(r.mesh.height[v]! - r.without.height[v]!));
          const n = r.fine.stamps!.near(r.data, t, 1);
          const name = `${'line' in s ? 'gully' : 'fan'}, level ${level}, ${n.gullies.length} + ${n.fans.length} stamps`;
          console.log(
            `${name}: ${height.toFixed(4)} m, parent ${parent.toFixed(4)} m, normals ${((angle * 180) / Math.PI).toFixed(2)}°`,
          );
          expect.soft(height, name).toBeLessThan(0.01);
          expect.soft(parent, `${name}, the parent's`).toBeLessThan(0.01);
          expect.soft(angle, `${name}, the normals`).toBeLessThan((0.5 * Math.PI) / 180);
          expect.soft(r.flat, `${name}, the flat walk`).toEqual(r.current);
        }
      }
    }
    console.log(`${gullies} gullies and ${fans} fans, the ground moved up to ${most.toFixed(1)} m`);
    console.log(
      `hollows up to ${hollows.most}, ${hollows.apart} apart; fans ${shares.most}, ${shares.apart}`,
    );
    expect(hollows.most).toBeGreaterThan(0.6);
    expect(gaps).toBeGreaterThan(0.1);
    expect(hollows.apart).toBeLessThan(0.005);
    expect(shares.most).toBe(1);
    expect(shares.apart).toBeLessThan(0.01);
    expect(gullies).toBeGreaterThan(1);
    expect(fans).toBeGreaterThan(1);
    expect(most).toBeGreaterThan(3);
  }, 900_000);

  it('holds the kernel and its twin within a centimeter, at levels 10 to 12', async () => {
    let most = 0;
    for (const at of spots()) {
      for (const level of [10, 11, 12]) {
        const t = tileForDirection(at, level);
        const town = offsetPoint(at, 0.7, 640, 0, R);
        const r = await both(t, null, town);
        const [height, parent, angle] = apart(r.cpu, r.current);
        let flat = 0;
        for (let v = 0; v < CUT_VERTICES; v++) {
          const o = v * CUT_VERTEX_WORDS;
          for (let k = 0; k < CUT_VERTEX_WORDS; k++) if (r.current[o + k] !== r.flat[o + k]) flat++;
          most = Math.max(most, Math.abs(r.mesh.height[v]! - r.without.height[v]!));
        }
        const name = `level ${level} at ${at.x.toFixed(3)},${at.y.toFixed(3)},${at.z.toFixed(3)}`;
        console.log(
          `${name}: ${height.toFixed(4)} m, parent ${parent.toFixed(4)} m, normals ${((angle * 180) / Math.PI).toFixed(2)}°, flat ${flat}`,
        );
        expect.soft(height, name).toBeLessThan(0.01);
        expect.soft(parent, `${name}, the parent's`).toBeLessThan(0.01);
        expect.soft(angle, `${name}, the normals`).toBeLessThan((0.5 * Math.PI) / 180);
        expect.soft(flat, `${name}, words the flat walk writes otherwise`).toBe(0);
      }
    }
    // The band is there: some vertex moved by decimeters.
    expect(most).toBeGreaterThan(0.5);
  }, 600_000);

  it('scales alike on both (D-895)', async () => {
    const t = tileForDirection(spots()[0]!, 12);
    const town = offsetPoint(spots()[0]!, 0.7, 5000, 0, R);
    const one = await both(t, null, town);
    const r = await both(t, null, town, { all: 1.5, rock: 2, scree: 0, gullies: 1.4 });
    let height = 0;
    let change = 0;
    for (let v = 0; v < CUT_VERTICES; v++) {
      const o = v * CUT_VERTEX_WORDS;
      const cpu = unpackCutVertex(r.cpu, o);
      const gpu = unpackCutVertex(r.current, o);
      height = Math.max(height, Math.abs(cpu[0]! - gpu[0]!), Math.abs(cpu[6]! - gpu[6]!));
      change = Math.max(change, Math.abs(gpu[0]! - unpackCutVertex(one.current, o)[0]!));
    }
    expect(height).toBeLessThan(0.01);
    expect(change).toBeGreaterThan(0.2);
  }, 600_000);

  it('leaves the kernel as it was without the band', () => {
    const { g } = w!;
    const o: DetailOptions = {
      radius: R,
      reliefScale: params.reliefScale,
      detail,
      octaves: (level) => renderDetailOctaves(level, R).length,
      geology: g.geology,
    };
    expect(detailKernelWgsl(o).main).not.toContain('fineRelief');
    expect(detailKernelWgsl({ ...o, fineRelief: null }).main).toBe(detailKernelWgsl(o).main);
  });
});
