/**
 * The world queries against the ground drawn on seed 1983 (WP-2.118, D-079): along the `walk` bench
 * path as it lay in the engine's own world (`tests/data/query/`; the bench's now lies in the world
 * its history settled, WP-3.6) and across the `gorge` path's canyon, the finest tiles' vertices are written by the GPU's
 * detail kernel, as the terrain draws them, and both of the queries' sources — the renderer's
 * (`drawnGround`) and the headless twin (`tileGround`) — must answer with those facets within a
 * centimeter, a road across the way included. A river about 30 m wide, a stream a path fords and a
 * lake of the same world give their level and bed there, and sight lines agree with a fine march.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  cubeFaceUvToDirection,
  directionToCubeFace,
  latLonToDirection,
} from '../../src/core/coords';
import type { CubeFace, CubeFaceUv } from '../../src/core/coords';
import { Noise3 } from '../../src/core/noise';
import { rng } from '../../src/core/rng';
import { MAX_TILE_LEVEL, tileForDirection, tileKeyString } from '../../src/core/tiles';
import type { TileKey } from '../../src/core/tiles';
import { Vec3d } from '../../src/core/vec3d';
import {
  CUT_EDGE,
  CUT_VALUES,
  CUT_VERTEX_WORDS,
  SLOT_BYTES,
  unpackCutVertex,
} from '../../src/render/common/terrain/cutGrid';
import { TileDetailKernel } from '../../src/render/common/terrain/detailKernel';
import { TILE_SEGMENTS } from '../../src/render/common/terrain/quadtree';
import { dataTileFor, renderDetailOctaves } from '../../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../../src/render/common/terrain/tileMesh';
import { makeZoneShift } from '../../src/render/common/zoneLook';
import { FORD, placeBridge } from '../../src/render/world/infra/bridgeKit';
import type { BridgeLine } from '../../src/render/world/infra/bridgeKit';
import { fordLine } from '../../src/render/world/infra/bridgeLayer';
import { drawnGround } from '../../src/render/world/terrain/drawnGround';
import type { DrawnTiles } from '../../src/render/world/terrain/drawnGround';
import { waterDistance } from '../../src/world/channels/naturalBanks';
import { COARSE_RESOLUTION } from '../../src/world/coarsePass';
import {
  CORRIDOR_BANKS,
  globalMapSampler,
  localFrame,
  terrainEditsFor,
} from '../../src/world/edits';
import type { TerrainEdits } from '../../src/world/edits';
import type { FineRelief } from '../../src/world/fineRelief';
import { fineReliefOf } from '../../src/world/fineRelief';
import { finishWorld } from '../../src/world/finishWorld';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import type { GlobalWorld } from '../../src/world/globalPipeline';
import { TilePagePool, TileSamplePool } from '../../src/world/gpu/tilePages';
import { TileSynthesizer, tileSettlements } from '../../src/world/gpu/tileSynth';
import type { TileData } from '../../src/world/gpu/tileSynth';
import { drawnGroundSampler, renderDetailNoise } from '../../src/world/networks/fineGround';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { tileGround, WorldQuery } from '../../src/world/query';
import { channelDepth, RiverIndex, RIVER_SEGMENT_FIELDS } from '../../src/world/riverIndex';
import { buildWorld } from '../../src/world/worldBuild';
import { zoneSettlements } from '../../src/world/zones';
import { testGpu } from './device';

const gpu = await testGpu();

/** The agreement asked (m, D-079). */
const BOUND = 0.01;
const params = { ...DEFAULT_PLANET_PARAMS, seed: '1983' };
const R = params.radius;

/** A path's keys as directions, joined at `step` m. */
function pathOf(file: string, step: number): Vec3d[] {
  const { keys } = JSON.parse(readFileSync(join(import.meta.dirname, file), 'utf8')) as {
    keys: { lat: number; lon: number }[];
  };
  const at = keys.map((k) => latLonToDirection(k.lat, k.lon));
  const out: Vec3d[] = [];
  for (let i = 0; i + 1 < at.length; i++) {
    const n = Math.max(1, Math.round((at[i]!.distanceTo(at[i + 1]!) * R) / step));
    for (let k = 0; k < n; k++)
      out.push(
        at[i]!.clone()
          .scale(1 - k / n)
          .addScaled(at[i + 1]!, k / n)
          .normalize(),
      );
  }
  return out;
}

