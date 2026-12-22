/**
 * The fine relief's stamps (WP-2.15a): how many gullies and talus fans the ground holds and how
 * large, the ground shaded from above without and with them, and the views that show them
 * (`VIEWS=finerelief FINE_VIEWS=…` of the render preview).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/fineStamps.preview.ts
 *
 * The data tiles are drawn over the seed's land by the slope of the global heights: `TILES` of a
 * gully's slopes and `TILES` of the steepest, no two of a kind within 60 km. The first run of a seed
 * builds its world and synthesizes them on the GPU, and keeps them beside the output
 * (`tiles-<seed>.v8`); later runs read them and need no GPU.
 *
 * Env: SEED (1983), TILES (12), VIEWS_OUT=1 writes the views, SCALES as `?fineScale=`, OUT
 * (tools/out/wp215a).
 * Output: OUT/stamps-<seed>.png (each tile's busiest 1.4 km, without and with), views-<seed>.json and
 * looks-<seed>.png (the views from the heights alone, without and with).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { it } from 'vitest';
import { daysPerYear, VERNAL_EQUINOX_DAY } from '../src/core/calendar';
import { directionToCubeFace } from '../src/core/coords';
import { CubeGrid } from '../src/core/cubeGrid';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { tileForDirection, TILE_BORDER, TILE_STRIDE, TILE_TEXELS } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { Biome, BIOME_NAMES } from '../src/world/biomes';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { fineReliefOf, parseFineScales } from '../src/world/fineRelief';
import type { Fan, Gully } from '../src/world/fineStamps';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import type { PlanetParams } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { ClimateTexture } from '../src/render/common/climateTexture';
import { surfaceTemperature } from '../src/render/common/seasons';
import { canopySeed } from '../src/world/canopy';
import { snowLineShift } from '../src/world/snowLine';
import { surfaceSampler } from '../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { encodePng } from './png';
import { previewWorld } from './previewWorld';

const env = process.env;

interface Kept {
  params: PlanetParams;
  relief: Omit<Parameters<typeof fineReliefOf>[0], 'seed'>;
  continentNorth: boolean;
  tiles: { kind: 'gully' | 'fan'; data: TileData }[];
}

/** The seed's data tiles and what its fine relief is made of. */
async function gather(seed: string, count: number): Promise<Kept> {
  const { testGpu } = await import('../tests/gpu/device');
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    DEFAULT_GLOBAL_RESOLUTION,
  );
  const { finish, height, n } = global;
  const synth = new TileSynthesizer(global.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: R,
    biome: finish.biome,
    lakeDepth: finish.drainage.lakeDepth,
    height,
    forest: finish.forest,
    treeline: finish.treeline,
    windEast: world.maps.windEast,
    windNorth: world.maps.windNorth,
    lithology: finish.lithology!,
    geology: global.geology,
    province: finish.province!,
    basinCell: finish.drainage.basinCell,
    basinLevel: finish.drainage.basinLevel,
    index: new RiverIndex(finish.rivers, {
      height,
      radius: R,
      lakeDepth: finish.drainage.lakeDepth,
      channels: finish.channels,
    }),
    settlements: tileSettlements(built.graph.settlements),
  });
  const grid = new CubeGrid(n);
  const pick = rng(params.seed, 'fine-stamps-preview');
  const cell = ((Math.PI / 2) * R) / n;
  const slope = (c: number) => {
    const i = c % n;
    const j = Math.floor(c / n) % n;
    if (i < 1 || j < 1 || i > n - 2 || j > n - 2) return 0;
    return (
      Math.hypot(height[c + 1]! - height[c - 1]!, height[c + n]! - height[c - n]!) / (2 * cell)
    );
  };
  const some = Array.from({ length: 60_000 }, () => pick.int(height.length)).filter(
    (c) => height[c]! > 30 && finish.biome[c] !== Biome.IceSheet && finish.forest[c]! < 0.35,
  );
  const wanted: { kind: 'gully' | 'fan'; dir: Vec3d }[] = [];
  const take = (kind: 'gully' | 'fan', score: (s: number) => number) => {
    const chosen: Vec3d[] = [];
    for (const { c } of some
      .map((c) => ({ c, s: score(slope(c)) }))
      .sort((a, b) => b.s - a.s || a.c - b.c)) {
      if (chosen.length >= count) break;
      const d = grid.center(c, new Vec3d()).clone();
      if (chosen.some((o) => o.distanceTo(d) * R < 60_000)) continue;
      chosen.push(d);
      wanted.push({ kind, dir: d });
    }
  };
  take('gully', (s) => -Math.abs(s - 0.32));
  take('fan', (s) => s);
  const tiles: Kept['tiles'] = [];
  for (const w of wanted) {
    const [r] = await synth.synthesize(
      [{ key: tileForDirection(w.dir, 6), page: null, cpu: true }],
      null,
    );
    tiles.push({ kind: w.kind, data: r!.data! });
  }
  return {
    params,
    relief: {
      radius: R,
      geology: global.geology,
      maps: { windEast: world.maps.windEast, windNorth: world.maps.windNorth } as never,
      mapsN: world.info.resolution,
      settlements: {
        points: built.graph.settlements.points,
        population: built.graph.settlements.population,
      } as never,
    },
    continentNorth: world.info.mainContinent[1] >= 0,
    tiles,
  };
}

