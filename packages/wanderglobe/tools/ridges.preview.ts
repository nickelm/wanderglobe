/**
 * The mountain ridges' diagnosis (WP-2.40): the finest bake (level 6, about 48 m between
 * samples) around the summits of three ranges, synthesized with each of the tile kernel's
 * components switched off in turn, drawn as hillshades and measured.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/ridges.preview.ts
 *
 * Env: SEED (1983), GRES (the app's default), OUT (tools/out), TAG (added to the file names),
 * VARIANTS (comma list of the variants below; all by default), SYNTH (JSON: tile kernel tuning
 * applied to every variant, e.g. '{"crestRound":0}' for the kernel before WP-2.40's crests),
 * TRIALS (JSON: variants of its own, name to tuning, rendered instead of the list below),
 * TILES=1 (each hillshade in a PNG of its own as well), OLD (see Ranges).
 *
 * Ranges: the highest global cell, and the highest cells at least 150 km from each range
 * already chosen (three in all); then OLD (1) more on the highest cells of old mountains
 * (`Province.OldMountains`) at least 150 km from those, so young and old ranges are both
 * measured (WP-2.40c). Each window is WINDOW samples square on its peak's face; the log and
 * the sheet name each range's province.
 *
 * Measures per window, on the samples themselves (no interpolation):
 * - crest sharpness: the largest second difference across a crest, 2h − h₋ − h₊ over one
 *   sample spacing along the axis or diagonal that bends most (a diagonal's divided by 2, so
 *   all four read as curvature × s²), at the crest samples (higher than both neighbors along
 *   that line); its 99th percentile and maximum, in meters;
 * - spikes: samples higher than all eight neighbors and more than SPIKE m over their mean,
 *   which a mesh draws as a summit of one vertex; their count and the largest rise.
 *
 * Output: tools/out/ridges-<seed>[-tag].png, the hillshades (variants in columns, ranges in
 * rows), and the measures in the log and in ridges-<seed>[-tag].json.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { tileKey, tileKeyString, TILE_BORDER, TILE_STRIDE, TILE_TEXELS } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { directionToCubeFace } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { TILE_SYNTH_TUNING, TileSynthesizer } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { cellCenterDirection } from '../src/world/rivers';
import { Province, PROVINCE_NAMES } from '../src/world/provinces';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { encodePng } from './png';
import { composeSheet } from './sheet';
import { previewWorld } from './previewWorld';
import { measureCrests } from '../tests/gpu/crestMeasures';
import type { CrestMeasures } from '../tests/gpu/crestMeasures';

const env = process.env;
const LEVEL = 6;
const WINDOW = 192;
const SCALE = 3;
const SPIKE = 20;

/** Each variant switches components of the tile kernel off (TILE_SYNTH_TUNING). */
const VARIANTS: Record<string, Partial<typeof TILE_SYNTH_TUNING>> = {
  full: {},
  'no alpine': { alpineRelief: [0, 0] },
  'no gullies': { gullies: 0 },
  'no octaves': { detailPlains: 0, detailPerUplift: 0 },
  'global only': { alpineRelief: [0, 0], gullies: 0, detailPlains: 0, detailPerUplift: 0 },
};

/** A hillshade of a window: light from the northwest at 40°, with height tinted. */
function hillshade(h: Float32Array, w: number, spacing: number, lo: number, hi: number) {
  const out = new Uint8Array(w * SCALE * w * SCALE * 3);
  const lx = -Math.SQRT1_2 * Math.cos(40 * DEG);
  const ly = Math.SQRT1_2 * Math.cos(40 * DEG);
  const lz = Math.sin(40 * DEG);
  const at = (x: number, y: number) =>
    h[Math.min(w - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))]!;
  for (let y = 0; y < w; y++)
    for (let x = 0; x < w; x++) {
      // Rows run south to north in the face's v; draw north up.
      const gx = (at(x + 1, y) - at(x - 1, y)) / (2 * spacing);
      const gy = (at(x, y + 1) - at(x, y - 1)) / (2 * spacing);
      const n = Math.hypot(gx, gy, 1);
      const shade = Math.max(0, (-gx * lx - gy * ly + lz) / n);
      const t = Math.min(1, Math.max(0, (at(x, y) - lo) / Math.max(1, hi - lo)));
      const r = Math.round(255 * shade * (0.75 + 0.25 * t));
      const g = Math.round(255 * shade * (0.78 + 0.12 * t));
      const b = Math.round(255 * shade * (0.85 - 0.1 * t));
      for (let j = 0; j < SCALE; j++)
        for (let i = 0; i < SCALE; i++) {
          const o = (((w - 1 - y) * SCALE + j) * w * SCALE + x * SCALE + i) * 3;
          out[o] = r;
          out[o + 1] = g;
          out[o + 2] = b;
        }
    }
  return out;
}

