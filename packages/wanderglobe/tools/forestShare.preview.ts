/**
 * The forest's share of land per seed and per biome (WP-2.70 follow-up): on the global grid
 * (the base density cut at the tree line, as the kernel cuts it, and out of lakes) and on a
 * sample of level-6 tiles (the kernel's own forest byte), with the benchmark paths' places.
 * Run once per generator (in a worktree for an older one) with LABEL, then once more with
 * BEFORE naming the older label to write the comparison.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/forestShare.preview.ts
 *
 * Env: SEEDS (1983,4,6,9,14), OUT (tools/out/wp270f), LABEL (g14), BEFORE (a label whose
 * OUT/forest-<label>.json exists: writes OUT/forest-<before>-<label>.md and .png sheets per seed), TILES (64:
 * level-6 tiles per seed, every 4th sample), GRES (the app's default).
 *
 * Forested: a density of at least the canopy's threshold (0.42), where the canopy closes.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { directionToCubeFace, latLonToDirection } from '../src/core/coords';
import type { CubeFaceUv } from '../src/core/coords';
import { CubeGrid } from '../src/core/cubeGrid';
import {
  tileForDirection,
  tileKeyString,
  tileSampleDirection,
  tileSampleIndex,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { KM } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { Biome, BIOME_COUNT } from '../src/world/biomes';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { encodePng } from './png';
import { previewWorld } from './previewWorld';
import { composeSheet } from './sheet';

const env = process.env;
const OUT = env.OUT ?? join(import.meta.dirname, 'out', 'wp270f');
const LABEL = env.LABEL ?? `g${GENERATOR_VERSION}`;
const SEEDS = (env.SEEDS ?? '1983,4,6,9,14').split(',');
const TILES = Number(env.TILES ?? 64);
const FORESTED = 0.42;
const MAP_W = 720;
const MAP_H = 360;
const BIOME_NAMES = Object.fromEntries(Object.entries(Biome).map(([k, v]) => [v, k])) as Record<
  number,
  string
>;

interface Share {
  /** Land area (sr) or samples. */
  land: number;
  /** Sum of density over land. */
  density: number;
  /** Land with a density of at least FORESTED. */
  forested: number;
}
const share = (): Share => ({ land: 0, density: 0, forested: 0 });
const add = (s: Share, w: number, f: number) => {
  s.land += w;
  s.density += w * f;
  if (f >= FORESTED) s.forested += w;
};

