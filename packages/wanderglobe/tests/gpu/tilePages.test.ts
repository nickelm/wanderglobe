import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../../src/core/coords';
import type { CubeFace } from '../../src/core/coords';
import { Noise3 } from '../../src/core/noise';
import { rng } from '../../src/core/rng';
import { childTiles, parentTile, tileForDirection, tileKeyString } from '../../src/core/tiles';
import type { TileKey } from '../../src/core/tiles';
import { Vec3d } from '../../src/core/vec3d';
import {
  buildTileGeometry,
  buildTileMesh,
  LAKE_DRY,
  packTileVertices,
  TILE_VERTEX_COUNT,
  VERTEX_FLOATS,
} from '../../src/render/common/terrain/tileMesh';
import { TileMeshKernel } from '../../src/render/common/terrain/meshKernel';
import { makeZoneShift } from '../../src/render/common/zoneLook';
import type { MeshOptions } from '../../src/render/common/terrain/tileMesh';
import { TILE_SEGMENTS } from '../../src/render/common/terrain/quadtree';
import { finishWorld } from '../../src/world/finishWorld';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { NO_LAKE, TileSynthesizer } from '../../src/world/gpu/tileSynth';
import type { TileData } from '../../src/world/gpu/tileSynth';
import {
  dataTileError,
  PAGE_EDGE,
  PAGE_SEGMENTS,
  TilePagePool,
} from '../../src/world/gpu/tilePages';
import type { PageData } from '../../src/world/gpu/tilePages';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { generateWorld } from '../../src/world/pipeline';
import { RiverIndex } from '../../src/world/riverIndex';
import { testGpu } from './device';

const gpu = await testGpu();