it('diagnoses the mountain ridges', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  if (env.SYNTH) Object.assign(TILE_SYNTH_TUNING, JSON.parse(env.SYNTH));
  const seed = env.SEED ?? '1983';
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const { world, global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
  const index = new RiverIndex(global.finish.rivers, {
    height: global.height,
    radius: R,
    lakeDepth: global.finish.drainage.lakeDepth,
    channels: global.finish.channels,
  });

  // The ranges: the highest cells, each at least 150 km from those chosen before.
  const order = Array.from(global.height.keys()).sort(
    (a, b) => global.height[b]! - global.height[a]!,
  );
  const province = global.finish.province;
  const peaks: number[] = [];
  const choose = (count: number, filter: (c: number) => boolean) => {
    const goal = peaks.length + count;
    for (const c of order) {
      if (peaks.length >= goal) break;
      if (!filter(c)) continue;
      const d = cellCenterDirection(global.n, c);
      if (
        peaks.every(
          (p) => Math.acos(Math.min(1, d.dot(cellCenterDirection(global.n, p)))) * R > 150_000,
        )
      )
        peaks.push(c);
    }
  };
  choose(3, () => true);
  if (province) choose(Number(env.OLD ?? 1), (c) => province[c] === Province.OldMountains);
  const provinceOf = (c: number) => (province ? PROVINCE_NAMES[province[c]!]! : 'unknown');

  // TRIALS='{"name":{...tuning}}' adds variants of its own (and renders only them).
  if (env.TRIALS) Object.assign(VARIANTS, JSON.parse(env.TRIALS));
  const wanted = env.VARIANTS
    ? env.VARIANTS.split(',')
    : env.TRIALS
      ? Object.keys(JSON.parse(env.TRIALS) as object)
      : Object.keys(VARIANTS);
  const size = TILE_TEXELS << LEVEL;
  const spacing = ((Math.PI / 2) * R) / size;
  const tiles: (Uint8Array | null)[][] = peaks.map(() => []);
  const report: Record<
    string,
    Record<string, CrestMeasures | { lat: number; lon: number; cell: number; province: string }>
  > = {
    ranges: {},
  };
  const windows: { face: number; x0: number; y0: number; keys: TileKey[] }[] = peaks.map((c) => {
    const d = cellCenterDirection(global.n, c);
    const uv = directionToCubeFace(d);
    const x0 = Math.max(0, Math.min(size - WINDOW, Math.round(uv.u * size) - WINDOW / 2));
    const y0 = Math.max(0, Math.min(size - WINDOW, Math.round(uv.v * size) - WINDOW / 2));
    const keys = new Map<string, TileKey>();
    for (const sy of [y0, y0 + WINDOW - 1])
      for (const sx of [x0, x0 + WINDOW - 1]) {
        const k = tileKey(
          uv.face,
          LEVEL,
          Math.floor(sx / TILE_TEXELS),
          Math.floor(sy / TILE_TEXELS),
        );
        keys.set(tileKeyString(k), k);
      }
    report.ranges![`range ${peaks.indexOf(c)}`] = {
      cell: c,
      province: provinceOf(c),
      lat: Math.asin(d.y) / DEG,
      lon: Math.atan2(d.x, d.z) / DEG,
    };
    console.log(
      `range ${peaks.indexOf(c)}: cell ${c}, ${provinceOf(c)}, ${global.height[c]!.toFixed(0)} m, ` +
        `${(Math.asin(d.y) / DEG).toFixed(3)}°, ${(Math.atan2(d.x, d.z) / DEG).toFixed(3)}°`,
    );
    return { face: uv.face, x0, y0, keys: [...keys.values()] };
  });

  for (const name of wanted) {
    const synth = new TileSynthesizer(global.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome: global.finish.biome,
      lakeDepth: global.finish.drainage.lakeDepth,
      height: global.height,
      forest: global.finish.forest,
      treeline: global.finish.treeline,
      // The prevailing wind of the climate stage, for the tree line's lee shelter (WP-2.108, D-559).
      windEast: world.maps.windEast,
      windNorth: world.maps.windNorth,
      lithology: global.finish.lithology,
      geology: global.geology,
      province: global.finish.province,
      basinCell: global.finish.drainage.basinCell,
      basinLevel: global.finish.drainage.basinLevel,
      index,
      tuning: VARIANTS[name],
    });
    report[name] = {};
    for (let r = 0; r < peaks.length; r++) {
      const win = windows[r]!;
      const data = new Map<string, TileData>();
      for (const t of await synth.generate(win.keys)) data.set(tileKeyString(t.key), t);
      const h = new Float32Array(WINDOW * WINDOW);
      for (let y = 0; y < WINDOW; y++)
        for (let x = 0; x < WINDOW; x++) {
          const sx = win.x0 + x;
          const sy = win.y0 + y;
          const k = tileKey(
            win.face as TileKey['face'],
            LEVEL,
            Math.floor(sx / TILE_TEXELS),
            Math.floor(sy / TILE_TEXELS),
          );
          const t = data.get(tileKeyString(k))!;
          const i =
            (sy - k.y * TILE_TEXELS + TILE_BORDER) * TILE_STRIDE +
            sx -
            k.x * TILE_TEXELS +
            TILE_BORDER;
          h[y * WINDOW + x] = t.height[i]!;
        }
      const m = measureCrests(h, WINDOW, SPIKE);
      report[name]![`range ${r}`] = m;
      console.log(
        `${name.padEnd(12)} range ${r}: peak ${m.peak.toFixed(0)} m, crest sharpness p99 ` +
          `${m.sharpP99.toFixed(1)} m, max ${m.sharpMax.toFixed(1)} m; spikes ${m.spikes} (largest ${m.spikeMax.toFixed(1)} m); ` +
          `mean rise ${m.rise.toFixed(1)} m, relief ${(m.peak - m.low).toFixed(0)} m, mean ${m.mean.toFixed(0)} m`,
      );
      let lo = Infinity;
      let hi = -Infinity;
      for (const v of h) {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      const shade = hillshade(h, WINDOW, spacing, lo, hi);
      tiles[r]![wanted.indexOf(name)] = shade;
      // TILES=1 also writes each hillshade on its own (contact sheets).
      if (env.TILES === '1') {
        const dir = env.OUT ?? join(import.meta.dirname, 'out');
        mkdirSync(dir, { recursive: true });
        const file = `ridges-${seed}${env.TAG ? `-${env.TAG}` : ''}-range${r}-${name.replace(/\W+/g, '-')}.png`;
        writeFileSync(join(dir, file), encodePng(WINDOW * SCALE, WINDOW * SCALE, shade));
      }
    }
  }

  const out = env.OUT ?? join(import.meta.dirname, 'out');
  mkdirSync(out, { recursive: true });
  const stem = `ridges-${seed}${env.TAG ? `-${env.TAG}` : ''}`;
  const sheet = composeSheet({
    tileW: WINDOW * SCALE,
    tileH: WINDOW * SCALE,
    columns: wanted.map((n) => n.toUpperCase()),
    rows: peaks.map((c, r) => `RANGE ${r} ${provinceOf(c).toUpperCase()}`),
    tiles,
    title: `SEED ${seed} LEVEL 6, ${((WINDOW * spacing) / 1000).toFixed(1)} KM SQUARE${env.TAG ? ` ${env.TAG.toUpperCase()}` : ''}`,
  });
  writeFileSync(join(out, `${stem}.png`), encodePng(sheet.width, sheet.height, sheet.rgb));
  writeFileSync(join(out, `${stem}.json`), JSON.stringify(report, null, 2) + '\n');
  console.log(`wrote ${join(out, `${stem}.png`)}`);
});