interface SeedResult {
  seed: string;
  generator: number;
  global: Share;
  globalBiome: Record<number, Share>;
  /** Mean base density (before the tree line) per biome. */
  baseBiome: Record<number, number>;
  /** Land under the tree line, of the land. */
  underTreeline: number;
  kernel: Share;
  /** Level-6 tiles in the kernel's sample. */
  tiles?: number;
  kernelBiome: Record<number, Share>;
  places: { name: string; within: number; kernel: Share; cell: Record<string, number> }[];
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

it('measures the forest share', { timeout: 7_200_000 }, async () => {
  mkdirSync(OUT, { recursive: true });
  const before = env.BEFORE;
  const results: SeedResult[] = [];
  const gpu = before ? null : await testGpu();
  if (!before && !gpu) throw new Error('No WebGPU adapter (Dawn) available');
  for (const seedText of before ? [] : SEEDS) {
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: seedText });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
    const { global } = await previewWorld(gpu!, params, COARSE_RESOLUTION, gres, built.graph);
    const n = global.n;
    const grid = new CubeGrid(n);
    const f = global.finish;
    const lakeDepth = f.drainage.lakeDepth;
    const eff = new Float32Array(grid.cellCount).fill(-1);
    const res: SeedResult = {
      seed: seedText,
      generator: GENERATOR_VERSION,
      global: share(),
      globalBiome: {},
      baseBiome: {},
      underTreeline: 0,
      kernel: share(),
      kernelBiome: {},
      places: [],
    };
    const baseSum: Record<number, number> = {};
    let under = 0;
    for (let c = 0; c < grid.cellCount; c++) {
      const h = global.height[c]!;
      if (h <= 0) continue;
      const w = grid.areas[c]!;
      const b = f.biome[c]!;
      const base = f.forest[c]! / 255;
      const tl = smooth(f.treeline[c]! + 30, f.treeline[c]! - 30, h);
      if (h < f.treeline[c]!) under += w;
      const e = lakeDepth[c]! > 0 ? 0 : base * tl;
      eff[c] = e;
      add(res.global, w, e);
      add((res.globalBiome[b] ??= share()), w, e);
      baseSum[b] = (baseSum[b] ?? 0) + w * base;
    }
    for (const b of Object.keys(res.globalBiome).map(Number))
      res.baseBiome[b] = baseSum[b]! / res.globalBiome[b]!.land;
    res.underTreeline = under / res.global.land;

    // The equirectangular map of the global density (-1: sea).
    const map = new Float32Array(MAP_W * MAP_H);
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    const cellOf = (d: Readonly<Vec3d>) => {
      directionToCubeFace(d, uv);
      const j = Math.min(n - 1, Math.floor(uv.v * n));
      const i = Math.min(n - 1, Math.floor(uv.u * n));
      return (uv.face * n + j) * n + i;
    };
    for (let y = 0; y < MAP_H; y++)
      for (let x = 0; x < MAP_W; x++) {
        const lat = (0.5 - (y + 0.5) / MAP_H) * Math.PI;
        const lon = ((x + 0.5) / MAP_W - 0.5) * 2 * Math.PI;
        map[y * MAP_W + x] = eff[cellOf(latLonToDirection(lat, lon))]!;
      }
    writeFileSync(join(OUT, `forest-${LABEL}-${seedText}.bin`), Buffer.from(map.buffer));

    // The kernel on a fixed sample of land tiles.
    const R = params.radius;
    const synth = new TileSynthesizer(global.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome: f.biome,
      lakeDepth,
      height: global.height,
      forest: f.forest,
      treeline: f.treeline,
      valleyFloor: f.display.valleyFloor,
      lithology: f.lithology,
      geology: global.geology,
      province: f.province,
      basinCell: f.drainage.basinCell,
      basinLevel: f.drainage.basinLevel,
      index: new RiverIndex(f.rivers, {
        height: global.height,
        radius: R,
        lakeDepth,
        channels: f.channels,
      }),
    });
    const tally = async (
      keys: TileKey[],
      keep: (d: Vec3d) => boolean,
      out: Share,
      by?: Record<number, Share>,
    ) => {
      const d = new Vec3d();
      for (let k0 = 0; k0 < keys.length; k0 += 8) {
        for (const t of await synth.generate(keys.slice(k0, k0 + 8))) {
          for (let sy = 0; sy < TILE_TEXELS; sy += 4)
            for (let sx = 0; sx < TILE_TEXELS; sx += 4) {
              const s = tileSampleIndex(sx, sy);
              const h = t.height[s]!;
              if (h <= 0 || h < t.lake[s]!) continue;
              tileSampleDirection(t.key, sx, sy, d);
              if (!keep(d)) continue;
              const m = t.material[s]!;
              const fo = (m >>> 24) / 255;
              add(out, 1, fo);
              if (by) add((by[m & 0xff] ??= share()), 1, fo);
            }
        }
      }
    };
    let state = 0x2545f491;
    const next = () => {
      state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
      return state / 2 ** 32;
    };
    const keys = new Map<string, TileKey>();
    for (let tries = 0; keys.size < TILES && tries < TILES * 200; tries++) {
      const z = 2 * next() - 1;
      const a = 2 * Math.PI * next();
      const r = Math.sqrt(1 - z * z);
      const d = new Vec3d(r * Math.cos(a), z, r * Math.sin(a));
      if (global.height[cellOf(d)]! <= 0) continue;
      const k = tileForDirection(d, 6);
      keys.set(tileKeyString(k), k);
    }
    await tally([...keys.values()], () => true, res.kernel, res.kernelBiome);
    res.tiles = keys.size;