describe.skipIf(!gpu)('tile pages (GPU)', async () => {
  const params = { ...DEFAULT_PLANET_PARAMS, erosionStrength: 0.3 };
  const world = generateWorld(params, { resolution: 64 });
  const g = gpu
    ? await buildGlobalWorld(gpu, params, world, {
        n: 256,
        finish: async (input) => finishWorld(input),
      })
    : null;
  const synth = g
    ? new TileSynthesizer(g.grid, {
        seed: params.seed,
        reliefScale: params.reliefScale,
        radius: params.radius,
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
          radius: params.radius,
          lakeDepth: g.finish.drainage.lakeDepth,
        }),
      })
    : null;
  const pool = g ? new TilePagePool(g.grid.gpu, 16, params.radius) : null;
  const opts: MeshOptions = {
    radius: params.radius,
    reliefScale: params.reliefScale,
    mode: 'biome',
    detail: new Noise3(rng(params.seed, 'render-detail')),
    lakeShore: true,
  };

  /** Pages and reads back `keys` (into pages 0, 1, …), with their summaries. */
  async function paged(keys: readonly TileKey[]) {
    const out = await synth!.synthesize(
      keys.map((key, i) => ({ key, page: i, cpu: true })),
      pool,
    );
    const pages: PageData[] = [];
    for (let i = 0; i < keys.length; i++) pages.push(await pool!.read(i));
    return out.map((r, i) => ({ data: r.data!, summary: r.summary!, page: pages[i]! }));
  }

  /** A tile holding the shore of the deepest lake that has dry ground beside it. */
  function lakeShoreTile(level: number): TileKey {
    const n = g!.n;
    const depth = g!.finish.drainage.lakeDepth;
    let best = -1;
    for (let c = 0; c < depth.length; c++)
      if (depth[c]! > 0 && (best < 0 || depth[c]! > depth[best]!) && g!.height[c]! > 0) best = c;
    const dir = cubeFaceUvToDirection(
      Math.floor(best / (n * n)) as CubeFace,
      ((best % n) + 0.5) / n,
      ((Math.floor(best / n) % n) + 0.5) / n,
    );
    return tileForDirection(dir, level);
  }

  /** A tile on the main continent's coast: the sea cell nearest the continent's center. */
  function coastTile(level: number): TileKey {
    const main = new Vec3d(...world.info.mainContinent);
    const n = g!.n;
    let best = -1;
    let bestDot = -2;
    const d = new Vec3d();
    for (let c = 0; c < g!.height.length; c++) {
      if (g!.height[c]! > 0) continue;
      cubeFaceUvToDirection(
        Math.floor(c / (n * n)) as CubeFace,
        ((c % n) + 0.5) / n,
        ((Math.floor(c / n) % n) + 0.5) / n,
        d,
      );
      const dot = d.dot(main);
      if (dot > bestDot) {
        bestDot = dot;
        best = c;
      }
    }
    return tileForDirection(
      cubeFaceUvToDirection(
        Math.floor(best / (n * n)) as CubeFace,
        ((best % n) + 0.5) / n,
        ((Math.floor(best / n) % n) + 0.5) / n,
      ),
      level,
    );
  }

  it('has the mesh grid', () => {
    expect(PAGE_SEGMENTS).toBe(TILE_SEGMENTS);
  });

  it('holds what buildTileMesh derives on the CPU, at every vertex', async () => {
    const main = new Vec3d(...world.info.mainContinent);
    const keys = [
      tileForDirection(main, 0),
      tileForDirection(main, 3),
      coastTile(5),
      coastTile(6),
      lakeShoreTile(6),
    ];
    const parents = keys.map((k) => parentTile(k) ?? k);
    const all = await paged([...keys, ...parents]);
    let lakes = 0;
    let coasts = 0;
    let forests = 0;
    keys.forEach((key, n) => {
      const { data, page } = all[n]!;
      const parentData: TileData | null = key.level > 0 ? all[keys.length + n]!.data : null;
      const m = buildTileMesh(key, { data, parentData }, opts);
      for (let v = 0; v < PAGE_EDGE * PAGE_EDGE; v++) {
        const where = `${tileKeyString(key)} vertex ${v}`;
        expect(page.height[v], where).toBe(m.height[v]);
        const l = page.lake[v]!;
        const water = l > NO_LAKE / 2 ? Math.max(-LAKE_DRY, l - page.height[v]!) : -LAKE_DRY;
        expect(Math.fround(water), where).toBe(m.water[v]);
        if (l > NO_LAKE / 2) lakes++;
        expect(page.inner[v], where).toBe(m.forestInner[v]);
        if (page.inner[v]! > 0) forests++;
        const mat = page.material[v]!;
        expect(page.height[v]! > 0 ? (mat >>> 24) / 255 : 0, where).toBeCloseTo(m.forest[v]!, 6);
        expect(((mat >>> 17) & 15) / 15, where).toBeCloseTo(m.landform[v * 3]!, 6);
        // Directions in float32 against float64: slopes and distances to about 1e-4.
        const s = m.shore[v]!;
        expect(Math.abs(page.shore[v]! - s), where).toBeLessThan(1e-3 * Math.abs(s) + 0.05);
        if (Math.abs(s) < 5000) coasts++;
        for (let c = 0; c < 3; c++) {
          const a = page.slope[v * 3 + c]!;
          const b = m.slope[v * 3 + c]!;
          expect(Math.abs(a - b), where).toBeLessThan(
            1e-3 * Math.hypot(...m.slope.subarray(v * 3, v * 3 + 3)) + 1e-5,
          );
        }
      }
    });
    // The tiles hold coasts, a lake's shore and forest.
    expect(coasts).toBeGreaterThan(100);
    expect(lakes).toBeGreaterThan(10);
    expect(forests).toBeGreaterThan(10);
  });

  it('sums each page up so a mesh knows its height range without its data', async () => {
    const key = coastTile(5);
    const children = childTiles(key);
    const [parent, ...kids] = await paged([key, ...children]);
    children.forEach((child, q) => {
      const kid = kids[q]!;
      const m = buildTileMesh(child, { data: kid.data, parentData: parent!.data }, opts);
      const quadrant = parent!.summary.quadrant[(child.y & 1) * 2 + (child.x & 1)]!;
      // The mesh's range: its own displayed heights and the parent surface it morphs to.
      expect(Math.min(kid.summary.minHeight, quadrant[0])).toBeCloseTo(m.minHeight, 3);
      expect(Math.max(kid.summary.maxHeight, quadrant[1])).toBeCloseTo(m.maxHeight, 3);
      expect(kid.summary.minHeight).toBeLessThanOrEqual(kid.summary.maxHeight);
      let forest = 0;
      for (let v = 0; v < m.forest.length; v++) forest = Math.max(forest, m.forest[v]!);
      expect(kid.summary.forestMax).toBeCloseTo(forest, 6);
    });
  });

  it("gives each page the mesh's error against its samples, as the CPU computes it", async () => {
    const main = new Vec3d(...world.info.mainContinent);
    const keys = [tileForDirection(main, 2), tileForDirection(main, 5), coastTile(6)];
    const all = await paged(keys);
    all.forEach(({ data, summary }, n) => {
      const cpu = dataTileError(data);
      const where = tileKeyString(keys[n]!);
      expect(summary.error, where).toBeGreaterThanOrEqual(0);
      // float32 interpolation on the GPU, float64 on the CPU.
      expect(Math.abs(summary.error - cpu), where).toBeLessThan(1e-4 * cpu + 1e-3);
    });
    // Coarser tiles stray farther from their samples.
    expect(all[0]!.summary.error).toBeGreaterThan(all[1]!.summary.error);
  });

  it('writes the same mesh data on the GPU as buildTileMesh on the CPU', async () => {
    const zones = g!.finish.zones!;
    expect(zones).toBeDefined();
    const zoneShift = makeZoneShift(zones, g!.n);
    const kernel = new TileMeshKernel(g!.grid.gpu, pool!, {
      radius: params.radius,
      reliefScale: params.reliefScale,
      zones: zoneShift.table,
    });
    const main = new Vec3d(...world.info.mainContinent);
    const keys = [
      tileForDirection(main, 0),
      tileForDirection(main, 4),
      coastTile(5),
      coastTile(6),
      lakeShoreTile(6),
    ];
    const parents = keys.map((k) => parentTile(k) ?? k);
    const all = await paged([...keys, ...parents]);
    const names = [
      'h',
      'water',
      'shore',
      'forest',
      'inner',
      'parentDisp',
      'parentDisp',
      'parentDisp',
      'slope',
      'slope',
      'slope',
      'color',
      'color',
      'color',
      'landform',
      'landform',
      'landform',
    ];
    let colorOff = 0;
    let land = 0;
    for (let n = 0; n < keys.length; n++) {
      const key = keys[n]!;
      const parentData = key.level > 0 ? all[keys.length + n]!.data : null;
      const m = buildTileMesh(key, { data: all[n]!.data, parentData }, { ...opts, zoneShift });
      const cpu = packTileVertices(m);
      const out = kernel.createOutput();
      kernel.build(key, n, key.level > 0 ? keys.length + n : n, out);
      const gpuData = new Float32Array(await g!.grid.gpu.read(out));
      out.destroy();
      for (let v = 0; v < TILE_VERTEX_COUNT; v++) {
        if (m.height[v]! > 0) land++;
        for (let c = 0; c < VERTEX_FLOATS; c++) {
          const a = gpuData[v * VERTEX_FLOATS + c]!;
          const b = cpu[v * VERTEX_FLOATS + c]!;
          const where = `${tileKeyString(key)} vertex ${v} ${names[c]}`;
          const name = names[c]!;
          if (name === 'color') {
            if (Math.abs(a - b) > 1e-4) colorOff++;
            expect(Math.abs(a - b), where).toBeLessThan(2e-3);
          } else if (name === 'slope' || name === 'shore' || name === 'parentDisp') {
            expect(Math.abs(a - b), where).toBeLessThan(1e-3 * Math.abs(b) + 0.05);
          } else {
            expect(a, where).toBeCloseTo(b, 6);
          }
        }
      }
      // The geometry the CPU builds for a paged mesh is buildTileMesh's.
      const geo = buildTileGeometry(key, params.radius, m.minHeight, m.maxHeight);
      expect(geo.origin.equals(m.origin)).toBe(true);
      expect(geo.base).toEqual(m.base);
      expect(geo.up).toEqual(m.up);
      expect(geo.parentBase).toEqual(m.parentBase);
    }
    expect(land).toBeGreaterThan(1000);
    // Colors agree to float32 rounding in the zones' hue arithmetic.
    expect(colorOff).toBeLessThan(0.001 * keys.length * TILE_VERTEX_COUNT * 3);
    kernel.dispose();
  });

  it('pages a tile without reading it back', async () => {
    const key = coastTile(6);
    const [r] = await synth!.synthesize([{ key, page: 3, cpu: false }], pool);
    expect(r!.data).toBeNull();
    expect(r!.summary).not.toBeNull();
    const [back] = await synth!.synthesize([{ key, page: null, cpu: true }], pool);
    expect(back!.summary).toBeNull();
    const page = await pool!.read(3);
    const step = 4;
    const stride = back!.data!.height.length ** 0.5;
    // The page's heights are the read-back samples at the vertices.
    for (const v of [0, 70, 2112, PAGE_EDGE * PAGE_EDGE - 1]) {
      const i = v % PAGE_EDGE;
      const j = Math.floor(v / PAGE_EDGE);
      expect(page.height[v]).toBe(back!.data!.height[(j * step + 2) * stride + i * step + 2]);
    }
  });
});