const quantiles = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return [0.1, 0.5, 0.9]
    .map((q) => (s[Math.floor(q * (s.length - 1))] ?? NaN).toFixed(1))
    .join('/');
};

it('shows the stamps', async () => {
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp215a');
  mkdirSync(out, { recursive: true });
  const seed = env.SEED ?? '1983';
  const file = join(out, `tiles-${seed}.v8`);
  let kept: Kept;
  if (existsSync(file)) kept = deserialize(readFileSync(file)) as Kept;
  else {
    kept = await gather(seed, Number(env.TILES ?? 12));
    writeFileSync(file, serialize(kept));
  }
  const { params } = kept;
  const R = params.radius;
  const relief = fineReliefOf({ ...kept.relief, seed: params.seed });
  if (env.SCALES) relief.setScales(parseFineScales(env.SCALES).scales);
  const bare = fineReliefOf({ ...kept.relief, seed: params.seed });
  bare.setScales({ gullies: 0, fans: 0 });
  const base: MeshOptions = {
    radius: R,
    reliefScale: params.reliefScale,
    mode: 'biome',
    detail: new Noise3(rng(params.seed, 'render-detail')),
  };
  const grounds = [bare, relief].map((fineRelief) => {
    const o = { ...base, fineRelief };
    let last = '';
    let sampler: ReturnType<typeof surfaceSampler> | null = null;
    return (data: TileData, p: Vec3d) => {
      const uv = directionToCubeFace(p);
      const t = tileForDirection(p, 12);
      const k = `${data.key.face}/${data.key.x}/${data.key.y}/${t.x}/${t.y}`;
      if (k !== last) sampler = surfaceSampler(t, 12, data, o);
      last = k;
      return Math.max(
        0,
        sampler!((uv.u * 4096 - t.x) * TILE_TEXELS, (uv.v * 4096 - t.y) * TILE_TEXELS, p),
      );
    };
  }) as [(d: TileData, p: Vec3d) => number, (d: TileData, p: Vec3d) => number];
  const middle = (g: Gully | Fan) =>
    'along' in g
      ? g.at
          .clone()
          .addScaled(g.along, g.length / 2 / R)
          .normalize()
      : g.at.clone();
  const move = (p: Vec3d, east: number, north: number) => {
    const N = new Vec3d(0, 1, 0).addScaled(p, -p.y).normalize();
    const E = N.clone().cross(p);
    return p
      .clone()
      .addScaled(E, east / R)
      .addScaled(N, north / R)
      .normalize();
  };
  const totals = { gully: [] as Gully[], fan: [] as Fan[] };
  const windows: { data: TileData; at: Vec3d; kind: string }[] = [];
  let decide = 0;
  for (const { kind, data } of kept.tiles) {
    const t0 = performance.now();
    const list = relief.stamps!.all(data);
    decide += performance.now() - t0;
    totals.gully.push(...list.gullies);
    totals.fan.push(...list.fans);
    const own: (Gully | Fan)[] = kind === 'gully' ? [...list.gullies] : [...list.fans];
    console.log(
      `${kind} tile ${data.key.face}/${data.key.x}/${data.key.y}: ${list.gullies.length} gullies, ${list.fans.length} fans`,
    );
    if (own.length === 0) continue;
    const busy = own
      .map((g) => ({
        g,
        n: own.filter((o) => middle(o).distanceTo(middle(g)) * R < 450).length,
      }))
      .sort((a, b) => b.n - a.n)[0]!;
    windows.push({ data, at: middle(busy.g), kind });
  }
  const G = totals.gully;
  const F = totals.fan;
  const area = kept.tiles.length * 12.3 ** 2;
  console.log(
    `seed ${seed}: ${G.length} gullies (${(G.length / area).toFixed(2)}/km²) length ${quantiles(G.map((g) => g.length))} depth ${quantiles(G.map((g) => g.depth))} half ${quantiles(G.map((g) => g.half))}; ` +
      `${F.length} fans (${(F.length / area).toFixed(2)}/km²) reach ${quantiles(F.map((g) => g.reach))} half ${quantiles(F.map((g) => g.half))}; decided in ${(decide / kept.tiles.length).toFixed(0)} ms a tile`,
  );
  // The windows from above, under a sun 25° up from the west, without and with the stamps.
  const N = 233;
  const D = 6;
  const cols = 4;
  const rows = Math.ceil(windows.length / cols);
  const width = cols * (2 * N + 6);
  const rgb = new Uint8Array(width * rows * (N + 6) * 3).fill(255);
  windows.forEach((w, k) => {
    grounds.forEach((ground, side) => {
      const h = new Float64Array(N * N);
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++)
          h[j * N + i] = ground(w.data, move(w.at, (i - N / 2) * D, (N / 2 - j) * D));
      const x0 = (k % cols) * (2 * N + 6) + side * (N + 1);
      const y0 = Math.floor(k / cols) * (N + 6);
      for (let j = 1; j < N - 1; j++)
        for (let i = 1; i < N - 1; i++) {
          const gx = (h[j * N + i + 1]! - h[j * N + i - 1]!) / (2 * D);
          const gy = (h[(j + 1) * N + i]! - h[(j - 1) * N + i]!) / (2 * D);
          const l = Math.max(0, (0.64 * gx + 0.64 * gy + 0.42) / Math.hypot(1, gx, gy));
          rgb.fill(
            Math.min(255, 30 + 260 * l),
            ((y0 + j) * width + x0 + i) * 3,
            ((y0 + j) * width + x0 + i) * 3 + 3,
          );
        }
    });
  });
  writeFileSync(join(out, `stamps-${seed}.png`), encodePng(width, rows * (N + 6), rgb));
  if (env.VIEWS_OUT !== '1') return;

  const year = daysPerYear(params);
  const epochDay = (226 / 365) * year + (kept.continentNorth ? 0 : year / 2);
  const dayOf = (part: number) =>
    Math.floor((((VERNAL_EQUINOX_DAY + part * year - epochDay) % year) + year) % year);
  // The snow's views (WP-2.15a, D-248): the gullies again on the day whose air stands at −1 °C at
  // the gully, so the snow line crosses the slope; past the year's range the rest is an offset.
  const { testGpu } = await import('../tests/gpu/device');
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    DEFAULT_GLOBAL_RESOLUTION,
  );
  const climate = new ClimateTexture();
  climate.setWorld(world);
  climate.setValleyFloor(global.finish.display.valleyFloor ?? null, world.maps.height);
  // The sun 16° up on a day of the year (`part`, 0 the equinox) in the morning or the evening, as
  // a direction over the ground at `at`; null where it does not climb so high.
  const EL = (16 * Math.PI) / 180;
  const sunAt = (at: Vec3d, part: number, morning: boolean): [number, number] | null => {
    const decl = Math.asin(Math.sin(params.axialTilt) * Math.sin(2 * Math.PI * part));
    const lat = Math.asin(at.y);
    if (Math.PI / 2 - Math.abs(lat - decl) < EL + 0.04) return null;
    const north = (Math.sin(decl) - at.y * Math.sin(EL)) / (Math.cos(lat) * Math.cos(EL));
    if (Math.abs(north) > 1) return null;
    return [(morning ? 1 : -1) * Math.sqrt(1 - north * north), north];
  };
  // Whether the land up to 30 km off leaves that sun on the place, by the global heights.
  const lit = (at: Vec3d, h: number, sun: [number, number] | null) => {
    if (!sun) return false;
    for (let d = 400; d < 30_000; d *= 1.08) {
      const c = directionToCubeFace(move(at, sun[0] * d, sun[1] * d));
      const n = global.n;
      const [i, j] = [c.u, c.v].map((x) => Math.min(n - 1, Math.floor(x * n)));
      const over = global.height[(c.face * n + j!) * n + i!]! - (d * d) / (2 * R);
      if (over > h + 20 + d * Math.tan(EL)) return false;
    }
    return true;
  };
  const snowSeed = canopySeed(params.seed);
  const snowDay = (at: Vec3d, ground: (p: Vec3d) => number, morning: boolean) => {
    const height = ground(at);
    const c = climate.sampleAt(at);
    const floor = Math.max(0, c[3]!);
    const elevation = Math.min(height, floor) / params.reliefScale + Math.max(0, height - floor);
    // The snow line's own shift there (its noise and the slope's exposure).
    const N0 = new Vec3d(0, 1, 0).addScaled(at, -at.y).normalize();
    const E0 = N0.clone().cross(at);
    const up = new Vec3d()
      .addScaled(E0, (ground(move(at, 60, 0)) - ground(move(at, -60, 0))) / 120)
      .addScaled(N0, (ground(move(at, 0, 60)) - ground(move(at, 0, -60))) / 120);
    const shift = snowLineShift(
      [at.x * R, at.y * R, at.z * R],
      [at.x, at.y, at.z],
      [up.x, up.y, up.z],
      snowSeed,
    );
    let best = { part: 0, t: 0, cost: Infinity };
    for (let part = 0; part < 1; part += 0.01) {
      const t = surfaceTemperature(c[0]!, c[1]!, elevation, at.y, part) + shift;
      const cost = Math.abs(t + 1) + (lit(at, height, sunAt(at, part, morning)) ? 0 : 100);
      if (cost < best.cost) best = { part, t, cost };
    }
    const off = -1 - best.t;
    return { day: dayOf(best.part), tempOffset: Math.abs(off) < 0.5 ? 0 : Number(off.toFixed(1)) };
  };
  const shots: unknown[] = [];
  // The eyes: over each window (3.6 km of ground at 12 m) the places on ground a walker rests on
  // and those 300 m over them, each turned to where the stamps change the light the most.
  const W = 301;
  const STEP = 12;
  /** Light on a slope (rise east, rise north) from a sun 16° up in the east or the west. */
  const light = (ge: number, gn: number, morning: boolean) =>
    0.45 +
    0.75 *
      Math.max(0, (Math.sin(EL) - (morning ? 1 : -1) * Math.cos(EL) * ge) / Math.hypot(1, ge, gn));
  interface Look {
    kind: 'gully' | 'fan';
    high: boolean;
    score: number;
    data: TileData;
    at: Vec3d;
    e: number;
    n: number;
    heading: number;
    pitch: number;
    morning: boolean;
  }
  const looks: Look[] = [];
  for (const w of windows) {
    const grid = (ground: (d: TileData, p: Vec3d) => number) => {
      const h = new Float32Array(W * W).fill(NaN);
      for (let j = 0; j < W; j++)
        for (let i = 0; i < W; i++) {
          const p = move(w.at, (i - (W >> 1)) * STEP, (j - (W >> 1)) * STEP);
          const t = tileForDirection(p, 6);
          if (t.face !== w.data.key.face || t.x !== w.data.key.x || t.y !== w.data.key.y) continue;
          h[j * W + i] = ground(w.data, p);
        }
      return h;
    };
    const [h0, h1] = [grid(grounds[0]), grid(grounds[1])];
    // The ground's own shadow under that sun, along its rows.
    const shaded = (h: Float32Array, o: number, morning: boolean) => {
      const i = o % W;
      const most = morning ? W - 1 - i : i;
      for (let k = 1; k <= Math.min(most, 60); k++)
        if (h[o + (morning ? k : -k)]! > h[o]! + 1 + k * STEP * Math.tan(EL)) return true;
      return false;
    };
    const change = [true, false].map((morning) => {
      const c = new Float32Array(W * W);
      for (let j = 1; j < W - 1; j++)
        for (let i = 1; i < W - 1; i++) {
          const o = j * W + i;
          // This window's kind alone: gullies cut, fans lay.
          if (w.kind === 'gully' ? h1[o]! > h0[o]! - 0.5 : h1[o]! < h0[o]! + 0.5) continue;
          if (shaded(h1, o, morning) && shaded(h0, o, morning)) continue;
          const l = [h0, h1].map((h) =>
            light(
              (h[o + 1]! - h[o - 1]!) / (2 * STEP),
              (h[o + W]! - h[o - W]!) / (2 * STEP),
              morning,
            ),
          );
          c[o] = Math.abs(l[1]! - l[0]!) || 0;
        }
      return c;
    });
    const pickEye = rng(params.seed, `fine-stamps-eyes-${w.data.key.x}-${w.data.key.y}`);
    const AZ = 72;
    for (let q = 0; q < 900; q++) {
      const high = q % 3 === 0;
      const i0 = 20 + pickEye.int(W - 40);
      const j0 = 20 + pickEye.int(W - 40);
      const o0 = j0 * W + i0;
      const g = h1[o0]!;
      const steep = Math.hypot(h1[o0 + 1]! - h1[o0 - 1]!, h1[o0 + W]! - h1[o0 - W]!) / (2 * STEP);
      if (!(g > 1) || !(high || steep < 0.42)) continue;
      const eye = Math.max(g, h0[o0]!) + (high ? 300 : 2.2);
      const seen = [new Float32Array(AZ), new Float32Array(AZ)];
      const mid = new Float32Array(AZ);
      for (let a = 0; a < AZ; a++) {
        const [de, dn] = [Math.sin((a / AZ) * 2 * Math.PI), Math.cos((a / AZ) * 2 * Math.PI)];
        // The horizon line walked outward: ground above the steepest sight so far is seen, and
        // counts by the angle it fills.
        let top = -Infinity;
        let [sum, weight] = [0, 0];
        for (let d = STEP; d < (high ? 1500 : 520); d += STEP) {
          const i = Math.round(i0 + (de * d) / STEP);
          const j = Math.round(j0 + (dn * d) / STEP);
          if (i < 1 || j < 1 || i > W - 2 || j > W - 2) break;
          const h = h1[j * W + i]!;
          if (Number.isNaN(h)) break;
          const s = (h - eye) / d;
          if (s <= top) continue;
          const fills = Math.min(0.5, s - Math.max(top, high ? -1.3 : -0.5));
          top = s;
          if (d < 80 || fills <= 0) continue;
          for (const m of [0, 1]) seen[m]![a]! += change[m]![j * W + i]! * fills;
          const c = change[0]![j * W + i]! * fills;
          sum += c * s;
          weight += c;
        }
        mid[a] = weight > 0 ? sum / weight : NaN;
      }
      for (const m of [0, 1])
        for (let a = 0; a < AZ; a += 2) {
          let [score, sum, weight] = [0, 0, 0];
          for (let k = -6; k <= 6; k++) {
            const b = (a + k + AZ) % AZ;
            const x = seen[m]![b]! * (1 - Math.abs(k) / 9);
            score += x;
            if (x > 0 && !Number.isNaN(mid[b]!)) {
              sum += x * mid[b]!;
              weight += x;
            }
          }
          if (weight > 0)
            looks.push({
              kind: w.kind as 'gully' | 'fan',
              high,
              score,
              data: w.data,
              at: w.at,
              e: (i0 - (W >> 1)) * STEP,
              n: (j0 - (W >> 1)) * STEP,
              heading: (a / AZ) * 2 * Math.PI,
              pitch: Math.atan(sum / weight),
              morning: m === 0,
            });
        }
    }
  }
  const drawn: { id: string; look: Look; eye: Vec3d; h: number }[] = [];
  // The snow's views are gullies where the climate is wet enough for snow to lie at all.
  for (const view of ['gully', 'fan', 'snow'] as const)
    for (const high of [false, true]) {
      const kind = view === 'snow' ? 'gully' : view;
      const taken: Look[] = [];
      for (const l of looks
        .filter((l) => l.kind === kind && l.high === high)
        .sort((a, b) => b.score - a.score)) {
        if (taken.length >= Number(env.PLACES ?? 4)) break;
        if (taken.some((o) => o.data === l.data)) continue;
        const p = move(l.at, l.e, l.n);
        const uv = directionToCubeFace(p);
        const x = Math.round((uv.u * 64 - l.data.key.x) * TILE_TEXELS);
        const y = Math.round((uv.v * 64 - l.data.key.y) * TILE_TEXELS);
        const m = l.data.material[(y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER]!;
        // No crowns before the eye, no ice sheet underfoot.
        if (m >>> 24 > 50 || (m & 255) === Biome.IceSheet) continue;
        const h = Math.max(grounds[0](l.data, p), grounds[1](l.data, p)) + (high ? 300 : 2.2);
        // The ground looked at, 200 m ahead of a walker and 500 m from on high, stands in the sun.
        const d = high ? 500 : 200;
        const far = move(p, Math.sin(l.heading) * d, Math.cos(l.heading) * d);
        const summer = p.y >= 0 ? 0.35 : 0.85;
        if (!lit(far, grounds[1](l.data, far), sunAt(far, summer, l.morning))) continue;
        if (view === 'snow' && climate.sampleAt(far)[2]! < 0.2) continue;
        const id = `${view}-${taken.length}-${high ? '300' : 'eye'}`;
        taken.push(l);
        drawn.push({ id, look: l, eye: p, h });
        const base = {
          biome: BIOME_NAMES[m & 255] ?? String(m & 255),
          day: dayOf(summer),
          morning: l.morning,
          pose: {
            lat: Math.asin(p.y),
            lon: Math.atan2(p.x, p.z),
            heading: l.heading,
            pitch: l.pitch,
            altitude: h,
            fov: (60 * Math.PI) / 180,
          },
        };
        const snow = view === 'snow' ? snowDay(far, (q) => grounds[1](l.data, q), l.morning) : {};
        shots.push({ ...base, id, ...snow });
        console.log(`${id}: ${base.biome}, score ${l.score.toFixed(2)}`, snow);
      }
    }
  // Each view drawn from the heights alone, without and with the stamps: a look before the
  // render preview's minutes a frame.
  const [VW, VH] = [320, 180];
  const sheet = new Uint8Array(2 * VW * drawn.length * VH * 3);
  drawn.forEach(({ look, eye, h }, k) => {
    const M = 401;
    const D2 = look.high ? 5 : 3;
    const ahead = look.high ? 750 : 450;
    const c = [Math.sin(look.heading) * ahead, Math.cos(look.heading) * ahead];
    grounds.forEach((ground, side) => {
      const g = new Float32Array(M * M);
      for (let j = 0; j < M; j++)
        for (let i = 0; i < M; i++)
          g[j * M + i] = ground(
            look.data,
            move(eye, c[0]! + (i - 200) * D2, c[1]! + (j - 200) * D2),
          );
      const at = (e: number, n: number) => {
        const x = Math.min(M - 2, Math.max(0, (e - c[0]!) / D2 + 200));
        const y = Math.min(M - 2, Math.max(0, (n - c[1]!) / D2 + 200));
        const [i, j] = [Math.floor(x), Math.floor(y)];
        const o = j * M + i;
        const [u, v] = [x - i, y - j];
        return (
          (g[o]! * (1 - u) + g[o + 1]! * u) * (1 - v) +
          (g[o + M]! * (1 - u) + g[o + M + 1]! * u) * v
        );
      };
      const f = VH / 2 / Math.tan(Math.PI / 6);
      const sun = [look.morning ? Math.cos(EL) : -Math.cos(EL), Math.sin(EL)];
      for (let y = 0; y < VH; y++)
        for (let x = 0; x < VW; x++) {
          const right = (x - VW / 2) / f;
          const up = (VH / 2 - y) / f;
          const fwd = Math.cos(look.pitch) - up * Math.sin(look.pitch);
          const dz = Math.sin(look.pitch) + up * Math.cos(look.pitch);
          const de = Math.sin(look.heading) * fwd + Math.cos(look.heading) * right;
          const dn = Math.cos(look.heading) * fwd - Math.sin(look.heading) * right;
          let shade = 255;
          for (let d = 2; d < 2 * ahead; d *= 1.012) {
            const [e, n] = [de * d, dn * d];
            if (h + dz * d > at(e, n)) continue;
            const ge = (at(e + 3, n) - at(e - 3, n)) / 6;
            const gn = (at(e, n + 3) - at(e, n - 3)) / 6;
            let l = light(ge, gn, look.morning);
            const z = at(e, n) + 0.8;
            for (let s = 5; s < 300; s *= 1.15)
              if (at(e + sun[0]! * s, n) > z + sun[1]! * s) l = 0.45;
            shade = Math.min(235, 235 * l);
            break;
          }
          const o = ((k * VH + y) * 2 * VW + side * VW + x) * 3;
          sheet.fill(shade, o, o + 3);
        }
    });
  });
  writeFileSync(join(out, `looks-${seed}.png`), encodePng(2 * VW, drawn.length * VH, sheet));
  writeFileSync(join(out, `views-${seed}.json`), JSON.stringify({ seed, shots }, null, 1));
}, 3_600_000);