describe.skipIf(!gpu)('the world queries on the drawn ground (GPU)', () => {
  let g: GlobalWorld;
  let rivers: RiverIndex;
  let synth: TileSynthesizer;
  let edits: TerrainEdits;
  let relief: FineRelief;
  let kernel: TileDetailKernel;
  const tiles = new Map<string, TileData>();
  const slots = new Map<string, Float64Array>();
  const walk = pathOf('../data/query/walk.json', 1);
  const gorge = pathOf('../../tools/bench/paths/gorge.json', 1);
  let queries: { name: string; q: WorldQuery }[];

  /** Synthesizes the data tiles under directions, each once. */
  const load = async (ds: Iterable<Readonly<Vec3d>>) => {
    const want = new Map<string, TileKey>();
    for (const d of ds) {
      const k = tileForDirection(d, 6);
      if (!tiles.has(tileKeyString(k))) want.set(tileKeyString(k), k);
    }
    for (const k of want.values()) {
      const [t] = await synth.generate([k]);
      tiles.set(tileKeyString(k), t!);
    }
  };

  beforeAll(async () => {
    const built = buildWorld(params, { resolution: COARSE_RESOLUTION });
    g = await buildGlobalWorld(gpu!, params, built.world, {
      n: DEFAULT_GLOBAL_RESOLUTION,
      finish: async (input) => finishWorld({ ...input, settlements: zoneSettlements(built.graph) }),
    });
    const f = g.finish;
    rivers = new RiverIndex(f.rivers, {
      height: g.height,
      radius: R,
      lakeDepth: f.drainage.lakeDepth,
      channels: f.channels,
    });
    synth = new TileSynthesizer(g.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome: f.biome,
      lakeDepth: f.drainage.lakeDepth,
      height: g.height,
      forest: f.forest,
      treeline: f.treeline,
      windEast: built.world.maps.windEast,
      windNorth: built.world.maps.windNorth,
      lithology: f.lithology,
      geology: g.geology,
      province: f.province,
      basinCell: f.drainage.basinCell,
      basinLevel: f.drainage.basinLevel,
      index: rivers,
      settlements: tileSettlements(built.graph.settlements),
    });
    await load([...walk, ...gorge]);
    // A road across the walk at 300 m, in a cut and then on a fill, that keeps some of the ground's
    // detail (WP-2.102): the edits are in what is drawn.
    const plain = new Map([...tiles].map(([k, t]) => [k, t.height]));
    const ground = drawnGroundSampler(plain, R, renderDetailNoise(params.seed));
    const mid = walk[300]!;
    const side = walk[301]!.clone().sub(mid).cross(mid).normalize();
    const points: number[] = [];
    const elevation: number[] = [];
    for (let s = -90; s <= 90; s += 15) {
      const d = mid
        .clone()
        .addScaled(side, s / R)
        .normalize();
      points.push(d.x, d.y, d.z);
      elevation.push(ground.height(d) + (s < 0 ? -2 : 2) * Math.min(1, Math.abs(s) / 40) - 0.3);
    }
    edits = terrainEditsFor({
      radius: R,
      channels: rivers,
      corridors: [
        {
          points: Float64Array.from(points),
          elevation: Float64Array.from(elevation),
          halfWidth: 4.5,
          ...CORRIDOR_BANKS,
          reach: 30,
          priority: 2,
          retain: { surface: 0.3, bank: 0.6, from: 5, to: 175, fade: [5, 20] },
        },
      ],
    });
    const zoneShift = makeZoneShift(f.zones!, g.n);
    const detail = new Noise3(rng(params.seed, 'render-detail'));
    // The fine relief (WP-2.145) in the kernel and in both sources.
    const fineRelief = fineReliefOf({
      seed: params.seed,
      radius: R,
      geology: g.geology,
      maps: built.world.maps,
      mapsN: built.world.info.resolution,
      settlements: built.graph.settlements,
    });
    relief = fineRelief;
    const opts: MeshOptions = {
      fineRelief,
      radius: R,
      reliefScale: params.reliefScale,
      mode: 'biome',
      detail,
      lakeShore: true,
      edits,
      zoneShift,
    };
    const terrain: DrawnTiles = {
      currentWorld: { radius: R, seed: params.seed, edits },
      meshOptions: () => opts,
      dataTile: (k) => tiles.get(tileKeyString(k)),
      requestDataTile: () => {},
      exaggerationUniform: { value: 1 },
      liftVersion: 0,
    };
    queries = [
      {
        name: "the renderer's source",
        q: new WorldQuery({
          radius: R,
          ground: drawnGround(terrain),
          layers: edits.layers,
          rivers,
        }),
      },
      {
        name: 'the headless twin',
        q: new WorldQuery({
          radius: R,
          ground: tileGround({
            radius: R,
            seed: params.seed,
            edits,
            fineRelief,
            tile: (k) => tiles.get(tileKeyString(k)),
          }),
          layers: edits.layers,
          rivers,
        }),
      },
    ];
    const pages = new TilePagePool(g.grid.gpu, 1, R);
    const samples = new TileSamplePool(g.grid.gpu, 1);
    kernel = new TileDetailKernel(g.grid.gpu, samples, pages, {
      radius: R,
      reliefScale: params.reliefScale,
      detail,
      zones: zoneShift.table,
      edits,
      fineRelief,
      anchorGround: globalMapSampler(g.height, g.n),
      octaves: (level) => renderDetailOctaves(level, R).length,
      geology: g.geology,
    });
    /** The finest tile's vertices as the GPU writes them. */
    draw = async (t) => {
      const data = dataTileFor(t);
      await synth.synthesize([{ key: data, page: null, cpu: false, samples: 0 }], pages, samples);
      const out = g.grid.gpu.storage(SLOT_BYTES, 'test.slot');
      const src = { dataKey: data, dataSlot: 0, parentPage: null };
      await kernel.build(t, { ...src, data: tiles.get(tileKeyString(data))! }, out, 0, null);
      const words = new Uint32Array(await g.grid.gpu.read(out));
      out.destroy();
      const own = new Float64Array(CUT_EDGE * CUT_EDGE);
      for (let v = 0; v < own.length; v++)
        own[v] = unpackCutVertex(words, v * CUT_VERTEX_WORDS)[5]!;
      slots.set(tileKeyString(t), own);
    };
  }, 1_800_000);
  let draw: (t: TileKey) => Promise<void>;

  /** The height the terrain draws at `d` (m): the facet between the GPU's vertices. */
  const drawn = (d: Readonly<Vec3d>): number => {
    const t = tileForDirection(d, MAX_TILE_LEVEL);
    const own = slots.get(tileKeyString(t))!;
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    directionToCubeFace(d, uv);
    const n = TILE_SEGMENTS * 2 ** t.level;
    const fx = uv.u * n - t.x * TILE_SEGMENTS;
    const fy = uv.v * n - t.y * TILE_SEGMENTS;
    const i = Math.min(TILE_SEGMENTS - 1, Math.max(0, Math.floor(fx)));
    const j = Math.min(TILE_SEGMENTS - 1, Math.max(0, Math.floor(fy)));
    const [a, b] = [fx - i, fy - j];
    const at = (x: number, y: number) => own[y * CUT_EDGE + x]!;
    return a >= b
      ? (1 - a) * at(i, j) + (a - b) * at(i + 1, j) + b * at(i + 1, j + 1)
      : (1 - b) * at(i, j) + a * at(i + 1, j + 1) + (b - a) * at(i, j + 1);
  };
  const drawAll = async (ds: readonly Readonly<Vec3d>[]) => {
    const want = new Map<string, TileKey>();
    for (const d of ds) {
      const t = tileForDirection(d, MAX_TILE_LEVEL);
      if (!slots.has(tileKeyString(t))) want.set(tileKeyString(t), t);
    }
    for (const t of want.values()) await draw(t);
    return want.size;
  };

  it.each([
    ['walk', () => walk],
    ['gorge', () => gorge],
  ] as const)(
    "agrees with the drawn ground within a centimeter on the %s path's tiles",
    async (name, path) => {
      // The path and 3 m to either side of it, and points spread over every tile it crosses.
      const at: Vec3d[] = [];
      for (const d of path()) {
        const { east, north } = localFrame(d);
        at.push(d);
        for (const [e, n] of [
          [3, 1],
          [-2, 3],
        ] as const)
          at.push(
            d
              .clone()
              .addScaled(east, e / R)
              .addScaled(north, n / R)
              .normalize(),
          );
      }
      await drawAll(at);
      const own = new Set(at.map((d) => tileKeyString(tileForDirection(d, MAX_TILE_LEVEL))));
      const r = rng(1983, `query-${name}`);
      for (const k of own) {
        const [face, level, x, y] = k.split('/').map(Number) as [CubeFace, number, number, number];
        const n = 2 ** level;
        const spread = Array.from({ length: 400 }, () =>
          cubeFaceUvToDirection(face, (x + r.nextFloat()) / n, (y + r.nextFloat()) / n),
        );
        at.push(...spread.filter((d) => slots.has(tileKeyString(tileForDirection(d, level)))));
      }
      expect(own.size).toBeGreaterThan(5);
      let lo = Infinity;
      let hi = -Infinity;
      for (const { name: source, q } of queries) {
        let worst = 0;
        for (const d of at) {
          const a = q.ground(d)!;
          expect(a.level).toBe(MAX_TILE_LEVEL);
          const h = drawn(d);
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
          worst = Math.max(worst, Math.abs(a.surface - h));
          // Dry ground is the floor a body stands on.
          if (q.water(d)!.kind === null) expect(a.height).toBe(a.surface);
        }
        console.log(
          `${name}, ${source}: ${at.length} points on ${own.size} tiles, the ground from ${lo.toFixed(0)} to ${hi.toFixed(0)} m, off by ${(worst * 1000).toFixed(2)} mm at most`,
        );
        expect(worst).toBeLessThan(BOUND);
      }
      if (name === 'gorge') expect(hi - lo).toBeGreaterThan(100);
    },
    1_200_000,
  );

  it('carries the road across the walk', () => {
    const { q } = queries[0]!;
    expect(edits.cover(walk[300]!)).toBe(1);
    const bare = tileGround({
      radius: R,
      seed: params.seed,
      fineRelief: relief,
      tile: (k) => tiles.get(tileKeyString(k)),
    });
    const plain = new WorldQuery({ radius: R, ground: bare });
    let most = 0;
    for (const d of walk.slice(270, 330))
      most = Math.max(most, Math.abs(q.ground(d)!.height - plain.ground(d)!.height));
    expect(most).toBeGreaterThan(0.2);
  });

  it('sees along the walk what a fine march over the drawn ground sees', () => {
    const { q } = queries[0]!;
    let agree = 0;
    let seen = 0;
    let n = 0;
    for (const path of [walk, gorge])
      for (let i = 0; i + 45 < path.length; i += 3)
        for (const far of [8, 20, 40]) {
          const [p, s] = [path[i]!, path[i + far]!];
          const from = p.clone().scale(R + drawn(p) + 0.6);
          const to = s.clone().scale(R + drawn(s) + 0.6);
          let clear = true;
          for (let k = 1; k < 400 && clear; k++) {
            const x = from
              .clone()
              .scale(1 - k / 400)
              .addScaled(to, k / 400);
            const h = x.length() - R;
            clear = h >= drawn(x.normalize());
          }
          n++;
          const got = q.sight(from, to);
          if (got) seen++;
          if (got === clear) agree++;
        }
    console.log(`sight: ${n} lines, ${seen} clear, ${n - agree} apart from the fine march`);
    expect(seen).toBeLessThan(n);
    expect(seen).toBeGreaterThan(0);
    expect(agree / n).toBeGreaterThan(0.97);
  });

  it('gives the level and the bed of a river 30 m wide, a ford and a lake', async () => {
    const F = rivers.segments.fields ?? RIVER_SEGMENT_FIELDS;
    const { data, count } = rivers.segments;
    const middle = (s: number) =>
      new Vec3d(
        data[s * F]! + data[s * F + 3]!,
        data[s * F + 1]! + data[s * F + 4]!,
        data[s * F + 2]! + data[s * F + 5]!,
      ).normalize();
    const sampler = globalMapSampler(g.height, g.n);
    // The first segments of each width that run on land clear of the lakes, as the index lists them.
    for (const [what, lo, hi] of [
      ['a river 30 m wide', 29, 31],
      ['a ford', 5, 12],
    ] as const) {
      let found = 0;
      for (let s = 0; s < count && found < 4; s += 7) {
        const w = (data[s * F + 6]! + data[s * F + 7]!) / 2;
        const d = middle(s);
        if (w < lo || w > hi || sampler(d) < 60) continue;
        await load([d]);
        const { q } = queries[0]!;
        if (q.water(d)?.kind === 'lake') continue;
        found++;
        const { east, north } = localFrame(d);
        const here = tileForDirection(d, MAX_TILE_LEVEL);
        const off = (x: number, y: number) =>
          d
            .clone()
            .addScaled(east, x / R)
            .addScaled(north, y / R)
            .normalize();
        const ids = rivers.forTile(tileForDirection(d, 9), 150, R);
        const stretches = ids.map((i) => ({
          a: new Vec3d(data[i * F]!, data[i * F + 1]!, data[i * F + 2]!),
          b: new Vec3d(data[i * F + 3]!, data[i * F + 4]!, data[i * F + 5]!),
          width: (data[i * F + 6]! + data[i * F + 7]!) / 2,
        }));
        await drawAll([d]);
        let wet = 0;
        let deepest = 0;
        let apart = 0;
        let n = 0;
        for (let x = -60; x <= 60; x += 3)
          for (let y = -60; y <= 60; y += 3) {
            const p = off(x, y);
            if (tileKeyString(tileForDirection(p, MAX_TILE_LEVEL)) !== tileKeyString(here))
              continue;
            const a = q.water(p)!;
            if (a.kind === 'lake' || a.kind === 'sea') continue;
            n++;
            const h = drawn(p);
            // On the drawn ground, wet or dry; a ford's stones stand 5 cm over it (D-755).
            expect(Math.abs(a.surface - h)).toBeLessThan(BOUND);
            expect(a.depth).toBeCloseTo(a.surface - a.bed, 9);
            expect(q.body.height(p)).toBe(a.bed);
            // Wet where the world paints the river between its natural banks.
            const rise = (v: Readonly<Vec3d>) => {
              const h1 =
                q.ground(
                  p
                    .clone()
                    .addScaled(v, 3 / R)
                    .normalize(),
                )?.surface ?? h;
              const h0 =
                q.ground(
                  p
                    .clone()
                    .addScaled(v, -3 / R)
                    .normalize(),
                )?.surface ?? h;
              return (h1 - h0) / 6;
            };
            const steep = Math.hypot(rise(localFrame(p).east), rise(localFrame(p).north));
            const edge = waterDistance(stretches, p, a.surface, R, false, steep);
            if ((a.kind === 'river') !== edge < 0 && Math.abs(edge) > 0.5) apart++;
            if (a.kind !== 'river') continue;
            wet++;
            deepest = Math.max(deepest, a.depth);
          }
        console.log(
          `${what}: ${w.toFixed(1)} m wide, ${wet} of ${n} points wet, ${deepest.toFixed(2)} m deep at most (the channel's ${channelDepth(w).toFixed(2)} m), ${apart} apart from the drawn banks`,
        );
        expect(wet).toBeGreaterThan(0);
        expect(wet).toBeLessThan(n);
        // The channel's own depth near its middle, never more (the width varies along the segment).
        expect(deepest).toBeGreaterThan(0.6 * channelDepth(w));
        expect(deepest).toBeLessThan(channelDepth(w) * 1.1);
        expect(apart / n).toBeLessThan(0.02);
        if (what !== 'a ford') continue;
        // The stones of a path across it, as the kit lays them on the drawn ground (D-755).
        const square = new Vec3d(
          data[s * F + 3]! - data[s * F]!,
          data[s * F + 4]! - data[s * F + 1]!,
          data[s * F + 5]! - data[s * F + 2]!,
        )
          .cross(d)
          .normalize();
        const around: Vec3d[] = [];
        for (let x = -84; x <= 84; x += 12)
          for (let y = -84; y <= 84; y += 12) around.push(off(x, y));
        await load(around);
        await drawAll(around);
        const points = [-1, 0, 1].map((k) =>
          d
            .clone()
            .addScaled(square, (k * (w / 2 + 1.2)) / R)
            .normalize(),
        );
        const chord: BridgeLine = {
          points,
          deck: points.map((p) => drawn(p) + FORD.rise),
          ground: points.map(drawn),
          width: 1.5,
          style: 'ford',
          span: w,
          river: true,
        };
        const stones = placeBridge(
          fordLine(chord, String(s), params.seed, drawn, () => null, stretches, R),
          R,
        );
        let inWater = 0;
        for (const p of stones) {
          const under = q.water(p.at.clone().normalize())!;
          const top = p.at.length() + FORD.top * p.y.length() - R;
          expect(Math.abs(top - under.surface - FORD.rise)).toBeLessThan(BOUND);
          if (under.kind === 'river') inWater++;
        }
        console.log(
          `  its ${stones.length} stones stand dry-shod, ${inWater} of them in the water`,
        );
        expect(inWater).toBeGreaterThan(stones.length / 2);
      }
      expect(found, what).toBe(4);
    }
    // The deepest cells of three lakes at least 200 km apart: the level is the tile's, flat, over a
    // bed that is not.
    const depth = g.finish.drainage.lakeDepth;
    const cellDir = (c: number) => {
      const n = g.n;
      return cubeFaceUvToDirection(
        Math.floor(c / (n * n)) as CubeFace,
        ((c % n) + 0.5) / n,
        ((Math.floor(c / n) % n) + 0.5) / n,
      );
    };
    const cells: number[] = [];
    for (const c of [...depth.keys()]
      .filter((k) => depth[k]! > 5)
      .sort((a, b) => depth[b]! - depth[a]! || a - b)) {
      const d = cellDir(c);
      if (cells.every((o) => cellDir(o).distanceTo(d) * R > 200_000)) cells.push(c);
      if (cells.length === 3) break;
    }
    expect(cells.length).toBe(3);
    for (const c of cells) {
      const d = cellDir(c);
      await load([d]);
      await drawAll([d]);
      for (const { q } of queries) {
        const a = q.water(d)!;
        expect(a.kind).toBe('lake');
        expect(Math.abs(a.surface - drawn(d))).toBeLessThan(BOUND);
        expect(a.bed).toBeLessThan(a.surface - 1);
        expect(a.depth).toBeCloseTo(a.surface - a.bed, 9);
        expect(q.body.waterLevel!(d)).toBe(a.surface);
      }
      const a = queries[0]!.q.water(d)!;
      console.log(
        `a lake: its level ${a.surface.toFixed(2)} m, its bed ${a.bed.toFixed(2)} m (the cell's depth ${depth[c]!.toFixed(1)} m)`,
      );
    }
  }, 1_200_000);
});

// The kernel's own layout is what `drawn` reads.
it('reads the height as the kernel lays it', () => {
  expect(CUT_VALUES).toBeGreaterThan(5);
});