    // The benchmark places of seed 1983: 2 km round the walk's and the saga's first keys.
    if (seedText === '1983') {
      for (const name of ['walk', 'saga']) {
        const file = join(import.meta.dirname, 'bench', 'paths', `${name}.json`);
        if (!existsSync(file)) continue;
        const k0 = (
          JSON.parse(readFileSync(file, 'utf8')) as { keys: { lat: number; lon: number }[] }
        ).keys[0]!;
        const p = latLonToDirection(k0.lat, k0.lon);
        const within = 2 * KM;
        const east = new Vec3d(0, 1, 0).cross(p).normalize();
        const north = p.clone().cross(east);
        const pk = new Map<string, TileKey>();
        for (let j = -4; j <= 4; j++)
          for (let i = -4; i <= 4; i++) {
            const q = p
              .clone()
              .addScaled(east, ((i / 4) * within) / R)
              .addScaled(north, ((j / 4) * within) / R)
              .normalize();
            const k = tileForDirection(q, 6);
            pk.set(tileKeyString(k), k);
          }
        const s = share();
        const cosMax = Math.cos(within / R);
        await tally([...pk.values()], (d) => d.dot(p) >= cosMax, s);
        const c = cellOf(p);
        res.places.push({
          name,
          within,
          kernel: s,
          cell: {
            biome: f.biome[c]!,
            base: f.forest[c]! / 255,
            treeline: f.treeline[c]!,
            height: global.height[c]!,
          },
        });
      }
    }
    synth.dispose();
    const pct = (s: Share) => ((100 * s.forested) / s.land).toFixed(1);
    console.log(
      `seed ${seedText} (${LABEL}): global forested ${pct(res.global)}% of land, kernel ${pct(res.kernel)}% of ${res.kernel.land} samples`,
    );
    for (const pl of res.places)
      console.log(
        `  ${pl.name}: kernel forested ${pct(pl.kernel)}% (mean ${(pl.kernel.density / pl.kernel.land).toFixed(3)}), cell ${JSON.stringify(pl.cell)}`,
      );
    results.push(res);
  }
  if (!before) {
    writeFileSync(join(OUT, `forest-${LABEL}.json`), JSON.stringify(results, null, 1));
    return;
  }

  // The comparison.
  const a = JSON.parse(readFileSync(join(OUT, `forest-${before}.json`), 'utf8')) as SeedResult[];
  const b = JSON.parse(readFileSync(join(OUT, `forest-${LABEL}.json`), 'utf8')) as SeedResult[];
  const p = (s: Share | undefined) => (s && s.land ? (100 * s.forested) / s.land : 0);
  const m = (s: Share | undefined) => (s && s.land ? s.density / s.land : 0);
  const lines: string[] = [
    `# Forest share of land, ${before} and ${LABEL}`,
    '',
    `Forested: density at least ${FORESTED}. Global: the global grid's base density cut at the tree line (±30 m) and out of lakes, area-weighted. Kernel: level-6 tiles (${b[0]?.tiles ?? TILES} land tiles per seed, every 4th sample), the kernel's forest byte.`,
    '',
    `| seed | global forested ${before} | ${LABEL} | Δ points | global mean ${before} | ${LABEL} | kernel forested ${before} | ${LABEL} | Δ points | under tree line ${before} | ${LABEL} |`,
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const rb of b) {
    const ra = a.find((r) => r.seed === rb.seed);
    if (!ra) continue;
    lines.push(
      `| ${rb.seed} | ${p(ra.global).toFixed(1)}% | ${p(rb.global).toFixed(1)}% | ${(p(rb.global) - p(ra.global)).toFixed(1)} | ${m(ra.global).toFixed(3)} | ${m(rb.global).toFixed(3)} | ${p(ra.kernel).toFixed(1)}% | ${p(rb.kernel).toFixed(1)}% | ${(p(rb.kernel) - p(ra.kernel)).toFixed(1)} | ${(100 * ra.underTreeline).toFixed(1)}% | ${(100 * rb.underTreeline).toFixed(1)}% |`,
    );
  }
  lines.push(
    '',
    '## Per biome (global grid, all seeds)',
    '',
    `| biome | share of land ${before} | ${LABEL} | base density ${before} | ${LABEL} | forested ${before} | ${LABEL} |`,
    '| --- | --- | --- | --- | --- | --- | --- |',
  );
  const sum = (rs: SeedResult[], bio: number) => {
    const s = share();
    let base = 0;
    for (const r of rs) {
      const x = r.globalBiome[bio];
      if (!x) continue;
      s.land += x.land;
      s.density += x.density;
      s.forested += x.forested;
      base += r.baseBiome[bio]! * x.land;
    }
    return { s, base: s.land ? base / s.land : 0 };
  };
  const landA = a.reduce((t, r) => t + r.global.land, 0);
  const landB = b.reduce((t, r) => t + r.global.land, 0);
  for (let bio = 0; bio < BIOME_COUNT; bio++) {
    const x = sum(a, bio);
    const y = sum(b, bio);
    if (!x.s.land && !y.s.land) continue;
    lines.push(
      `| ${BIOME_NAMES[bio]} | ${((100 * x.s.land) / landA).toFixed(1)}% | ${((100 * y.s.land) / landB).toFixed(1)}% | ${x.base.toFixed(2)} | ${y.base.toFixed(2)} | ${p(x.s).toFixed(1)}% | ${p(y.s).toFixed(1)}% |`,
    );
  }
  lines.push('', '## Benchmark places (seed 1983, level-6 tiles within 2 km of the first key)', '');
  lines.push(
    `| place | forested ${before} | ${LABEL} | mean ${before} | ${LABEL} | cell ${before} | cell ${LABEL} |`,
    '| --- | --- | --- | --- | --- | --- | --- |',
  );
  const cellText = (c: Record<string, number> | undefined) =>
    c
      ? `${BIOME_NAMES[c.biome!]}, base ${c.base!.toFixed(2)}, ${c.height!.toFixed(0)} m, tree line ${c.treeline!.toFixed(0)} m`
      : '';
  for (const pb of b.find((r) => r.seed === '1983')?.places ?? []) {
    const pa = a.find((r) => r.seed === '1983')?.places.find((x) => x.name === pb.name);
    lines.push(
      `| ${pb.name} | ${p(pa?.kernel).toFixed(1)}% | ${p(pb.kernel).toFixed(1)}% | ${m(pa?.kernel).toFixed(3)} | ${m(pb.kernel).toFixed(3)} | ${cellText(pa?.cell)} | ${cellText(pb.cell)} |`,
    );
  }
  writeFileSync(join(OUT, `forest-${before}-${LABEL}.md`), lines.join('\n') + '\n');
  console.log(lines.join('\n'));

  // Sheets: before, after, and the change (green gained, red lost).
  for (const seed of SEEDS) {
    const fa = join(OUT, `forest-${before}-${seed}.bin`);
    const fb = join(OUT, `forest-${LABEL}-${seed}.bin`);
    if (!existsSync(fa) || !existsSync(fb)) continue;
    const ma = new Float32Array(new Uint8Array(readFileSync(fa)).buffer);
    const mb = new Float32Array(new Uint8Array(readFileSync(fb)).buffer);
    const paint = (fn: (i: number) => [number, number, number]) => {
      const rgb = new Uint8Array(MAP_W * MAP_H * 3);
      for (let i = 0; i < MAP_W * MAP_H; i++) rgb.set(fn(i), i * 3);
      return rgb;
    };
    const dens = (v: number): [number, number, number] =>
      v < 0
        ? [40, 60, 90]
        : [Math.round(225 - 190 * v), Math.round(215 - 110 * v), Math.round(180 - 150 * v)];
    const sheet = composeSheet({
      tileW: MAP_W,
      tileH: MAP_H,
      columns: [before.toUpperCase(), LABEL.toUpperCase(), 'CHANGE'],
      rows: ['FOREST'],
      tiles: [
        [
          paint((i) => dens(ma[i]!)),
          paint((i) => dens(mb[i]!)),
          paint((i) => {
            if (ma[i]! < 0 && mb[i]! < 0) return [40, 60, 90];
            const d = Math.max(0, mb[i]!) - Math.max(0, ma[i]!);
            const g = Math.min(1, Math.abs(d) / 0.5);
            return d > 0
              ? [Math.round(200 - 170 * g), Math.round(200 - 40 * g), Math.round(200 - 170 * g)]
              : [Math.round(200 + 20 * g), Math.round(200 - 170 * g), Math.round(200 - 170 * g)];
          }),
        ],
      ],
      title: `SEED ${seed}: FOREST DENSITY ON THE GLOBAL GRID`,
    });
    writeFileSync(
      join(OUT, `forest-${before}-${LABEL}-${seed}.png`),
      encodePng(sheet.width, sheet.height, sheet.rgb),
    );
  }
});
